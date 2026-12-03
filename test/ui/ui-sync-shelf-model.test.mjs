import { describe, expect, it } from "vitest";
import {
  applyMatchChoice,
  buildShelf,
  matchHeading,
  matchPickerBookIds,
  matchPickerFor,
  shelfLineModel,
} from "../../ui/src/features/sync/shelf-model.ts";

const libbyBook = (extra = {}) => ({
  bookId: "libby:1001",
  title: "Project Hail Mary",
  author: "Andy Weir",
  format: "audiobook",
  fields: {},
  ...extra,
});

const planWith = (overrides = {}) => ({
  conflicts: [],
  catalogMatches: {},
  operations: [],
  options: {},
  groups: [],
  schemas: { libby: ["checkedOut"], fable: ["rating"] },
  snapshots: { libby: [libbyBook()], fable: [] },
  ...overrides,
});

describe("match picker for an unsynced checkout", () => {
  it("needs no choice when a Fable library edition has the same ISBN in ISBN-10 or ISBN-13 form", () => {
    const plan = planWith({
      snapshots: {
        libby: [libbyBook({ isbn: "0593135202" })],
        fable: [{ bookId: "fable:9", title: "Project Hail Mary", isbn: "978-0-593-13520-4", fields: {} }],
      },
      conflicts: [{ message: "Possible match", libbyBookIds: ["libby:1001"], fableBookIds: ["fable:9"] }],
    });
    expect(matchPickerFor(plan, "libby:1001")?.kind).toBe("exact");
  });

  it("offers Fable library and catalog editions, hiding catalog editions already in the Fable library", () => {
    const plan = planWith({
      snapshots: {
        libby: [libbyBook()],
        fable: [{ bookId: "fable:9", providerId: "cat-1", title: "Project Hail Mary", fields: {} }],
      },
      conflicts: [{ message: "Possible match", libbyBookIds: ["libby:1001"], fableBookIds: ["fable:9"] }],
      catalogMatches: {
        "libby:1001": [
          { id: "cat-1", title: "Project Hail Mary" },
          { id: "cat-2", title: "Project Hail Mary", format: "ebook" },
        ],
      },
    });
    const picker = matchPickerFor(plan, "libby:1001");
    expect(picker).toMatchObject({ kind: "choose", hasChoice: true, selected: "" });
    expect(picker.libraryCandidates.map((book) => book.bookId)).toEqual(["fable:9"]);
    expect(picker.catalogCandidates.map((match) => match.id)).toEqual(["cat-2"]);
  });

  it("tells the user to preview again when the Fable catalog lookup failed", () => {
    const plan = planWith({ catalogMatches: { "libby:1001": null } });
    expect(matchPickerFor(plan, "libby:1001")).toMatchObject({
      kind: "choose",
      hasChoice: false,
      catalogLookupFailed: true,
      noCatalogResult: "Fable catalog lookup failed. Preview again to retry.",
    });
  });

  it("shows the chosen catalog edition as selected even when no other candidates remain", () => {
    const plan = planWith({ options: { catalogSelections: { "libby:1001": "cat-2" } } });
    expect(matchPickerFor(plan, "libby:1001")).toMatchObject({ selected: "catalog:cat-2", hasChoice: true });
  });

  it("lists books to decide: open conflicts, chosen matches and catalog results, but not empty lookups", () => {
    const plan = planWith({
      conflicts: [{ message: "m", libbyBookIds: ["libby:1"], fableBookIds: ["fable:1"] }],
      options: { matches: { "libby:2": "fable:2" }, catalogSelections: { "libby:3": "cat-3" } },
      catalogMatches: { "libby:4": [{ id: "cat-4", title: "Dune" }], "libby:5": [], "libby:6": null },
    });
    expect(matchPickerBookIds(plan)).toEqual(["libby:1", "libby:2", "libby:3", "libby:4", "libby:6"]);
  });

  it("describes the Libby book with author, format and ISBN", () => {
    expect(matchHeading({ title: "Dune", format: "print", isbn: "9780441172719" })).toBe(
      "Match Dune by Unknown author · Physical book · ISBN 9780441172719",
    );
  });
});

describe("choosing a match", () => {
  it("replaces an earlier library choice when the user picks a catalog edition", () => {
    const options = { matches: { "libby:1": "fable:1", "libby:2": "fable:2" }, catalogSelections: {} };
    expect(applyMatchChoice(options, "libby:1", "catalog:cat-9")).toEqual({
      matches: { "libby:2": "fable:2" },
      catalogSelections: { "libby:1": "cat-9" },
    });
  });

  it("clears the choice for one book only when the user leaves it unmatched", () => {
    const options = { matches: { "libby:1": "fable:1" }, catalogSelections: { "libby:2": "cat-2" } };
    expect(applyMatchChoice(options, "libby:1", "")).toEqual({
      matches: {},
      catalogSelections: { "libby:2": "cat-2" },
    });
  });
});

