/** Ratings, and any published written reviews, from independent, interchangeable book services. */
import { z } from "zod";
import { canonicalIsbn } from "./book-metadata.js";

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
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    throw new Error("Book rating source IDs must be unique.");
  }
  return {
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const settled = await Promise.allSettled(sources.map((source) => source.byIsbn(isbn)));
      if (settled.length && settled.every((result) => result.status === "rejected")) {
        if (settled.length === 1 && settled[0]?.status === "rejected") throw settled[0].reason;
        throw new Error("Book rating sources could not be reached.");
      }
      return settled.flatMap((result, index) => {
        if (result.status !== "fulfilled" || !result.value) return [];
        const book = result.value;
        if (book.source !== sources[index]!.id || book.isbn !== isbn) {
          throw new Error("Book rating source returned a mismatched book.");
        }
        return [book];
      });
    },
  };
}

const bigBook = z.object({
  id: z.number().int().positive(),
  title: z.string().trim().min(1),
  identifiers: z.object({ isbn_13: z.string() }).optional(),
  rating: z.object({ average: z.number().min(0).max(1) }).optional(),
});
const bigBookSearch = z.object({ books: z.array(z.array(z.unknown())) });

export interface BigBookRatingOptions {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Big Book documents average ratings, but no written-review endpoint or review count. */
export function createBigBookRatingSource(options: BigBookRatingOptions): BookRatingSource {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("BIG_BOOK_API_KEY is required.");
  return {
    id: "big-book",
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const url = new URL("https://api.bigbookapi.com/search-books");
      url.searchParams.set("isbn", isbn);
      url.searchParams.set("number", "1");
      url.searchParams.set("group-results", "false");
      let response: Response;
      try {
        response = await (options.fetch ?? fetch)(url, {
          headers: { Accept: "application/json", "x-api-key": apiKey },
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
        });
      } catch {
        throw new Error("Big Book API could not be reached.");
      }
      if (response.status === 402) throw new Error("Big Book API daily quota is exhausted.");
      if (response.status === 429) throw new Error("Big Book API is rate limiting requests; try again later.");
      if (!response.ok) throw new Error(`Big Book API returned HTTP ${response.status}.`);
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new Error("Big Book API returned invalid book data.");
      }
      const search = bigBookSearch.safeParse(data);
      if (!search.success) throw new Error("Big Book API returned invalid book data.");
      const first = search.data.books[0]?.[0];
      if (!first) return null;
      const parsed = bigBook.safeParse(first);
      if (!parsed.success) throw new Error("Big Book API returned invalid book data.");
      const book = parsed.data;
      if (book.identifiers?.isbn_13 && book.identifiers.isbn_13 !== isbn) {
        throw new Error("Big Book API returned a mismatched ISBN.");
      }
      if (!book.rating) return null;
      return { source: "big-book", isbn, title: book.title, rating: { average: book.rating.average } };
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
  userAgent?: string;
}

/** Resolve an ISBN to an Open Library work, then read its public 1–5 rating summary. */
export function createOpenLibraryRatingSource(options: OpenLibraryRatingOptions = {}): BookRatingSource {
  let nextRequestAt = 0;
  const getJson = async (url: URL): Promise<unknown | null> => {
    const now = Date.now();
    const delay = Math.max(0, nextRequestAt - now);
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
      throw new Error("Open Library could not be reached.");
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new Error("Open Library is rate limiting requests; try again later.");
    if (!response.ok) throw new Error(`Open Library returned HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new Error("Open Library returned invalid rating data.");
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
      if (!edition.success) throw new Error("Open Library returned invalid edition data.");
      if (edition.data.isbn_13 && !edition.data.isbn_13.includes(isbn)) {
        throw new Error("Open Library returned a mismatched ISBN.");
      }
      const work = edition.data.works?.[0]?.key;
      if (!work) return null;
      const ratingData = await getJson(new URL(`https://openlibrary.org${work}/ratings.json`));
      if (ratingData === null) return null;
      const parsed = openLibraryRatings.safeParse(ratingData);
      if (!parsed.success) throw new Error("Open Library returned invalid rating data.");
      const { average, count } = parsed.data.summary;
      if (!count) return null;
      if (average === null) throw new Error("Open Library returned invalid rating data.");
      return { source: "open-library", isbn, title: edition.data.title, rating: { average: average / 5, count } };
    },
  };
}
