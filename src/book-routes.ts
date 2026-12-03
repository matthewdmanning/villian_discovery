/** Book ratings and recommendations for the local server: provider setup from the environment, and routes. */

import { createBigBookClient } from "./big-book.js";
import {
  type BookRatingSource,
  createBigBookRatingSource,
  createBookRatingSocket,
  createOpenLibraryRatingSource,
} from "./book-ratings.js";
import {
  type BookRecommendationSource,
  createBigBookRecommendationSource,
  createBookRecommendationSocket,
} from "./book-recommendations.js";
import {
  createRecombeeClient,
  createRecombeeRatingSource,
  createRecombeeRecommendationSource,
  RECOMBEE_LARGE_RATING_COUNT,
} from "./recombee.js";

export interface BookSources {
  ratings: BookRatingSource[];
  recommendations: BookRecommendationSource[];
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Use this function to choose providers from server settings. Open Library always rates; Big Book joins
 * when its key is set. Recombee joins only with RECOMBEE_ENABLED=true, because its rating lookup reads every
 * rating of a book. Its load and any incomplete settings are reported through `warn`; the server still starts.
 */
export function bookSourcesFromEnv(env: Env, warn: (message: string) => void): BookSources {
  const value = (name: string) => env[name]?.trim() || undefined;
  const sources: BookSources = { ratings: [createOpenLibraryRatingSource()], recommendations: [] };
  const bigBookApiKey = value("BIG_BOOK_API_KEY");
  if (bigBookApiKey) {
    // One client, so a book's ratings and recommendations share a single ISBN search.
    const client = createBigBookClient({ apiKey: bigBookApiKey });
    sources.ratings.push(createBigBookRatingSource({ client }));
    sources.recommendations.push(createBigBookRecommendationSource({ client }));
  }
  const databaseId = value("RECOMBEE_DATABASE_ID");
  const privateToken = value("RECOMBEE_PRIVATE_TOKEN");
  if (!/^(1|true)$/i.test(value("RECOMBEE_ENABLED") ?? "")) {
    if (databaseId || privateToken) warn("Recombee is off: set RECOMBEE_ENABLED=true to use its settings.");
    return sources;
  }
  if (!databaseId || !privateToken) {
    warn("Recombee is off: set both RECOMBEE_DATABASE_ID and RECOMBEE_PRIVATE_TOKEN.");
    return sources;
  }
  const region = value("RECOMBEE_REGION");
  const prefix = value("RECOMBEE_ITEM_ID_PREFIX") ?? "";
  warn(
    `Recombee is on: each rating lookup downloads every rating for that book, which can overload the server ` +
      `and your Recombee plan for popular books. A book with over ${RECOMBEE_LARGE_RATING_COUNT} ratings is logged.`,
  );
  const options = {
    client: createRecombeeClient({ databaseId, privateToken, ...(region ? { region } : {}) }),
    itemIdForIsbn: (isbn: string) => `${prefix}${isbn}`,
    warn,
  };
  sources.ratings.push(createRecombeeRatingSource(options));
  const scenario = value("RECOMBEE_SCENARIO");
  if (scenario) sources.recommendations.push(createRecombeeRecommendationSource({ ...options, scenario }));
  else warn("Recombee recommendations are off: set RECOMBEE_SCENARIO.");
  return sources;
}

/** Use this function to build `POST /api/ratings` and `POST /api/recommendations` over the chosen providers. */
export function createBookRoutes(sources: BookSources) {
  const ratings = createBookRatingSocket(sources.ratings);
  const recommendations = sources.recommendations.length
    ? createBookRecommendationSocket(sources.recommendations)
    : undefined;
  return {
    "POST /api/ratings": async (input: unknown) => {
      const isbn = (input as { isbn?: unknown } | null)?.isbn;
      if (typeof isbn !== "string") throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      return ratings.byIsbn(isbn);
    },
    "POST /api/recommendations": async (input: unknown) => {
      const payload = input as { isbn?: unknown; count?: unknown; userId?: unknown } | null;
      if (typeof payload?.isbn !== "string") throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      if (payload.count !== undefined && typeof payload.count !== "number") {
        throw new Error("Recommendation count must be 1–100.");
      }
      if (payload.userId !== undefined && typeof payload.userId !== "string") {
        throw new Error("Recombee user ID is invalid.");
      }
      if (!recommendations) {
        throw new Error("Set BIG_BOOK_API_KEY or configure a Recombee database, private token, and scenario.");
      }
      return recommendations.byIsbn(payload.isbn, {
        ...(payload.count !== undefined ? { count: payload.count } : {}),
        ...(payload.userId !== undefined ? { userId: payload.userId } : {}),
      });
    },
  };
}
