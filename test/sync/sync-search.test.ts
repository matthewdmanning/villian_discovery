import { describe, expect, it } from "vitest";
import type { BookSnapshot } from "../../src/sync/sync.js";
import { exactWorkEdition } from "../../src/sync/sync-adapters.js";

// Fable's catalog search is undocumented, so these tests check our matching rule on our own types only.
const loan = (over: Partial<BookSnapshot> = {}): BookSnapshot => ({
  bookId: "libby:1",
  title: "Project Hail Mary",
  author: "Andy Weir",
  isbn: "9780593135204",
  format: "audiobook",
  fields: {},
  ...over,
});
const edition = { title: "Project Hail Mary", authors: ["Andy Weir"], format: "audiobook" as const };

describe("exactWorkEdition", () => {
  it("does not confirm the same title and author when the loan has an ISBN", () => {
    expect(exactWorkEdition(loan(), edition)).toBe(false);
  });

  it("confirms the same title, author and format for a loan without an ISBN", () => {
    expect(exactWorkEdition(loan({ isbn: undefined }), edition)).toBe(true);
  });

  it("keeps other formats, titles and authors unconfirmed for a loan without an ISBN", () => {
    const withoutIsbn = loan({ isbn: undefined });
    expect(exactWorkEdition(withoutIsbn, { ...edition, format: "ebook" })).toBe(false);
    expect(exactWorkEdition(withoutIsbn, { ...edition, title: "The Martian" })).toBe(false);
    expect(exactWorkEdition(withoutIsbn, { ...edition, authors: ["Another Author"] })).toBe(false);
  });
});
