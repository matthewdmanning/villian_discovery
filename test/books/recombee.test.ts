import { errors, requests } from "recombee-api-client";
import { describe, expect, it, vi } from "vitest";
import { createBookRatingSocket } from "../../src/books/book-ratings.js";
import {
  createRecombeeClient,
  createRecombeeRatingSource,
  createRecombeeRecommendationSource,
} from "../../src/books/recombee.js";
import { ProviderError } from "../../src/shared/errors.js";

const ISBN = "9780593135204";
const ISBN10 = "0593135202";

describe("Recombee catalog ratings", () => {
  it("joins the rating socket with a normalized average and count, without exposing users", async () => {
    const sent: requests.Request[] = [];
    const source = createRecombeeRatingSource({
      client: {
        send: async (request) => {
          sent.push(request);
          return [
            { itemId: `isbn:${ISBN}`, userId: "private-user-a", rating: -1 },
            { itemId: `isbn:${ISBN}`, userId: "private-user-b", rating: 0 },
            { itemId: `isbn:${ISBN}`, userId: "private-user-c", rating: 1 },
          ];
        },
      },
      itemIdForIsbn: (isbn) => `isbn:${isbn}`,
    });
    await expect(createBookRatingSocket([source]).byIsbn(ISBN10)).resolves.toEqual([
      { source: "recombee", isbn: ISBN, rating: { average: 0.5, count: 3 } },
    ]);
    expect(sent[0]).toBeInstanceOf(requests.ListItemRatings);
    expect((sent[0] as requests.ListItemRatings).itemId).toBe(`isbn:${ISBN}`);
  });

  it("warns when one book returns more ratings than the limit, and still answers", async () => {
    const warn = vi.fn();
    const ratings = (count: number) => Array.from({ length: count }, () => ({ itemId: ISBN, rating: 1 }));
    const source = (count: number) =>
      createRecombeeRatingSource({ client: { send: async () => ratings(count) }, largeRatingCount: 2, warn });
    await expect(source(2).byIsbn(ISBN)).resolves.toMatchObject({ rating: { count: 2 } });
    expect(warn).not.toHaveBeenCalled();
    await expect(source(3).byIsbn(ISBN)).resolves.toMatchObject({ rating: { average: 1, count: 3 } });
    expect(warn).toHaveBeenCalledWith(
      `Recombee returned 3 ratings for ${ISBN}; every rating lookup for it downloads them all.`,
    );
  });

  it("returns no result for an empty or missing catalog item", async () => {
    const empty = createRecombeeRatingSource({ client: { send: async () => [] } });
    await expect(empty.byIsbn(ISBN)).resolves.toBeNull();
    const missing = createRecombeeRatingSource({
      client: {
        send: async (request) => {
          throw new errors.ResponseError(request as unknown as Request, 404, "missing");
        },
      },
    });
    await expect(missing.byIsbn(ISBN)).resolves.toBeNull();
  });

  it("rejects invalid ratings, mismatched items, and unsafe item IDs", async () => {
    const invalid = createRecombeeRatingSource({
      client: { send: async () => [{ itemId: ISBN, rating: 5 }] },
    });
    await expect(invalid.byIsbn(ISBN)).rejects.toThrow("invalid rating data");
    const mismatch = createRecombeeRatingSource({
      client: { send: async () => [{ itemId: "other", rating: 0.5 }] },
    });
    await expect(mismatch.byIsbn(ISBN)).rejects.toThrow("another item");
    const unsafe = createRecombeeRatingSource({
      client: { send: async () => [] },
      itemIdForIsbn: () => "../other",
    });
    await expect(unsafe.byIsbn(ISBN)).rejects.toThrow("item ID is invalid");
  });
});

