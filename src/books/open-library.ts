/** Open Library's public JSON API (https://openlibrary.org/developers/api), shared by the book features. */

import { z } from "zod";
import { ProviderError } from "../shared/errors.js";
import { canonicalIsbn } from "./book-metadata.js";

export interface OpenLibraryOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Open Library asks unidentified clients to stay at or below one request per second. */
  minIntervalMs?: number;
  /** A request that would wait longer than this for its turn fails at once instead. Default 10 seconds. */
  maxWaitMs?: number;
  userAgent?: string;
}

const edition = z.object({
  title: z.string().trim().min(1),
  isbn_13: z.array(z.string()).optional(),
  works: z.array(z.object({ key: z.string().regex(/^\/works\/OL\d+W$/) })).optional(),
});
export type OpenLibraryEdition = z.infer<typeof edition>;

export interface OpenLibraryClient {
  /** GET a JSON document, waiting its turn; null when Open Library has no such document. */
  getJson(url: URL): Promise<unknown | null>;
  /** The edition with this ISBN, or null when Open Library has none. */
  edition(isbn: string): Promise<OpenLibraryEdition | null>;
  /** The Open Library work ID, such as OL5704311W, of the edition with this ISBN. */
  workForIsbn(isbn: string): Promise<string | undefined>;
}

export function createOpenLibraryClient(options: OpenLibraryOptions = {}): OpenLibraryClient {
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
      throw new ProviderError("Open Library returned invalid data.");
    }
  };
  const getEdition = async (value: string) => {
    const isbn = canonicalIsbn(value);
    if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
    const data = await getJson(new URL(`https://openlibrary.org/isbn/${isbn}.json`));
    if (data === null) return null;
    const parsed = edition.safeParse(data);
    if (!parsed.success) throw new ProviderError("Open Library returned invalid edition data.");
    if (parsed.data.isbn_13 && !parsed.data.isbn_13.includes(isbn)) {
      throw new ProviderError("Open Library returned a mismatched ISBN.");
    }
    return parsed.data;
  };
  return {
    getJson,
    edition: getEdition,
    async workForIsbn(isbn) {
      return (await getEdition(isbn))?.works?.[0]?.key.slice("/works/".length);
    },
  };
}
