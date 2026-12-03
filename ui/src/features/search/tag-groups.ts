import type { TagGroups } from "../../../../src/libby/libby-lists.ts";
import { toggleTag, unionTags } from "./list-query.ts";

export type TagGroupKey = "includes" | "excludes";

/** Groups as shown: an empty query still shows one empty group. */
export const displayGroups = (groups: TagGroups): TagGroups => (groups.length ? groups : [[]]);

/** Drop one tag from one AND group. */
export const removeTagFromGroup = (groups: TagGroups, index: number, id: string): TagGroups =>
  groups.map((group, i) => (i === index ? toggleTag(group, id) : group));

export const removeGroup = (groups: TagGroups, index: number): TagGroups => groups.filter((_, i) => i !== index);

export const addEmptyGroup = (groups: TagGroups): TagGroups => [...displayGroups(groups), []];

/**
 * Drop one tag in simple (non-boolean) mode, where all included tags form one AND group
 * and each excluded tag stands alone.
 */
export function removeSimpleTag(key: TagGroupKey, groups: TagGroups, id: string): TagGroups {
  const next = toggleTag(unionTags(groups), id);
  return key === "includes" ? [next] : next.length ? next.map((tag) => [tag]) : [[]];
}

/** Add a picked tag. In simple mode excluded tags stay one per group; otherwise it joins `groupIndex`. */
export function addTag(
  key: TagGroupKey,
  groups: TagGroups,
  id: string,
  boolean: boolean,
  groupIndex: number,
): TagGroups {
  const index = boolean ? groupIndex : 0;
  if (!boolean && key === "excludes") return [...groups.filter((group) => group.length), [id]];
  return groups.length ? groups.map((group, i) => (i === index ? [...group, id] : group)) : [[id]];
}
