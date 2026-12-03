/** Read ratings and related books from a user's own Recombee catalog. */

import { ApiClient, errors, requests } from "recombee-api-client";
import { z } from "zod";
import { ProviderError } from "../shared/errors.js";
import { canonicalIsbn } from "./book-metadata.js";
import type { BookRatingSource } from "./book-ratings.js";
import type { BookRecommendationSource } from "./book-recommendations.js";

const itemIdPattern = /^[A-Za-z0-9_:@.-]+$/;
const ratingsSchema = z.array(z.object({ itemId: z.string(), rating: z.number().min(-1).max(1) }));
const recommendationsSchema = z.object({
  recommId: z.string().min(1),
  recomms: z.array(
    z.object({ id: z.string().regex(itemIdPattern), values: z.record(z.string(), z.unknown()).optional() }),
  ),
});

export interface RecombeeClient {
  send(request: requests.Request): Promise<unknown>;
}

export interface RecombeeOptions {
  client: RecombeeClient;
  /** Must return the existing catalog item ID for this ISBN; defaults to the ISBN-13 itself. */
  itemIdForIsbn?: (isbn: string) => string;
  timeoutMs?: number;
  /** Told when one book returns more than `largeRatingCount` ratings, since every lookup downloads them all. */
  warn?: (message: string) => void;
  /** Default RECOMBEE_LARGE_RATING_COUNT. */
  largeRatingCount?: number;
}

/** Recombee lists every rating of a book in one response; past this many, each lookup is logged as heavy. */
export const RECOMBEE_LARGE_RATING_COUNT = 1_000;

export interface RecombeeClientConfig {
  databaseId: string;
  privateToken: string;
  region?: string;
}

/** Keep the private token on the server. The SDK signs requests to the configured database. */
export function createRecombeeClient(config: RecombeeClientConfig): RecombeeClient {
  if (!config.databaseId.trim() || !config.privateToken.trim()) {
    throw new Error("Recombee database ID and private token are required.");
  }
  return new ApiClient(
    config.databaseId.trim(),
    config.privateToken.trim(),
    config.region ? { region: config.region } : {},
  );
}

function itemForIsbn(value: string, options: RecombeeOptions): { isbn: string; itemId: string } {
  const isbn = canonicalIsbn(value);
  if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
  const itemId = options.itemIdForIsbn?.(isbn) ?? isbn;
  if (!itemIdPattern.test(itemId)) throw new Error("Recombee item ID is invalid.");
  return { isbn, itemId };
}

function requestError(error: unknown): never {
  if (error instanceof errors.ResponseError && (error.statusCode === 401 || error.statusCode === 403)) {
    throw new ProviderError("Recombee denied the request; check the database token and scenario.");
  }
  if (error instanceof errors.ResponseError && error.statusCode === 429) {
    throw new ProviderError("Recombee is rate limiting requests; try again later.");
  }
  throw new ProviderError("Recombee could not be reached.");
}

/** Average recorded item ratings; Recombee's -1–1 scores become the socket's 0–1 scale. */
export function createRecombeeRatingSource(options: RecombeeOptions): BookRatingSource {
  return {
    id: "recombee",
    async byIsbn(value) {
      const { isbn, itemId } = itemForIsbn(value, options);
      const request = new requests.ListItemRatings(itemId);
      request.timeout = options.timeoutMs ?? 8_000;
      let data: unknown;
      try {
        data = await options.client.send(request);
      } catch (error) {
        if (error instanceof errors.ResponseError && error.statusCode === 404) return null;
        requestError(error);
      }
      const ratings = ratingsSchema.safeParse(data);
      if (!ratings.success) throw new ProviderError("Recombee returned invalid rating data.");
      if (ratings.data.some((entry) => entry.itemId !== itemId)) {
        throw new ProviderError("Recombee returned ratings for another item.");
      }
      if (!ratings.data.length) return null;
      if (ratings.data.length > (options.largeRatingCount ?? RECOMBEE_LARGE_RATING_COUNT)) {
        options.warn?.(
          `Recombee returned ${ratings.data.length} ratings for ${itemId}; every rating lookup for it downloads them all.`,
        );
      }
      const average = ratings.data.reduce((sum, entry) => sum + entry.rating, 0) / ratings.data.length;
      return { source: "recombee", isbn, rating: { average: (average + 1) / 2, count: ratings.data.length } };
    },
  };
}

export interface RecombeeRecommendationOptions extends RecombeeOptions {
  /** Create this related-books scenario in the Recombee Admin UI first. */
  scenario: string;
}

/** Recommend catalog books related to one ISBN, optionally personalized for a real user ID. */
export function createRecombeeRecommendationSource(options: RecombeeRecommendationOptions): BookRecommendationSource {
  const scenario = options.scenario.trim();
  if (!scenario) throw new Error("RECOMBEE_SCENARIO is required for recommendations.");
  return {
    id: "recombee",
    async byIsbn(value, input = {}) {
      const { isbn, itemId } = itemForIsbn(value, options);
      const count = input.count ?? 10;
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Recommendation count must be 1–100.");
      if (input.userId !== undefined && !itemIdPattern.test(input.userId)) {
        throw new Error("Recombee user ID is invalid.");
      }
      // The API accepts null for non-personalized results; the SDK declaration omits that case.
      const userId = input.userId ?? (null as unknown as string);
      const request = new requests.RecommendItemsToItem(itemId, userId, count, {
        scenario,
        returnProperties: true,
        includedProperties: ["title", "isbn"],
      });
      request.timeout = options.timeoutMs ?? 8_000;
      let data: unknown;
      try {
        data = await options.client.send(request);
      } catch (error) {
        if (error instanceof errors.ResponseError && error.statusCode === 404) return null;
        requestError(error);
      }
      const parsed = recommendationsSchema.safeParse(data);
      if (!parsed.success) throw new ProviderError("Recombee returned invalid recommendations.");
      const items = parsed.data.recomms.map(({ id, values }) => {
        const title = typeof values?.title === "string" ? values.title.trim() : "";
        const itemIsbn =
          (typeof values?.isbn === "string" ? canonicalIsbn(values.isbn) : undefined) ?? canonicalIsbn(id);
        return { itemId: id, ...(title ? { title } : {}), ...(itemIsbn ? { isbn: itemIsbn } : {}) };
      });
      return { source: "recombee", isbn, itemId, recommId: parsed.data.recommId, items };
    },
  };
}
