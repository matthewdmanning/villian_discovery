import type { AwardEntry, AwardStage } from "../../../../src/awards/award-source.ts";

export const stages: readonly AwardStage[] = ["winner", "shortlist", "longlist", "nominee"];

export const awardKey = (entry: AwardEntry) => entry.award.name.trim().toLocaleLowerCase();

export type AwardSelection = Record<string, { stages: AwardStage[] }>;

export function awardGroups(entries: readonly AwardEntry[]) {
  const groups = new Map<string, { name: string; entries: AwardEntry[] }>();
  for (const entry of entries) {
    const key = awardKey(entry);
    const group = groups.get(key) ?? { name: entry.award.name, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups].sort((a, b) => a[1].name.localeCompare(b[1].name));
}

/** Awards combine with OR; selected stages narrow their own award. No selection shows every result. */
export function filterAwards(entries: readonly AwardEntry[], selection: AwardSelection): AwardEntry[] {
  if (!Object.keys(selection).length) return [...entries];
  return entries.filter((entry) => {
    const selected = selection[awardKey(entry)];
    return selected && (!selected.stages.length || entry.stages.some(({ stage }) => selected.stages.includes(stage)));
  });
}
