import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createWikidataAwardLookup, isbnSpellings, wikidataStage } from "../../src/awards/wikidata-awards.js";
import { ProviderError } from "../../src/shared/errors.js";

// Responses recorded from the Wikidata Query Service for the queries this source sends (December 2026).
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/wikidata-${name}.json`, import.meta.url), "utf8"));
const empty = { head: { vars: [] }, results: { bindings: [] } };

/** Answer each query in turn and keep the SPARQL text that was sent. */
function service(...responses: (unknown | Response)[]) {
  const queries: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_input, init) => {
    queries.push(new URLSearchParams(String(init?.body)).get("query") ?? "");
    const next = responses.shift();
    return next instanceof Response ? next : Response.json(next);
  });
  return { fetch, queries };
}

describe("Wikidata ISBN spellings", () => {
  it("covers every hyphen placement of the ISBN-13 and, for 978, the ISBN-10", () => {
    const spellings = isbnSpellings("0593416120");
    expect(spellings).toContain("9780593416129");
    expect(spellings).toContain("0593416120");
    expect(spellings).toContain("978-0-593-41612-9");
    expect(spellings).toContain("0-593-41612-0");
    expect(new Set(spellings).size).toBe(spellings.length);
    expect(isbnSpellings("979-10-90636-07-1").every((spelling) => spelling.startsWith("979"))).toBe(true);
    expect(() => isbnSpellings("not an isbn")).toThrow("valid ISBN");
  });
});

describe("Wikidata stages", () => {
  it("reads shortlists, finalists and longlists from stage item labels", () => {
    expect(wikidataStage("Booker Prize shortlist")).toEqual({ stage: "shortlist", label: "Booker Prize shortlist" });
    expect(wikidataStage("German Book Prize longlist")?.stage).toBe("longlist");
    expect(wikidataStage("finalist")?.stage).toBe("shortlist");
    expect(wikidataStage("Bokmål")).toBeUndefined();
  });
});

describe("Wikidata award lookup by ISBN", () => {
  it("finds the work through its edition and keeps one entry when book and author both state it", async () => {
    const { fetch, queries } = service(fixture("isbn"), fixture("work-awards"));
    const entries = await createWikidataAwardLookup({ fetch, userAgent: "test-agent" }).byIsbn("0593416120");
    expect(entries).toEqual([
      {
        source: "wikidata",
        award: {
          id: "Q160082",
          name: "Booker Prize",
          aliases: [],
          type: "literary award",
          url: "https://www.wikidata.org/wiki/Q160082",
        },
        workId: "Q110281143",
        title: "Oh William!",
        stages: [{ stage: "shortlist", label: "Booker Prize shortlist" }],
        year: 2022,
        isbns: ["9780593416129"],
      },
    ]);
    expect(queries[0]).toContain('"978-0-593-41612-9"');
    expect(queries[1]).toContain("VALUES ?work { wd:Q134417505 wd:Q110281143 }");
    const [input, init] = fetch.mock.calls[0]!;
    expect(input).toBe("https://query.wikidata.org/sparql");
    expect(init).toMatchObject({
      method: "POST",
      headers: { Accept: "application/sparql-results+json", "User-Agent": "test-agent" },
      credentials: "omit",
    });
  });

  it("marks wins and plain nominations", async () => {
    const { fetch } = service(fixture("winner-isbn"), fixture("winner-work-awards"));
    const entries = await createWikidataAwardLookup({ fetch }).byIsbn("9780802148049");
    const booker = entries.find(({ award }) => award.name === "Booker Prize");
    expect(booker).toMatchObject({ title: "Shuggie Bain", year: 2020, stages: [{ stage: "winner", label: "Winner" }] });
    expect(entries.filter(({ stages }) => stages[0]?.stage === "nominee").map(({ award }) => award.name)).toContain(
      "National Book Award for Fiction",
    );
  });

  it("asks nothing more when no item has the ISBN", async () => {
    const { fetch } = service(empty);
    await expect(createWikidataAwardLookup({ fetch }).byIsbn("9780141439518")).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("Wikidata award search", () => {
  it("finds awards by name, then asks only for nominations in that year", async () => {
    const { fetch, queries } = service(fixture("award-names"), fixture("award-statements"));
    const entries = await createWikidataAwardLookup({ fetch }).search({
      award: "Booker",
      stages: ["shortlist"],
      year: 2005,
    });
    expect(queries[0]).toContain('CONTAINS(LCASE(?name), "booker")');
    expect(queries[1]).toContain("ps:P1411");
    expect(queries[1]).not.toContain("ps:P166");
    expect(queries[1]).toContain("FILTER(YEAR(?time) = 2005)");
    // The longlisted rows the query also returns are left out.
    expect(entries.map(({ title }) => title).sort()).toEqual([
      "A Long Long Way",
      "Arthur & George",
      "Never Let Me Go",
      "On Beauty",
      "The Accidental",
    ]);
    expect(entries.every(({ stages, year }) => year === 2005 && stages[0]?.stage === "shortlist")).toBe(true);
  });

  it("asks for narrower searches instead of returning part of the results", async () => {
    await expect(createWikidataAwardLookup({ fetch: service().fetch }).search({ stages: ["winner"] })).rejects.toThrow(
      "need award text",
    );
    const tooManyAwards = service(fixture("award-names"));
    await expect(
      createWikidataAwardLookup({ fetch: tooManyAwards.fetch, maxAwards: 3 }).search({ award: "booker" }),
    ).rejects.toThrow("more than 3 Wikidata awards");
    const tooManyRows = service(fixture("award-names"), fixture("award-statements"));
    await expect(
      createWikidataAwardLookup({ fetch: tooManyRows.fetch, maxStatements: 10 }).search({ award: "booker" }),
    ).rejects.toThrow("More than 10 Wikidata results");
  });

  it("reports rate limits and unusable answers as provider errors", async () => {
    const { fetch } = service(
      new Response(null, { status: 429, headers: { "Retry-After": "30" } }),
      new Response(null, { status: 500 }),
      { results: {} },
    );
    const lookup = createWikidataAwardLookup({ fetch });
    await expect(lookup.byIsbn("9780802148049")).rejects.toThrow("retry after 30 seconds");
    await expect(lookup.byIsbn("9780802148049")).rejects.toThrow("HTTP 500");
    await expect(lookup.byIsbn("9780802148049")).rejects.toBeInstanceOf(ProviderError);
  });
});
