import { errors, requests } from "recombee-api-client";
import { describe, expect, it } from "vitest";
import { createBookReviewSocket } from "../src/book-reviews.js";
import {
  createRecombeeClient,
  createRecombeeRecommendationSource,
  createRecombeeReviewSource,
} from "../src/recombee.js";

const ISBN = "9780593135204";
const ISBN10 = "0593135202";

describe("Recombee catalog ratings", () => {
  it("joins the review socket with a normalized average and count, without exposing users", async () => {
    const sent: requests.Request[] = [];
    const source = createRecombeeReviewSource({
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
    await expect(createBookReviewSocket([source]).byIsbn(ISBN10)).resolves.toEqual([
      { source: "recombee", isbn: ISBN, rating: { average: 0.5, count: 3 } },
    ]);
    expect(sent[0]).toBeInstanceOf(requests.ListItemRatings);
    expect((sent[0] as requests.ListItemRatings).itemId).toBe(`isbn:${ISBN}`);
  });

  it("returns no result for an empty or missing catalog item", async () => {
    const empty = createRecombeeReviewSource({ client: { send: async () => [] } });
    await expect(empty.byIsbn(ISBN)).resolves.toBeNull();
    const missing = createRecombeeReviewSource({
      client: {
        send: async (request) => {
          throw new errors.ResponseError(request as unknown as Request, 404, "missing");
        },
      },
    });
    await expect(missing.byIsbn(ISBN)).resolves.toBeNull();
  });

  it("rejects invalid ratings, mismatched items, and unsafe item IDs", async () => {
    const invalid = createRecombeeReviewSource({
      client: { send: async () => [{ itemId: ISBN, rating: 5 }] },
    });
    await expect(invalid.byIsbn(ISBN)).rejects.toThrow("invalid rating data");
    const mismatch = createRecombeeReviewSource({
      client: { send: async () => [{ itemId: "other", rating: 0.5 }] },
    });
    await expect(mismatch.byIsbn(ISBN)).rejects.toThrow("invalid rating data");
    const unsafe = createRecombeeReviewSource({
      client: { send: async () => [] },
      itemIdForIsbn: () => "../other",
    });
    await expect(unsafe.byIsbn(ISBN)).rejects.toThrow("item ID is invalid");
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
