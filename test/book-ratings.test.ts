import { describe, expect, it, vi } from "vitest";
import {
  type BookRatingSource,
  createBigBookRatingSource,
  createBookRatingSocket,
  createOpenLibraryRatingSource,
} from "../src/book-ratings.js";

const ISBN = "9780593135204";
const ISBN10 = "0593135202";
const book = { id: 123, title: "Project Hail Mary", rating: { average: 0.87 } };

describe("Big Book rating source", () => {
  it("looks up a canonical ISBN with a header key and returns only the available rating", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ books: [[book]] }));
    const result = await createBigBookRatingSource({ apiKey: "secret", fetch }).byIsbn(ISBN10);
    expect(result).toEqual({ source: "big-book", isbn: ISBN, title: book.title, rating: { average: 0.87 } });
    const [input, init] = fetch.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.href).toBe("https://api.bigbookapi.com/search-books?isbn=9780593135204&number=1&group-results=false");
    expect(url.href).not.toContain("secret");
    expect(init).toMatchObject({
      headers: { Accept: "application/json", "x-api-key": "secret" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("returns no result when the book or rating is unavailable", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ books: [] }))
      .mockResolvedValueOnce(Response.json({ books: [[{ id: 123, title: "Unrated" }]] }));
    const source = createBigBookRatingSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
  });

  it("rejects invalid ISBNs and mismatched or malformed provider data", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ books: [[{ ...book, identifiers: { isbn_13: "9780441013593" } }]] }))
      .mockResolvedValueOnce(Response.json({ books: [[{ ...book, rating: { average: 9 } }]] }));
    const source = createBigBookRatingSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn("bad isbn")).rejects.toThrow("valid ISBN");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("mismatched ISBN");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("invalid book data");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports quota and rate limit errors without exposing the key", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 402 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    const source = createBigBookRatingSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn(ISBN)).rejects.toThrow("quota is exhausted");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("rate limiting");
  });
});

describe("Open Library rating source", () => {
  const edition = { title: "Project Hail Mary", isbn_13: [ISBN], works: [{ key: "/works/OL21745884W" }] };

  it("resolves an ISBN to a work and normalizes its rating with the count", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(edition))
      .mockResolvedValueOnce(Response.json({ summary: { average: 4.5, count: 20 } }));
    const source = createOpenLibraryRatingSource({
      fetch,
      minIntervalMs: 0,
      userAgent: "libby-shelf (test@example.org)",
    });
    await expect(source.byIsbn(ISBN10)).resolves.toEqual({
      source: "open-library",
      isbn: ISBN,
      title: "Project Hail Mary",
      rating: { average: 0.9, count: 20 },
    });
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `https://openlibrary.org/isbn/${ISBN}.json`,
      "https://openlibrary.org/works/OL21745884W/ratings.json",
    ]);
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      headers: { Accept: "application/json", "User-Agent": "libby-shelf (test@example.org)" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("returns no result for an unknown edition, missing work, or unrated work", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ title: "No work", isbn_13: [ISBN] }))
      .mockResolvedValueOnce(Response.json(edition))
      .mockResolvedValueOnce(Response.json({ summary: { average: null, count: 0 } }));
    const source = createOpenLibraryRatingSource({ fetch, minIntervalMs: 0 });
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("rejects mismatched editions and invalid rating data", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ ...edition, isbn_13: ["9780441013593"] }))
      .mockResolvedValueOnce(Response.json(edition))
      .mockResolvedValueOnce(Response.json({ summary: { average: 6, count: 1 } }));
    const source = createOpenLibraryRatingSource({ fetch, minIntervalMs: 0 });
    await expect(source.byIsbn(ISBN)).rejects.toThrow("mismatched ISBN");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("invalid rating data");
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("book rating socket", () => {
  it("accepts more than one provider and keeps their results separate", async () => {
    const bigBook = createBigBookRatingSource({
      apiKey: "secret",
      fetch: vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ books: [[book]] })),
    });
    const written: BookRatingSource = {
      id: "written-reviews",
      byIsbn: async (isbn) => ({ source: "written-reviews", isbn, reviews: [{ text: "Enjoyed it" }] }),
    };
    await expect(createBookRatingSocket([bigBook, written]).byIsbn(ISBN10)).resolves.toEqual([
      { source: "big-book", isbn: ISBN, title: book.title, rating: { average: 0.87 } },
      { source: "written-reviews", isbn: ISBN, reviews: [{ text: "Enjoyed it" }] },
    ]);
  });

  it("keeps a working provider when another fails, but reports total failure", async () => {
    const failing: BookRatingSource = {
      id: "failing",
      byIsbn: async () => {
        throw new Error("offline");
      },
    };
    const working: BookRatingSource = { id: "working", byIsbn: async (isbn) => ({ source: "working", isbn }) };
    await expect(createBookRatingSocket([failing, working]).byIsbn(ISBN)).resolves.toEqual([
      { source: "working", isbn: ISBN },
    ]);
    await expect(createBookRatingSocket([failing]).byIsbn(ISBN)).rejects.toThrow("offline");
    expect(() => createBookRatingSocket([working, working])).toThrow("unique");
  });
});
