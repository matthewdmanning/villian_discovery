import { describe, expect, it } from "vitest";
import { AWARD_CATALOG } from "../../src/awards/catalog/catalog.ts";
import { matchesAwardSearch, selectedEntries, toggleStage } from "../../ui/src/features/awards/award-filters.ts";
import { parseSearchQuery } from "../../ui/src/features/search/search-query.ts";

const entry = (name, stage, title = `${name} ${stage}`) => ({
  source: "wikidata",
  award: { id: name, name, aliases: [] },
  workId: title,
  title,
  stages: [{ stage, label: stage }],
  isbns: [],
});
const [booker, , , , hugo] = AWARD_CATALOG;

describe("award catalog", () => {
  it("has unique IDs and no list beyond winners where only winners are known", () => {
    expect(new Set(AWARD_CATALOG.map(({ id }) => id)).size).toBe(AWARD_CATALOG.length);
    expect(AWARD_CATALOG.find(({ id }) => id === "newbery-medal")?.lists).toEqual([]);
  });
});

describe("award selection", () => {
  const fetched = {
    [booker.id]: [
      entry("Booker Prize", "winner"),
      entry("Booker Prize", "shortlist"),
      entry("International Booker Prize", "winner"),
    ],
    [hugo.id]: [entry("Hugo Award for Best Novel", "nominee")],
  };

  it("toggles a stage and drops an award with no stage left", () => {
    const on = toggleStage({}, booker.id, "winner");
    expect(on).toEqual({ [booker.id]: ["winner"] });
    expect(toggleStage(on, booker.id, "winner")).toEqual({});
  });

  it("shows only selected stages of selected awards, and ignores other awards a source returned", () => {
    expect(selectedEntries(AWARD_CATALOG, fetched, {})).toEqual([]);
    expect(selectedEntries(AWARD_CATALOG, fetched, { [booker.id]: ["winner"] })).toEqual([fetched[booker.id][0]]);
    expect(selectedEntries(AWARD_CATALOG, fetched, { [booker.id]: ["shortlist"], [hugo.id]: ["nominee"] })).toEqual([
      fetched[booker.id][1],
      fetched[hugo.id][0],
    ]);
  });
});

describe("award search text", () => {
  const book = entry("Booker Prize", "winner", "Shuggie Bain");
  it("matches titles with the Search tab syntax and shows everything for no query", () => {
    expect(matchesAwardSearch(book, undefined)).toBe(true);
    expect(matchesAwardSearch(book, parseSearchQuery("shuggie"))).toBe(true);
    expect(matchesAwardSearch(book, parseSearchQuery("title:Piranesi"))).toBe(false);
  });
  it("matches an ISBN exactly", () => {
    const withIsbn = { ...book, isbns: ["9780802129451"] };
    expect(matchesAwardSearch(withIsbn, parseSearchQuery("9780802129451"))).toBe(true);
    expect(matchesAwardSearch(book, parseSearchQuery("9780802129451"))).toBe(false);
  });
});
