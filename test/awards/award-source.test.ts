import { describe, expect, it } from "vitest";
import {
  type AwardEntry,
  type AwardSource,
  awardStage,
  buildAwardIndex,
  matchesAwardQuery,
} from "../../src/awards/award-source.js";

describe("award stages", () => {
  it.each([
    ["Winner", "winner"],
    ["Won", "winner"],
    ["Shortlist", "shortlist"],
    ["Short list", "shortlist"],
    ["Finalist", "shortlist"],
    ["Longlist", "longlist"],
    ["Long-listed", "longlist"],
    ["Nominee", "nominee"],
    ["Nominated", "nominee"],
    ["Honorable Mention", "other"],
    ["Runner-Up", "other"],
  ] as const)("maps %s to %s", (label, stage) => {
    expect(awardStage(label)).toBe(stage);
  });
});

const entry = (overrides: Partial<AwardEntry> = {}): AwardEntry => ({
  source: "one",
  award: { id: "1", name: "Example Prize", aliases: ["The Example"] },
  workId: "w1",
  stages: [{ stage: "longlist", label: "Longlist" }],
  year: 2024,
  category: "Fiction",
  isbns: ["9780143036692"],
  ...overrides,
});

describe("award queries", () => {
  it("matches any requested stage and text in a name, alias or category", () => {
    expect(matchesAwardQuery(entry(), { award: "the example", stages: ["shortlist", "longlist"] })).toBe(true);
    expect(matchesAwardQuery(entry(), { category: "fict", year: 2024 })).toBe(true);
    expect(matchesAwardQuery(entry(), { stages: ["winner"] })).toBe(false);
    expect(matchesAwardQuery(entry(), { year: 2023 })).toBe(false);
    expect(matchesAwardQuery(entry({ stages: [] }), { stages: ["longlist"] })).toBe(false);
    expect(matchesAwardQuery(entry({ stages: [] }), { award: "prize" })).toBe(true);
  });
});

describe("award index", () => {
  const source = (id: string, entries: AwardEntry[]): AwardSource => ({
    id,
    async *entries() {
      yield* entries;
    },
  });

  it("combines sources and keeps each source's work IDs apart", async () => {
    const index = await buildAwardIndex([source("one", [entry()]), source("two", [entry({ source: "two" })])]);
    expect(index.forIsbn("0143036696").map(({ source }) => source)).toEqual(["one", "two"]);
    expect(index.forWork("two", "w1")).toHaveLength(1);
    expect(index.search({ source: "one" })).toHaveLength(1);
    expect(() => index.forIsbn("not an isbn")).toThrow("valid ISBN");
  });

  it("rejects duplicate source IDs and entries attributed to another source", async () => {
    await expect(buildAwardIndex([source("one", []), source("one", [])])).rejects.toThrow("unique");
    await expect(buildAwardIndex([source("one", [entry({ source: "two" })])])).rejects.toThrow("another source");
  });
});