const row = (bookId, field, value, extra = {}) => ({ bookId, title: `Title ${bookId}`, field, value, ...extra });

describe("Shelf contents", () => {
  it("lists checked-out books and books with unresolved conflicts, and keeps a returned book as unopened or finished", () => {
    const rows = [
      row("a", "checkedOut", true),
      row("b", "checkedOut", false),
      row("c", "checkedOut", false),
      row("c", "rating", undefined, {
        conflict: "Ratings differ",
        libby: { value: 3 },
        fable: { value: 5 },
      }),
    ];
    const plan = planWith({
      pendingReturned: [
        { bookId: "libby:7", title: "Returned early" },
        { bookId: "libby:8", title: "Returned done", progress: 100 },
      ],
    });
    const shelf = buildShelf(plan, rows, [], () => undefined);
    expect(shelf.shelfBooks.map((book) => [book.groupId, book.status])).toEqual([
      ["a", "unopened"],
      ["c", "unopened"],
      ["returned:libby:7", "unopened"],
      ["returned:libby:8", "finished"],
    ]);
    expect([...shelf.returnedBooks.keys()]).toEqual(["returned:libby:7", "returned:libby:8"]);
  });

  it("keeps a returned book on the Shelf only while its changes are unapplied", () => {
    const rows = [row("a", "checkedOut", false)];
    const operations = [{ id: "op1", groupId: "a" }];
    expect(buildShelf(planWith(), rows, operations, () => "failed").shelfBooks.map((b) => b.groupId)).toEqual(["a"]);
    expect(buildShelf(planWith(), rows, operations, () => "success").shelfBooks).toEqual([]);
  });
});

describe("Shelf line for one book", () => {
  const book = { groupId: "g1", title: "Dune", checkedOut: true, progress: 40, status: "progress", rows: [] };
  const operation = (id, field, before, after, extra = {}) => ({
    id,
    groupId: "g1",
    field,
    before: before === undefined ? undefined : { value: before },
    after,
    removal: false,
    ...extra,
  });
  const noOutcome = () => undefined;

  it("shows a rating change and a finished-status change from the app's operations", () => {
    const line = shelfLineModel(
      book,
      [operation("r", "rating", 3, 5), operation("f", "finished", undefined, true)],
      undefined,
      noOutcome,
    );
    expect(line.rating).toEqual({ before: 3, after: 5 });
    expect(line.status).toEqual({ before: "progress", after: "finished" });
  });

  it("shows no rating change when the rating is unchanged", () => {
    expect(shelfLineModel(book, [operation("r", "rating", 4, 4)], undefined, noOutcome).rating).toBeUndefined();
  });

  it("shows progress as a change until it is applied, then as the new value", () => {
    const progress = operation("p", "readingProgress", 40, 65);
    expect(shelfLineModel(book, [progress], undefined, noOutcome)).toMatchObject({
      progressChange: 25,
      progressCell: undefined,
    });
    const applied = shelfLineModel({ ...book, progress: undefined }, [progress], undefined, () => "success");
    expect(applied).toMatchObject({ progressChange: undefined, progressCell: 65 });
  });

  it("builds a byline of author, narrators and loan time, and links to the loan and Fable page", () => {
    const group = {
      groupId: "g1",
      title: "Dune",
      libby: [
        {
          bookId: "libby:1001",
          title: "Dune",
          author: "Frank Herbert",
          narrators: ["Scott Brick", "Orlagh Cassidy"],
          loanUrl: "https://libbyapp.com/open/loan/1",
          fields: {},
        },
      ],
      fable: [{ bookId: "fable:1", title: "Dune", pageUrl: "https://fable.co/book/dune", fields: {} }],
    };
    const line = shelfLineModel(book, [], group, noOutcome);
    expect(line.byline).toBe("Frank Herbert · Narrated by Scott Brick, Orlagh Cassidy");
    expect(line.loan).toBe("https://libbyapp.com/open/loan/1");
    expect(line.fablePage).toBe("https://fable.co/book/dune");
    expect(line.libbyId).toBe("1001");
  });

  it("reports a blocked progress change and keeps blocked changes out of the selectable ones", () => {
    const blocked = operation("p", "readingProgress", 40, 65, { blocked: "Libby is authoritative" });
    const line = shelfLineModel(
      book,
      [blocked, operation("r", "rating", 3, 5, { blocked: "Locked" })],
      undefined,
      noOutcome,
    );
    expect(line.progressBlocked).toBe("Libby is authoritative");
    expect(line.selectable).toEqual([]);
  });
});
