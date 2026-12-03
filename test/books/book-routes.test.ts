import { describe, expect, it, vi } from "vitest";
import type { BookRatingSource } from "../../src/books/book-ratings.js";
import type { BookRecommendationSource } from "../../src/books/book-recommendations.js";
import { bookSourcesFromEnv, createBookRoutes } from "../../src/books/book-routes.js";

const ISBN = "9780593135204";
const recombee = { RECOMBEE_DATABASE_ID: "db", RECOMBEE_PRIVATE_TOKEN: "token" };

function idsFromEnv(env: Record<string, string | undefined>) {
  const warn = vi.fn();
  const sources = bookSourcesFromEnv(env, warn);
  return {
    ratings: sources.ratings.map((source) => source.id),
    recommendations: sources.recommendations.map((source) => source.id),
    warnings: warn.mock.calls.map(([message]) => message),
  };
}

describe("book providers from the environment", () => {
  const load = expect.stringContaining("Recombee is on: each rating lookup downloads every rating");

  it("rates with Open Library alone when nothing else is configured", () => {
    expect(idsFromEnv({})).toEqual({ ratings: ["open-library"], recommendations: [], warnings: [] });
    expect(idsFromEnv({ BIG_BOOK_API_KEY: "  " })).toEqual({
      ratings: ["open-library"],
      recommendations: [],
      warnings: [],
    });
  });

  it("leaves Recombee off, with a warning, until RECOMBEE_ENABLED is true", () => {
    for (const RECOMBEE_ENABLED of [undefined, "false", "yes"]) {
      expect(idsFromEnv({ ...recombee, RECOMBEE_SCENARIO: "related-books", RECOMBEE_ENABLED })).toEqual({
        ratings: ["open-library"],
        recommendations: [],
        warnings: ["Recombee is off: set RECOMBEE_ENABLED=true to use its settings."],
      });
    }
  });

  it("adds Big Book and an enabled Recombee to both features and warns of Recombee's load", () => {
    const env = { BIG_BOOK_API_KEY: "key", ...recombee, RECOMBEE_SCENARIO: "related-books" };
    for (const RECOMBEE_ENABLED of ["true", "TRUE", "1"]) {
      expect(idsFromEnv({ ...env, RECOMBEE_ENABLED })).toEqual({
        ratings: ["open-library", "big-book", "recombee"],
        recommendations: ["big-book", "recombee"],
        warnings: [load],
      });
    }
  });

  it("warns and starts without Recombee when enabled settings are incomplete", () => {
    expect(idsFromEnv({ RECOMBEE_ENABLED: "true", RECOMBEE_DATABASE_ID: "db" })).toEqual({
      ratings: ["open-library"],
      recommendations: [],
      warnings: ["Recombee is off: set both RECOMBEE_DATABASE_ID and RECOMBEE_PRIVATE_TOKEN."],
    });
    expect(idsFromEnv({ RECOMBEE_ENABLED: "true", ...recombee })).toEqual({
      ratings: ["open-library", "recombee"],
      recommendations: [],
      warnings: [load, "Recombee recommendations are off: set RECOMBEE_SCENARIO."],
    });
  });
});

describe("book routes", () => {
  const rating: BookRatingSource = { id: "stub", byIsbn: async (isbn) => ({ source: "stub", isbn }) };

  it("answers POST /api/ratings and checks the ISBN field", async () => {
    const routes = createBookRoutes({ ratings: [rating], recommendations: [] });
    await expect(routes["POST /api/ratings"]({ isbn: "0593135202" })).resolves.toEqual([
      { source: "stub", isbn: ISBN },
    ]);
    await expect(routes["POST /api/ratings"](null)).rejects.toThrow("valid ISBN");
    await expect(routes["POST /api/ratings"]({ isbn: 9780593135204 })).rejects.toThrow("valid ISBN");
  });

  it("passes count and user ID to recommendation providers and checks their types", async () => {
    const byIsbn = vi.fn<BookRecommendationSource["byIsbn"]>(async (isbn) => ({
      source: "stub",
      isbn,
      itemId: "book",
      items: [],
    }));
    const routes = createBookRoutes({ ratings: [rating], recommendations: [{ id: "stub", byIsbn }] });
    await routes["POST /api/recommendations"]({ isbn: ISBN, count: 3, userId: "reader-1" });
    await routes["POST /api/recommendations"]({ isbn: ISBN });
    expect(byIsbn.mock.calls).toEqual([
      [ISBN, { count: 3, userId: "reader-1" }],
      [ISBN, {}],
    ]);
    await expect(routes["POST /api/recommendations"]({ isbn: ISBN, count: "3" })).rejects.toThrow("count");
    await expect(routes["POST /api/recommendations"]({ isbn: ISBN, userId: 7 })).rejects.toThrow("user ID");
    await expect(routes["POST /api/recommendations"]({})).rejects.toThrow("valid ISBN");
  });

  it("explains how to enable recommendations when no provider is configured", async () => {
    const routes = createBookRoutes({ ratings: [rating], recommendations: [] });
    await expect(routes["POST /api/recommendations"]({ isbn: ISBN })).rejects.toThrow("Set BIG_BOOK_API_KEY");
  });
});