describe("Recombee requests", () => {
  const failingWith = (error: (request: requests.Request) => unknown) =>
    createRecombeeRatingSource({
      client: {
        send: async (request) => {
          throw error(request);
        },
      },
    });

  it("maps auth, rate limit and other failures to clear messages", async () => {
    const status = (code: number) => (request: requests.Request) =>
      new errors.ResponseError(request as unknown as Request, code, "error");
    await expect(failingWith(status(401)).byIsbn(ISBN)).rejects.toThrow("check the database token");
    await expect(failingWith(status(429)).byIsbn(ISBN)).rejects.toThrow("rate limiting");
    await expect(failingWith(status(500)).byIsbn(ISBN)).rejects.toThrow("could not be reached");
    await expect(failingWith(() => new Error("socket hang up")).byIsbn(ISBN)).rejects.toThrow("could not be reached");
    await expect(failingWith(status(500)).byIsbn(ISBN)).rejects.toBeInstanceOf(ProviderError);
  });

  it("uses the ISBN-13 as the default item ID and applies the timeout", async () => {
    const sent: requests.Request[] = [];
    const source = createRecombeeRatingSource({
      client: {
        send: async (request) => {
          sent.push(request);
          return [];
        },
      },
      timeoutMs: 1_234,
    });
    await source.byIsbn(ISBN10);
    expect((sent[0] as requests.ListItemRatings).itemId).toBe(ISBN);
    expect(sent[0]!.timeout).toBe(1_234);
  });

  it("creates a client from trimmed settings without contacting Recombee", () => {
    expect(createRecombeeClient({ databaseId: " db ", privateToken: " token ", region: "us-west" })).toHaveProperty(
      "send",
    );
    expect(() => createRecombeeClient({ databaseId: " ", privateToken: "token" })).toThrow("database ID");
  });
});

describe("Recombee related-book recommendations", () => {
  it("returns related catalog books with the recommendation ID", async () => {
    const sent: requests.Request[] = [];
    const source = createRecombeeRecommendationSource({
      client: {
        send: async (request) => {
          sent.push(request);
          return {
            recommId: "recomm-1",
            recomms: [
              { id: "book-2", values: { title: "Dune", isbn: "9780441013593", privateField: "hidden" } },
              { id: "book-3" },
            ],
          };
        },
      },
      scenario: "related-books",
      itemIdForIsbn: (isbn) => `isbn:${isbn}`,
    });
    await expect(source.byIsbn(ISBN10, { count: 2 })).resolves.toEqual({
      source: "recombee",
      isbn: ISBN,
      itemId: `isbn:${ISBN}`,
      recommId: "recomm-1",
      items: [{ itemId: "book-2", title: "Dune", isbn: "9780441013593" }, { itemId: "book-3" }],
    });
    expect(sent[0]).toBeInstanceOf(requests.RecommendItemsToItem);
    expect((sent[0] as requests.RecommendItemsToItem).bodyParameters()).toMatchObject({
      targetUserId: null,
      count: 2,
      scenario: "related-books",
      returnProperties: true,
      includedProperties: ["title", "isbn"],
    });
  });

  it("uses a real user ID when supplied and validates request settings", async () => {
    const sent: requests.Request[] = [];
    const source = createRecombeeRecommendationSource({
      client: {
        send: async (request) => {
          sent.push(request);
          return { recommId: "id", recomms: [] };
        },
      },
      scenario: "related-books",
    });
    await source.byIsbn(ISBN, { userId: "reader-1" });
    expect((sent[0] as requests.RecommendItemsToItem).bodyParameters().targetUserId).toBe("reader-1");
    await expect(source.byIsbn(ISBN, { count: 0 })).rejects.toThrow("count");
    await expect(source.byIsbn(ISBN, { userId: "bad/id" })).rejects.toThrow("user ID");
    expect(() => createRecombeeRecommendationSource({ client: { send: async () => ({}) }, scenario: "" })).toThrow(
      "RECOMBEE_SCENARIO",
    );
    expect(() => createRecombeeClient({ databaseId: "db", privateToken: "" })).toThrow("private token");
  });

  it("returns no result for a missing item and rejects malformed recommendations", async () => {
    const missing = createRecombeeRecommendationSource({
      client: {
        send: async (request) => {
          throw new errors.ResponseError(request as unknown as Request, 404, "missing");
        },
      },
      scenario: "related-books",
    });
    await expect(missing.byIsbn(ISBN)).resolves.toBeNull();
    const invalid = createRecombeeRecommendationSource({
      client: { send: async () => ({ recommId: "id", recomms: [{ id: "unsafe/item" }] }) },
      scenario: "related-books",
    });
    await expect(invalid.byIsbn(ISBN)).rejects.toThrow("invalid recommendations");
    const denied = createRecombeeRecommendationSource({
      client: {
        send: async (request) => {
          throw new errors.ResponseError(request as unknown as Request, 403, "scenario does not exist");
        },
      },
      scenario: "related-books",
    });
    await expect(denied.byIsbn(ISBN)).rejects.toThrow("check the database token and scenario");
  });
});
