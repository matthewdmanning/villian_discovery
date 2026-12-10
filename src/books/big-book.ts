/** One Big Book API connection shared by its rating and recommendation sources. */

import { z } from "zod";
import { ProviderError } from "../shared/errors.js";

// Provider value ranges are documented by the provider; only the types we read are checked here.
const book = z.object({
  id: z.number(),
  title: z.string().trim().min(1).optional(),
  identifiers: z.object({ isbn_13: z.string() }).optional(),
  rating: z.object({ average: z.number() }).optional(),
});
const search = z.object({ books: z.array(z.array(z.unknown())) });
const similar = z.object({
  similar_books: z.array(
    z.object({
      id: z.number(),
      title: z.string().trim().min(1),
      image: z.string().url().optional(),
    }),
  ),
});

export type BigBookBook = z.infer<typeof book>;
export type BigBookSimilarBook = z.infer<typeof similar>["similar_books"][number];

export interface BigBookClient {
  /** The book for a canonical ISBN-13, or null when Big Book has none. Recent answers are reused. */
  bookByIsbn(isbn: string): Promise<BigBookBook | null>;
  similarBooks(id: number, count: number): Promise<BigBookSimilarBook[]>;
}

export interface BigBookOptions {
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** How long an ISBN lookup is reused, so ratings and recommendations share one search. Default 1 hour. */
  lookupTtlMs?: number;
  now?: () => number;
}

const MAX_LOOKUPS = 500;

/** Use this function to connect to Big Book once. The key stays on the server, in the `x-api-key` header. */
export function createBigBookClient(options: BigBookOptions): BigBookClient {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw new Error("BIG_BOOK_API_KEY is required.");
  const now = options.now ?? Date.now;
  const ttl = options.lookupTtlMs ?? 3_600_000;
  const lookups = new Map<string, { value: Promise<BigBookBook | null>; at: number }>();

  const getJson = async (url: URL, invalid: string): Promise<unknown> => {
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(url, {
        headers: { Accept: "application/json", "x-api-key": apiKey },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
      });
    } catch {
      throw new ProviderError("Big Book API could not be reached.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError("Big Book API rejected the key; check BIG_BOOK_API_KEY.");
    }
    if (response.status === 402) throw new ProviderError("Big Book API daily quota is exhausted.");
    if (response.status === 429) throw new ProviderError("Big Book API is rate limiting requests; try again later.");
    if (!response.ok) throw new ProviderError(`Big Book API returned HTTP ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new ProviderError(invalid);
    }
  };

  const lookUp = async (isbn: string): Promise<BigBookBook | null> => {
    const url = new URL("https://api.bigbookapi.com/search-books");
    url.searchParams.set("isbn", isbn);
    url.searchParams.set("number", "1");
    url.searchParams.set("group-results", "false");
    const invalid = "Big Book API returned invalid book data.";
    const results = search.safeParse(await getJson(url, invalid));
    if (!results.success) throw new ProviderError(invalid);
    const first = results.data.books[0]?.[0];
    if (!first) return null;
    const parsed = book.safeParse(first);
    if (!parsed.success) throw new ProviderError(invalid);
    if (parsed.data.identifiers?.isbn_13 && parsed.data.identifiers.isbn_13 !== isbn) {
      throw new ProviderError("Big Book API returned a mismatched ISBN.");
    }
    return parsed.data;
  };

  return {
    bookByIsbn(isbn) {
      for (const [key, entry] of lookups) if (now() - entry.at >= ttl) lookups.delete(key);
      const known = lookups.get(isbn);
      if (known) return known.value;
      const value = lookUp(isbn);
      lookups.set(isbn, { value, at: now() });
      // Failures are never reused, so a retry reaches Big Book.
      value.catch(() => lookups.get(isbn)?.value === value && lookups.delete(isbn));
      if (lookups.size > MAX_LOOKUPS) lookups.delete(lookups.keys().next().value!);
      return value;
    },
    async similarBooks(id, count) {
      const url = new URL(`https://api.bigbookapi.com/${id}/similar`);
      url.searchParams.set("number", String(count));
      const invalid = "Big Book API returned invalid recommendation data.";
      const parsed = similar.safeParse(await getJson(url, invalid));
      if (!parsed.success) throw new ProviderError(invalid);
      return parsed.data.similar_books;
    },
  };
}

/** Sources accept either their own settings or a client shared with the other Big Book source. */
export type BigBookSourceOptions = BigBookOptions | { client: BigBookClient };

export function bigBookClientFrom(options: BigBookSourceOptions): BigBookClient {
  return "client" in options ? options.client : createBigBookClient(options);
}
