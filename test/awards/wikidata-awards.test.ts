import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { createAwardSocket, createIndexedAwardLookup } from "../../src/awards/award-source.js";
import { createLibraryThingAwardSource } from "../../src/awards/librarything-awards.js";
import {
  authorKey,
  bookMatchQuery,
  createWikidataAwardLookup,
  isbnSpellings,
  titleSpellings,
  wikidataStage,
} from "../../src/awards/wikidata-awards.js";
import { createOpenLibraryClient } from "../../src/books/open-library.js";
import { ConfigError, ProviderError } from "../../src/shared/errors.js";

// Responses recorded from the Wikidata Query Service and Open Library for the requests these lookups send
// (December 2026). The numbered files are one lookup's answers, in order.
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const recorded = (name: string, count: number) =>
  Array.from({ length: count }, (_, index) => fixture(`wikidata-${name}-${index + 1}`));

/** Answer each request in turn and keep the SPARQL text that was sent. */
function service(...responses: (unknown | Response)[]) {
  const queries: string[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_input, init) => {
    queries.push(new URLSearchParams(String(init?.body)).get("query") ?? "");
    const next = responses.shift();
    return next instanceof Response ? next : Response.json(next);
  });
  return { fetch, queries };
}

const booker = {
  id: "Q160082",
  name: "Booker Prize",
  aliases: [],
  type: "literary award",
  url: "https://www.wikidata.org/wiki/Q160082",
};

describe("Wikidata matching helpers", () => {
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

  it("tries a title as given, in title case and in sentence case", () => {
    expect(titleSpellings("  never let  me go ")).toEqual(["never let me go", "Never Let Me Go", "Never let me go"]);
    expect(titleSpellings("the remains of the day")).toContain("The Remains of the Day");
    expect(titleSpellings(" ")).toEqual([]);
  });

  it("compares authors written either way round", () => {
    expect(authorKey("Stuart, Douglas")).toBe("douglas stuart");
    expect(authorKey(" Douglas  Stuart ")).toBe("douglas stuart");
  });

  it("matches every reference given in one query", () => {
    const query = bookMatchQuery({
      isbn: "9780802148049",
      title: "shuggie bain",
      author: "Douglas Stuart",
      ids: { librarything: "23737379", goodreads: "72463055" },
    });
    expect(query).toContain('"978-0-8021-4804-9"');
    expect(query).toContain('VALUES ?match_librarything { "23737379" } ?item wdt:P1085 ?match_librarything');
    expect(query).toContain('VALUES ?match_goodreads { "72463055" } ?item wdt:P8383 ?match_goodreads');
    expect(query).toContain("OPTIONAL { ?matchedWork wdt:P1085 ?librarything }");
    expect(query).toContain('"Shuggie Bain"@en');
    expect(query).toContain('LCASE(STR(?authorName)) = "douglas stuart"');
    expect(query).toContain('hint:Query hint:optimizer "None"');
  });

  it("reads shortlists, finalists and longlists from stage item labels", () => {
    expect(wikidataStage("Booker Prize shortlist")).toEqual({ stage: "shortlist", label: "Booker Prize shortlist" });
    expect(wikidataStage("German Book Prize longlist")?.stage).toBe("longlist");
    expect(wikidataStage("finalist")?.stage).toBe("shortlist");
    expect(wikidataStage("Bokmål")).toBeUndefined();
  });
});

