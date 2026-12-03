import { describe, expect, it, vi } from "vitest";
import {
  type BookRecommendationSource,
  createBigBookRecommendationSource,
  createBookRecommendationSocket,
} from "../src/book-recommendations.js";
import { ProviderError } from "../src/errors.js";
import { createRecombeeRecommendationSource } from "../src/recombee.js";

const ISBN = "9780593135204";
const ISBN10 = "0593135202";
const search = { books: [[{ id: 123, title: "Project Hail Mary" }]] };

describe("Big Book recommendations", () => {
  it("resolves an ISBN and fetches similar books without exposing the key in URLs", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(search))
      .mockResolvedValueOnce(
        Response.json({ similar_books: [{ id: 456, title: "The Martian", image: "https://example.org/cover.jpg" }] }),
      );
    const result = await createBigBookRecommendationSource({ apiKey: "secret", fetch }).byIsbn(ISBN10, { count: 3 });
    expect(result).toEqual({
      source: "big-book",
      isbn: ISBN,
      itemId: "123",
      items: [{ itemId: "456", title: "The Martian", coverUrl: "https://example.org/cover.jpg" }],
    });
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `https://api.bigbookapi.com/search-books?isbn=${ISBN}&number=1&group-results=false`,
      "https://api.bigbookapi.com/123/similar?number=3",
    ]);
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      headers: { Accept: "application/json", "x-api-key": "secret" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("returns no result for an unknown ISBN and rejects invalid counts before a request", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ books: [] }));
    const source = createBigBookRecommendationSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn(ISBN)).resolves.toBeNull();
    await expect(source.byIsbn(ISBN, { count: 0 })).rejects.toThrow("count");
    await expect(source.byIsbn("bad isbn")).rejects.toThrow("valid ISBN");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects mismatched and malformed provider data", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ books: [[{ id: 123, identifiers: { isbn_13: "9780441013593" } }]] }))
      .mockResolvedValueOnce(Response.json(search))
      .mockResolvedValueOnce(Response.json({ similar_books: [{ id: "wrong", title: "Bad" }] }));
    const source = createBigBookRecommendationSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn(ISBN)).rejects.toThrow("mismatched ISBN");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("invalid recommendation data");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("drops cover images that are not HTTPS and rejects counts above 100", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(search))
      .mockResolvedValueOnce(
        Response.json({ similar_books: [{ id: 456, title: "The Martian", image: "http://example.org/cover.jpg" }] }),
      );
    const source = createBigBookRecommendationSource({ apiKey: "secret", fetch });
    const result = await source.byIsbn(ISBN);
    expect(result?.items).toEqual([{ itemId: "456", title: "The Martian" }]);
    await expect(source.byIsbn(ISBN, { count: 101 })).rejects.toThrow("count");
  });

  it("reports quota, rate limit and other HTTP errors", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 402 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    const source = createBigBookRecommendationSource({ apiKey: "secret", fetch });
    await expect(source.byIsbn(ISBN)).rejects.toThrow("quota is exhausted");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("rate limiting");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("HTTP 500");
    await expect(source.byIsbn(ISBN)).rejects.toThrow("could not be reached");
  });
});

describe("book recommendation socket", () => {
  it("reports a bad count once, as an input error, when every provider rejects it", async () => {
    const bigBook = createBigBookRecommendationSource({ apiKey: "secret", fetch: vi.fn() });
    const recombee = createRecombeeRecommendationSource({ client: { send: vi.fn() }, scenario: "related-books" });
    const error = await createBookRecommendationSocket([bigBook, recombee])
      .byIsbn(ISBN, { count: 0 })
      .catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(ProviderError);
    expect(error).toHaveProperty("message", "Recommendation count must be 1–100.");
  });

  it("collects Big Book and Recombee results through one interface", async () => {
    const bigBook = createBigBookRecommendationSource({
      apiKey: "secret",
      fetch: vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json(search))
        .mockResolvedValueOnce(Response.json({ similar_books: [{ id: 456, title: "The Martian" }] })),
    });
    const recombee = createRecombeeRecommendationSource({
      client: { send: async () => ({ recommId: "recomm-1", recomms: [{ id: "9780441013593" }] }) },
      scenario: "related-books",
    });
    await expect(createBookRecommendationSocket([bigBook, recombee]).byIsbn(ISBN10)).resolves.toEqual([
      { source: "big-book", isbn: ISBN, itemId: "123", items: [{ itemId: "456", title: "The Martian" }] },
      {
        source: "recombee",
        isbn: ISBN,
        itemId: ISBN,
        recommId: "recomm-1",
        items: [{ itemId: "9780441013593", isbn: "9780441013593" }],
      },
    ]);
  });

  it("keeps a working provider and detects duplicate or mismatched sources", async () => {
    const failing: BookRecommendationSource = {
      id: "failing",
      byIsbn: async () => {
        throw new Error("offline");
      },
    };
    const working: BookRecommendationSource = {
      id: "working",
      byIsbn: async (isbn) => ({ source: "working", isbn, itemId: "book", items: [] }),
    };
    await expect(createBookRecommendationSocket([failing, working]).byIsbn(ISBN)).resolves.toEqual([
      { source: "working", isbn: ISBN, itemId: "book", items: [] },
    ]);
    await expect(createBookRecommendationSocket([failing]).byIsbn(ISBN)).rejects.toThrow("offline");
    expect(() => createBookRecommendationSocket([working, working])).toThrow("unique");
    const mismatched: BookRecommendationSource = {
      id: "wrong",
      byIsbn: async (isbn) => ({ source: "other", isbn, itemId: "book", items: [] }),
    };
    await expect(createBookRecommendationSocket([mismatched]).byIsbn(ISBN)).rejects.toThrow("mismatched book");
    await expect(createBookRecommendationSocket([mismatched, working]).byIsbn(ISBN)).resolves.toEqual([
      { source: "working", isbn: ISBN, itemId: "book", items: [] },
    ]);
  });
});
