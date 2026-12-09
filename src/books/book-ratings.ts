/** Ratings, and any published written reviews, from independent, interchangeable book services. */

import { z } from "zod";
import { ProviderError } from "../shared/errors.js";
import { type BigBookSourceOptions, bigBookClientFrom } from "./big-book.js";
import { canonicalIsbn } from "./book-metadata.js";
import { createOpenLibraryClient, type OpenLibraryClient, type OpenLibraryOptions } from "./open-library.js";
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

const openLibraryRatings = z.object({
  summary: z.object({ average: z.number().min(1).max(5).nullable(), count: z.number().int().nonnegative() }),
});

export type OpenLibraryRatingOptions = OpenLibraryOptions;

/** Resolve an ISBN to an Open Library work, then read its public 1–5 rating summary. */
export function createOpenLibraryRatingSource(
  options: OpenLibraryRatingOptions | { client: OpenLibraryClient } = {},
): BookRatingSource {
  const client = "client" in options ? options.client : createOpenLibraryClient(options);
  return {
    id: "open-library",
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const edition = await client.edition(isbn);
      if (edition === null) return null;
      const work = edition.works?.[0]?.key;
      if (!work) return null;
      const ratingData = await client.getJson(new URL(`https://openlibrary.org${work}/ratings.json`));
      if (ratingData === null) return null;
      const parsed = openLibraryRatings.safeParse(ratingData);
      if (!parsed.success) throw new ProviderError("Open Library returned invalid rating data.");
      const { average, count } = parsed.data.summary;
      if (!count) return null;
      if (average === null) throw new ProviderError("Open Library returned invalid rating data.");
      return { source: "open-library", isbn, title: edition.title, rating: { average: average / 5, count } };
    },
  };
}