describe("Wikidata awards for a book", () => {
  it("finds the work through its edition's ISBN and keeps one entry when book and author both state it", async () => {
    const { fetch, queries } = service(...recorded("isbn-shortlist", 2));
    const entries = await createWikidataAwardLookup({ fetch }).forBook({ isbn: "0593416120" });
    expect(entries).toEqual([
      {
        source: "wikidata",
        award: booker,
        workId: "Q110281143",
        title: "Oh William!",
        stages: [{ stage: "shortlist", label: "Booker Prize shortlist" }],
        year: 2022,
        isbns: ["9780593416129"],
        workIds: expect.objectContaining({ wikidata: "Q110281143" }),
      },
    ]);
    expect(queries[0]).toContain('"978-0-593-41612-9"');
    expect(queries[1]).toContain("wd:Q134417505");
    expect(queries[1]).toContain("wd:Q110281143");
    const [input, init] = fetch.mock.calls[0]!;
    expect(input).toBe("https://query.wikidata.org/sparql");
    expect(init).toMatchObject({
      method: "POST",
      headers: { Accept: "application/sparql-results+json" },
      credentials: "omit",
      retryOnRateLimit: true,
    });
  });

  it("marks wins and plain nominations", async () => {
    const { fetch } = service(...recorded("isbn-winner", 2));
    const entries = await createWikidataAwardLookup({ fetch }).forBook({ isbn: "9780802148049" });
    expect(entries.find(({ award }) => award.name === "Booker Prize")).toMatchObject({
      title: "Shuggie Bain",
      year: 2020,
      stages: [{ stage: "winner", label: "Winner" }],
    });
    expect(entries.filter(({ stages }) => stages[0]?.stage === "nominee").map(({ award }) => award.name)).toContain(
      "National Book Award for Fiction",
    );
  });

  it("matches a title and author and reports the work's IDs in other catalogs", async () => {
    const { fetch, queries } = service(...recorded("title-author", 2));
    const entries = await createWikidataAwardLookup({ fetch }).forBook({
      title: "shuggie bain",
      author: "Stuart, Douglas",
    });
    expect(queries[0]).toContain('"Shuggie Bain"@en');
    expect(entries.find(({ award }) => award.name === "Booker Prize")).toMatchObject({
      workId: "Q100997892",
      isbns: [],
      workIds: { wikidata: "Q100997892", librarything: "23737379", openlibrary: "OL20645179W", goodreads: "72463055" },
    });
  });

  it("matches another catalog's work ID", async () => {
    const { fetch, queries } = service(...recorded("librarything-id", 2));
    const entries = await createWikidataAwardLookup({ fetch }).forBook({ ids: { librarything: "115" } });
    expect(queries[0]).toContain('VALUES ?match_librarything { "115" } ?item wdt:P1085 ?match_librarything');
    expect(entries.map(({ title }) => title)).toContain("Harry Potter and the Order of the Phoenix");
  });

  it("looks up linked IDs for a Wikidata item and rejects a malformed one", async () => {
    const [match, awards] = recorded("librarything-id", 2);
    const { fetch, queries } = service(match, awards);
    await createWikidataAwardLookup({ fetch }).forBook({ ids: { wikidata: "Q80817" } });
    expect(queries).toHaveLength(2);
    await expect(createWikidataAwardLookup({ fetch }).forBook({ ids: { wikidata: "80817" } })).rejects.toThrow(
      "not a Wikidata item ID",
    );
  });

  it("asks Open Library for the work when no Wikidata item has the ISBN", async () => {
    const [noMatch, olMatch, awards] = recorded("open-library-fallback", 3);
    const { fetch, queries } = service(noMatch, fixture("openlibrary-edition-9780571224142"), olMatch, awards);
    const openLibrary = createOpenLibraryClient({ fetch, minIntervalMs: 0 });
    const entries = await createWikidataAwardLookup({ fetch, openLibrary }).forBook({ isbn: "9780571224142" });
    expect(String(fetch.mock.calls[1]![0])).toBe("https://openlibrary.org/isbn/9780571224142.json");
    expect(queries[2]).toContain('VALUES ?match_openlibrary { "OL59038W" } ?item wdt:P648 ?match_openlibrary');
    expect(entries.find(({ award }) => award.name === "Booker Prize")).toMatchObject({
      title: "Never Let Me Go",
      isbns: ["9780571224142"],
    });
  });

  it("falls back when an ISBN matches an edition without an award-bearing work", async () => {
    const [, olMatch, awards] = recorded("open-library-fallback", 3);
    const editionMatch = {
      results: { bindings: [{ item: { type: "uri", value: "http://www.wikidata.org/entity/Q123" } }] },
    };
    const empty = { results: { bindings: [] } };
    const { fetch } = service(editionMatch, empty, olMatch, awards);
    const openLibrary = { workForIsbn: vi.fn(async () => "OL59038W") };
    const entries = await createWikidataAwardLookup({ fetch, openLibrary }).forBook({ isbn: "9780571224142" });
    expect(openLibrary.workForIsbn).toHaveBeenCalledOnce();
    expect(entries.find(({ award }) => award.name === "Booker Prize")).toBeDefined();
  });

  it("returns linked IDs for a matched work without Wikidata awards", async () => {
    const match = {
      results: {
        bindings: [
          {
            item: { type: "uri", value: "http://www.wikidata.org/entity/Q123" },
            librarything: { type: "literal", value: "115" },
          },
        ],
      },
    };
    const { fetch } = service(match, { results: { bindings: [] } });
    const lookup = createWikidataAwardLookup({ fetch });
    const result = await lookup.matchBook!({ title: "Example" });
    expect(result).toEqual({ entries: [], workIds: [{ wikidata: "Q123", librarything: "115" }] });
  });

  it("finds feed awards through an award-free Wikidata match", async () => {
    const match = {
      results: {
        bindings: [
          {
            item: { type: "uri", value: "http://www.wikidata.org/entity/Q80817" },
            librarything: { type: "literal", value: "115" },
          },
        ],
      },
    };
    const { fetch } = service(match, { results: { bindings: [] } });
    const feed = createIndexedAwardLookup(
      createLibraryThingAwardSource({
        awardsPath: fileURLToPath(new URL("./fixtures/librarything-awards.xml", import.meta.url)),
      }),
    );
    const socket = createAwardSocket([createWikidataAwardLookup({ fetch }), feed]);
    const result = await socket.forBook({ title: "Harry Potter and the Order of the Phoenix" });
    expect(result.failures).toEqual([]);
    expect(result.entries).toEqual([
      expect.objectContaining({
        source: "librarything",
        workId: "115",
        award: expect.objectContaining({ name: "WH Smith Literary Award" }),
      }),
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("asks nothing more when nothing matches and no fallback is set", async () => {
    const [noMatch] = recorded("open-library-fallback", 1);
    const { fetch } = service(noMatch);
    await expect(createWikidataAwardLookup({ fetch }).forBook({ isbn: "9780571224142" })).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("Wikidata award search", () => {
  it("finds awards by name, then asks only for nominations in that year", async () => {
    const { fetch, queries } = service(...recorded("search-shortlist", 2));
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
    await expect(
      createWikidataAwardLookup({ fetch: service().fetch }).search({ source: "librarything" }),
    ).resolves.toEqual([]);
    const [names, statements] = recorded("search-shortlist", 2);
    const tooManyAwards = service(names);
    await expect(
      createWikidataAwardLookup({ fetch: tooManyAwards.fetch, maxAwards: 3 }).search({ award: "booker" }),
    ).rejects.toThrow("more than 3 Wikidata awards");
    const tooManyRows = service(names, statements);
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
    await expect(lookup.forBook({ isbn: "9780802148049" })).rejects.toThrow("retry after 30 seconds");
    await expect(lookup.forBook({ isbn: "9780802148049" })).rejects.toThrow("HTTP 500");
    await expect(lookup.forBook({ isbn: "9780802148049" })).rejects.toBeInstanceOf(ProviderError);
  });

  it("passes a gateway ConfigError through instead of calling it a network failure", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new ConfigError("Create contact.json with a contact.");
    });
    await expect(createWikidataAwardLookup({ fetch }).forBook({ isbn: "9780802148049" })).rejects.toThrow(
      "Create contact.json",
    );
  });
});

describe("Wikidata with a failing Open Library", () => {
  it("keeps the linked IDs Wikidata found when the Open Library fallback fails", async () => {
    const match = {
      results: {
        bindings: [
          {
            item: { type: "uri", value: "http://www.wikidata.org/entity/Q123" },
            librarything: { type: "literal", value: "115" },
          },
        ],
      },
    };
    const { fetch } = service(match, { results: { bindings: [] } });
    const openLibrary = {
      workForIsbn: vi.fn(async () => {
        throw new ProviderError("Open Library is rate limiting requests; try again later.");
      }),
    };
    const result = await createWikidataAwardLookup({ fetch, openLibrary }).matchBook?.({ isbn: "9780571224142" });
    expect(result?.workIds).toEqual([{ wikidata: "Q123", librarything: "115" }]);
  });
});
