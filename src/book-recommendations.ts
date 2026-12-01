/** Similar-book recommendations from independent providers. */
import { z } from "zod";
import { canonicalIsbn } from "./book-metadata.js";

export interface BookRecommendation {
  /** The provider's book or catalog item ID. */
  itemId: string;
  title?: string;
  isbn?: string;
  coverUrl?: string;
}

export interface BookRecommendationResult {
  source: string;
  isbn: string;
  /** The source book's ID in this provider. */
  itemId: string;
  /** Present when the provider supports attribution of later interactions. */
  recommId?: string;
  items: BookRecommendation[];
}

export interface BookRecommendationInput {
  count?: number;
  userId?: string;
}

export interface BookRecommendationSource {
  readonly id: string;
  byIsbn(isbn: string, input?: BookRecommendationInput): Promise<BookRecommendationResult | null>;
}

export interface BookRecommendationSocket {
  byIsbn(isbn: string, input?: BookRecommendationInput): Promise<BookRecommendationResult[]>;
}

/** Collect independent results while allowing one provider to fail without hiding the other. */
export function createBookRecommendationSocket(sources: readonly BookRecommendationSource[]): BookRecommendationSocket {
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    throw new Error("Book recommendation source IDs must be unique.");
  }
  return {
    async byIsbn(value, input = {}) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const settled = await Promise.allSettled(sources.map((source) => source.byIsbn(isbn, input)));
      if (settled.length && settled.every((result) => result.status === "rejected")) {
        if (settled.length === 1 && settled[0]?.status === "rejected") throw settled[0].reason;
        throw new Error("Book recommendation sources could not be reached.");
      }
      return settled.flatMap((result, index) => {
        if (result.status !== "fulfilled" || !result.value) return [];
        const book = result.value;
        if (book.source !== sources[index]!.id || book.isbn !== isbn) {
          throw new Error("Book recommendation source returned a mismatched book.");
        }
        return [book];
      });
    },
  };
}

const bigBookSearch = z.object({
  books: z.array(
    z.array(
      z.object({
        id: z.number().int().positive(),
        identifiers: z.object({ isbn_13: z.string() }).optional(),
      }),
    ),
  ),
});
const bigBookSimilar = z.object({
  similar_books: z.array(
    z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1),
      image: z.string().url().optional(),
    }),
  ),
});

export interface BigBookRecommendationOptions {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Big Book's ISBN search resolves its ID; the Similar Books endpoint supplies related titles. */
export function createBigBookRecommendationSource(options: BigBookRecommendationOptions): BookRecommendationSource {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("BIG_BOOK_API_KEY is required.");
  const getJson = async (url: URL): Promise<unknown> => {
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
    try {
      return await response.json();
    } catch {
      throw new Error("Big Book API returned invalid recommendation data.");
    }
  };
  return {
    id: "big-book",
    async byIsbn(value, input = {}) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const count = input.count ?? 10;
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Recommendation count must be 1–100.");
      const searchUrl = new URL("https://api.bigbookapi.com/search-books");
      searchUrl.searchParams.set("isbn", isbn);
      searchUrl.searchParams.set("number", "1");
      searchUrl.searchParams.set("group-results", "false");
      const search = bigBookSearch.safeParse(await getJson(searchUrl));
      if (!search.success) throw new Error("Big Book API returned invalid recommendation data.");
      const book = search.data.books[0]?.[0];
      if (!book) return null;
      if (book.identifiers?.isbn_13 && book.identifiers.isbn_13 !== isbn) {
        throw new Error("Big Book API returned a mismatched ISBN.");
      }
      const url = new URL(`https://api.bigbookapi.com/${book.id}/similar`);
      url.searchParams.set("number", String(count));
      const similar = bigBookSimilar.safeParse(await getJson(url));
      if (!similar.success) throw new Error("Big Book API returned invalid recommendation data.");
      return {
        source: "big-book",
        isbn,
        itemId: String(book.id),
        items: similar.data.similar_books.map(({ id, title, image }) => ({
          itemId: String(id),
          title,
          ...(image?.startsWith("https://") ? { coverUrl: image } : {}),
        })),
      };
    },
  };
}
