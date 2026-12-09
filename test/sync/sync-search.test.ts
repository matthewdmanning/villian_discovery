import { describe, expect, it } from "vitest";
import { fableAdapter } from "../../src/sync/sync-adapters.js";

const isbn = "9780593135204";
const otherIsbn = "9780593395561";

function search(book: Record<string, unknown>) {
  const get = async (_path: string, query: Record<string, string>) => ({
    books: query.q === "Project Hail Mary" || query.q === isbn ? [book] : [],
  });
  return fableAdapter(get as never).searchCatalog!(
    {
      bookId: "libby:1",
      title: "Project Hail Mary",
      author: "Andy Weir",
      isbn,
      format: "audiobook",
      fields: {},
    },
    0.5,
  );
}

describe("Fable catalog ISBN matching", () => {
  const candidate = {
    id: "audio-edition",
    title: "Project Hail Mary",
    isbn: otherIsbn,
    format: "audiobook",
    authors: [{ name: "Andy Weir" }],
  };

  it("does not confirm the same title and author when the audiobook ISBN differs", async () => {
    const matches = await search(candidate);

    expect(matches).toHaveLength(1);
    expect(matches[0]).not.toHaveProperty("automatic", true);
  });

  it("confirms an audiobook edition with the exact ISBN", async () => {
    const matches = await search({ ...candidate, isbn });

    expect(matches[0]).toMatchObject({ id: "audio-edition", format: "audiobook", automatic: true });
  });

  it("keeps a candidate with no ISBN unconfirmed", async () => {
    const { isbn: _isbn, ...withoutIsbn } = candidate;
    const matches = await search(withoutIsbn);

    expect(matches[0]).not.toHaveProperty("automatic", true);
  });

  it("does not offer an unrelated title as an exact match", async () => {
    const matches = await search({ ...candidate, title: "The Left Hand of Darkness" });

    expect(matches).toEqual([]);
  });
});
