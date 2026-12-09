import { expect, it } from "vitest";
import { createWikidataAwardLookup } from "../../src/awards/wikidata-awards.ts";

// Checks the queries against the real Wikidata Query Service. Wikidata is edited by anyone, so this checks
// long-settled facts only.
const live = it.skipIf(process.env.AWARDS_LIVE_WIKIDATA_TEST !== "1");

live(
  "finds a Booker winner by ISBN and the 2005 Booker shortlist by name",
  async () => {
    const wikidata = createWikidataAwardLookup();
    const awards = await wikidata.byIsbn("9780802148049");
    expect(awards).toContainEqual(
      expect.objectContaining({
        award: expect.objectContaining({ id: "Q160082" }),
        title: "Shuggie Bain",
        year: 2020,
        stages: [{ stage: "winner", label: "Winner" }],
      }),
    );
    const shortlist = await wikidata.search({ award: "Booker Prize", stages: ["shortlist"], year: 2005 });
    expect(shortlist.map(({ title }) => title)).toContain("Never Let Me Go");
    expect(shortlist.every(({ stages }) => stages.some(({ stage }) => stage === "shortlist"))).toBe(true);
  },
  60_000,
);
