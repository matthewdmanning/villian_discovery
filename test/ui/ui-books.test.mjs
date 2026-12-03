import { expect, it } from "vitest";
import { applyEdits, editRow, parseBookDraft } from "../../ui/src/features/books/books.ts";

const { books } = parseBookDraft("Piranesi by Susanna Clarke\nisbn:9780593135204", "auto");

it("applies a row's chosen format, action and library over the parsed book", () => {
  const edited = applyEdits(books, { 1: { mediaTypes: ["ebook"], action: "hold", libraries: ["nypl"] } });
  expect(edited[0]).toEqual(books[0]);
  expect(edited[1]).toMatchObject({
    isbn: "9780593135204",
    mediaTypes: ["ebook"],
    action: "hold",
    libraries: ["nypl"],
  });
});

it("removes a value when the reader clears its choice", () => {
  const withAction = applyEdits(books, { 0: { action: "hold" } });
  expect(withAction[0]?.action).toBe("hold");
  const cleared = applyEdits(books, editRow({ 0: { action: "hold" } }, 0, { action: undefined }));
  expect(cleared[0]).not.toHaveProperty("action");
});

it("keeps earlier choices on a row and other rows when one choice changes", () => {
  const first = editRow({}, 0, { action: "hold" });
  const second = editRow(first, 0, { mediaTypes: ["audiobook"] });
  const third = editRow(second, 1, { libraries: ["nypl"] });
  expect(third).toEqual({ 0: { action: "hold", mediaTypes: ["audiobook"] }, 1: { libraries: ["nypl"] } });
});
