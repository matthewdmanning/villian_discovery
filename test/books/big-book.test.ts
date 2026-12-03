import { describe, expect, it, vi } from "vitest";
import { createBigBookClient } from "../../src/books/big-book.js";
import { createBigBookRatingSource } from "../../src/books/book-ratings.js";
import { createBigBookRecommendationSource } from "../../src/books/book-recommendations.js";

const ISBN = "9780593135204";
const found = { books: [[{ id: 123, title: "Project Hail Mary", rating: { average: 0.87 } }]] };
const similar = { similar_books: [{ id: 456, title: "The Martian" }] };

function fakeBigBook() {
  return vi.fn<typeof globalThis.fetch>(async (input) =>
    Response.json(String(input).includes("/similar") ? similar : found),
  );
}
const searches = (fetch: ReturnType<typeof fakeBigBook>) =>
  fetch.mock.calls.filter(([url]) => String(url).includes("search-books")).length;

describe("shared Big Book client", () => {
  it("searches an ISBN once for both ratings and recommendations", async () => {
    const fetch = fakeBigBook();
    const client = createBigBookClient({ apiKey: "secret", fetch });
    const [rating, recommendations] = await Promise.all([
      createBigBookRatingSource({ client }).byIsbn(ISBN),
      createBigBookRecommendationSource({ client }).byIsbn(ISBN),
    ]);
    expect(rating?.rating).toEqual({ average: 0.87 });
    expect(recommendations?.items).toEqual([{ itemId: "456", title: "The Martian" }]);
    await createBigBookRatingSource({ client }).byIsbn(ISBN);
    expect(searches(fetch)).toBe(1);
  });

  it("searches again once the lookup expires", async () => {
    let time = 0;
    const fetch = fakeBigBook();
    const client = createBigBookClient({ apiKey: "secret", fetch, lookupTtlMs: 1_000, now: () => time });
    await client.bookByIsbn(ISBN);
    time = 999;
    await client.bookByIsbn(ISBN);
    expect(searches(fetch)).toBe(1);
    time = 1_000;
    await client.bookByIsbn(ISBN);
    expect(searches(fetch)).toBe(2);
  });

  it("explains a rejected key without exposing it", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    const error = await createBigBookClient({ apiKey: "secret", fetch })
      .bookByIsbn(ISBN)
      .catch((caught: unknown) => caught);
    expect(error).toHaveProperty("message", "Big Book API rejected the key; check BIG_BOOK_API_KEY.");
  });

  it("does not reuse a failed lookup", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(found));
    const client = createBigBookClient({ apiKey: "secret", fetch });
    await expect(client.bookByIsbn(ISBN)).rejects.toThrow("HTTP 503");
    await expect(client.bookByIsbn(ISBN)).resolves.toMatchObject({ id: 123 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
