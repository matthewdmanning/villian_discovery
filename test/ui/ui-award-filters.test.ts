import { describe, expect, it } from "vitest";
import type { AwardEntry } from "../../src/awards/award-source.js";
import { awardGroups, filterAwards } from "../../ui/src/features/awards/award-filters.js";

const entry = (name: string, stage: AwardEntry["stages"][number]["stage"], source = "wikidata"): AwardEntry => ({
  source,
  award: { id: name, name, aliases: [] },
  workId: `${name}-${stage}`,
  title: `${name} ${stage}`,
  stages: [{ stage, label: stage }],
  isbns: [],
});

describe("award result filters", () => {
  const entries = [entry("Booker", "winner"), entry("Booker", "shortlist", "librarything"), entry("Hugo", "nominee")];

  it("groups one award across sources and shows all results until a checkbox is selected", () => {
    expect(awardGroups(entries)).toHaveLength(2);
    expect(filterAwards(entries, {})).toEqual(entries);
    expect(filterAwards(entries, { booker: { stages: [] } })).toEqual(entries.slice(0, 2));
  });

  it("combines awards with OR and narrows stages within each award", () => {
    expect(filterAwards(entries, { booker: { stages: ["shortlist"] }, hugo: { stages: [] } })).toEqual([
      entries[1],
      entries[2],
    ]);
    expect(filterAwards(entries, { booker: { stages: ["longlist"] } })).toEqual([]);
  });
});
