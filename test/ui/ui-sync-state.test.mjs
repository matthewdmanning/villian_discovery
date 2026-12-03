import { describe, expect, it } from "vitest";
import { lacksApproval, remainingOperations, visibleSyncOperations } from "../../ui/src/features/sync/sync-state.ts";

const op = (id, extra = {}) => ({
  id,
  bookId: `book-${id}`,
  groupId: `group-${id}`,
  title: `Book ${id}`,
  field: "rating",
  target: "fable",
  source: "libby",
  before: undefined,
  after: 4,
  removal: false,
  ...extra,
});

describe("remaining operations after an apply", () => {
  it("keeps selected changes that failed and drops those that succeeded", () => {
    const operations = [op("a"), op("b"), op("c")];
    const review = { selected: ["a", "b"], removals: [] };
    const report = {
      outcomes: [
        { operationId: "a", status: "success", message: "" },
        { operationId: "b", status: "failed", message: "" },
      ],
    };
    expect(remainingOperations(operations, review, report).map((o) => o.id)).toEqual(["b"]);
    expect(remainingOperations(operations, review).map((o) => o.id)).toEqual(["a", "b"]);
  });
});

describe("visible shelf operations", () => {
  const conflict = op("conflict", { before: { value: 2 } });
  const quiet = op("quiet");
  const addition = op("add", { create: { title: "Dune" } });
  const removal = op("remove", { before: { value: 5 }, after: null, removal: true });

  it("shows only overwrites and additions by default, removals first", () => {
    expect(visibleSyncOperations([conflict, quiet, addition, removal], false).map((o) => o.id)).toEqual([
      "remove",
      "conflict",
      "add",
    ]);
  });

  it("shows non-conflicting changes when the user asks for them and leaves the plan order intact", () => {
    const operations = [quiet, removal, conflict];
    expect(visibleSyncOperations(operations, true).map((o) => o.id)).toEqual(["remove", "quiet", "conflict"]);
    expect(operations.map((o) => o.id)).toEqual(["quiet", "remove", "conflict"]);
  });
});

describe("approval gate for apply", () => {
  it("requires explicit removal approval and refuses blocked changes", () => {
    const removal = op("r", { removal: true, after: null });
    expect(lacksApproval([removal], { selected: ["r"], removals: [] })).toBe(true);
    expect(lacksApproval([removal], { selected: ["r"], removals: ["r"] })).toBe(false);
    expect(lacksApproval([op("b", { blocked: "Libby is authoritative" })], { selected: ["b"], removals: [] })).toBe(
      true,
    );
    expect(lacksApproval([op("ok")], { selected: ["ok"], removals: [] })).toBe(false);
  });
});
