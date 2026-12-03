import { describe, expect, it } from "vitest";
import {
  addEmptyGroup,
  addTag,
  removeGroup,
  removeSimpleTag,
  removeTagFromGroup,
} from "../../ui/src/features/search/tag-groups.ts";

describe("tag group edits", () => {
  it("adds a picked tag to the chosen OR group in boolean mode", () => {
    expect(addTag("includes", [["fantasy"], ["horror"]], "gothic", true, 1)).toEqual([
      ["fantasy"],
      ["horror", "gothic"],
    ]);
  });

  it("starts the first group when the query has no groups yet", () => {
    expect(addTag("includes", [], "fantasy", false, 0)).toEqual([["fantasy"]]);
  });

  it("keeps simple-mode includes in one group and puts each new exclude in its own group", () => {
    expect(addTag("includes", [["fantasy", "horror"]], "gothic", false, 0)).toEqual([["fantasy", "horror", "gothic"]]);
    expect(addTag("excludes", [["romance"]], "erotica", false, 0)).toEqual([["romance"], ["erotica"]]);
    expect(addTag("excludes", [[]], "romance", false, 0)).toEqual([["romance"]]);
  });

  it("removes a tag from only its own group", () => {
    expect(removeTagFromGroup([["fantasy", "gothic"], ["gothic"]], 0, "gothic")).toEqual([["fantasy"], ["gothic"]]);
  });

  it("removes a group and adds an empty OR group, including to an empty query", () => {
    expect(removeGroup([["fantasy"], ["horror"]], 0)).toEqual([["horror"]]);
    expect(addEmptyGroup([["fantasy"]])).toEqual([["fantasy"], []]);
    expect(addEmptyGroup([])).toEqual([[], []]);
  });

  it("removes a simple-mode tag and leaves an empty group when the last exclude goes", () => {
    expect(removeSimpleTag("includes", [["fantasy", "horror"]], "horror")).toEqual([["fantasy"]]);
    expect(removeSimpleTag("excludes", [["romance"], ["erotica"]], "romance")).toEqual([["erotica"]]);
    expect(removeSimpleTag("excludes", [["romance"]], "romance")).toEqual([[]]);
  });
});
