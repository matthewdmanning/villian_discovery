/** Ratings, and any published written reviews, from independent, interchangeable book services. */

import { z } from "zod";
import { ProviderError } from "../shared/errors.js";
import { type BigBookSourceOptions, bigBookClientFrom } from "./big-book.js";
import { canonicalIsbn } from "./book-metadata.js";
import { createSourceSocket } from "./source-socket.js";

export interface PublishedReview {
  text: string;
  author?: string;
  rating?: number;
  url?: string;
}

export interface BookRatingResult {
  source: string;
  isbn: string;
  title?: string;
  /** The provider's average on a 0–1 scale. */
  rating?: { average: number; count?: number };
  /** Omitted when the provider does not offer written reviews. */
  reviews?: PublishedReview[];
}

export interface BookRatingSource {
  readonly id: string;
  byIsbn(isbn: string): Promise<BookRatingResult | null>;
}

export interface BookRatingSocket {
  /** Return source-attributed results; an unknown book has no result from that source. */
  byIsbn(isbn: string): Promise<BookRatingResult[]>;
}

/** Connect multiple providers. A failed provider does not hide successful providers. */
export function createBookRatingSocket(sources: readonly BookRatingSource[]): BookRatingSocket {
  const byIsbn = createSourceSocket<undefined, BookRatingResult>("Book rating", sources);
  return { byIsbn: (isbn) => byIsbn(isbn, undefined) };
}

export type BigBookRatingOptions = BigBookSourceOptions;

/** Big Book documents average ratings, but no written-review endpoint or review count. */
export function createBigBookRatingSource(options: BigBookRatingOptions): BookRatingSource {
  const client = bigBookClientFrom(options);
  return {
    id: "big-book",
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const book = await client.bookByIsbn(isbn);
      if (!book?.rating) return null;
      return {
        source: "big-book",
        isbn,
        ...(book.title ? { title: book.title } : {}),
        rating: { average: book.rating.average },
      };
    },
  };
}

const openLibraryEdition = z.object({
  title: z.string().trim().min(1),
  isbn_13: z.array(z.string()).optional(),
  works: z.array(z.object({ key: z.string().regex(/^\/works\/OL\d+W$/) })).optional(),
});
const openLibraryRatings = z.object({
  summary: z.object({ average: z.number().min(1).max(5).nullable(), count: z.number().int().nonnegative() }),
});

export interface OpenLibraryRatingOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Open Library asks unidentified clients to stay at or below one request per second. */
  minIntervalMs?: number;
  /** A request that would wait longer than this for its turn fails at once instead. Default 10 seconds. */
  maxWaitMs?: number;
  userAgent?: string;
}

/** Resolve an ISBN to an Open Library work, then read its public 1–5 rating summary. */
export function createOpenLibraryRatingSource(options: OpenLibraryRatingOptions = {}): BookRatingSource {
  let nextRequestAt = 0;
  const getJson = async (url: URL): Promise<unknown | null> => {
    const now = Date.now();
    const delay = Math.max(0, nextRequestAt - now);
    if (delay > (options.maxWaitMs ?? 10_000)) throw new ProviderError("Open Library is busy; try again shortly.");
    nextRequestAt = now + delay + (options.minIntervalMs ?? 1_100);
    if (delay) await new Promise<void>((resolve) => setTimeout(resolve, delay));
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(url, {
        headers: { Accept: "application/json", "User-Agent": options.userAgent ?? "libby-shelf" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
      });
    } catch {
      throw new ProviderError("Open Library could not be reached.");
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new ProviderError("Open Library is rate limiting requests; try again later.");
    if (!response.ok) throw new ProviderError(`Open Library returned HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new ProviderError("Open Library returned invalid rating data.");
    }
  };
  return {
    id: "open-library",
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const editionData = await getJson(new URL(`https://openlibrary.org/isbn/${isbn}.json`));
      if (editionData === null) return null;
      const edition = openLibraryEdition.safeParse(editionData);
      if (!edition.success) throw new ProviderError("Open Library returned invalid edition data.");
      if (edition.data.isbn_13 && !edition.data.isbn_13.includes(isbn)) {
        throw new ProviderError("Open Library returned a mismatched ISBN.");
      }
      const work = edition.data.works?.[0]?.key;
      if (!work) return null;
      const ratingData = await getJson(new URL(`https://openlibrary.org${work}/ratings.json`));
      if (ratingData === null) return null;
      const parsed = openLibraryRatings.safeParse(ratingData);
      if (!parsed.success) throw new ProviderError("Open Library returned invalid rating data.");
      const { average, count } = parsed.data.summary;
      if (!count) return null;
      if (average === null) throw new ProviderError("Open Library returned invalid rating data.");
      return { source: "open-library", isbn, title: edition.data.title, rating: { average: average / 5, count } };
    },
  };
}
