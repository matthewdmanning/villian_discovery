/** Similar-book recommendations from independent providers. */
import { type BigBookSourceOptions, bigBookClientFrom } from "./big-book.js";
import { canonicalIsbn } from "./book-metadata.js";
import { createSourceSocket } from "./source-socket.js";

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
  const byIsbn = createSourceSocket<BookRecommendationInput, BookRecommendationResult>("Book recommendation", sources);
  return { byIsbn: (isbn, input = {}) => byIsbn(isbn, input) };
}

export type BigBookRecommendationOptions = BigBookSourceOptions;

/** Big Book's ISBN search resolves its ID; the Similar Books endpoint supplies related titles. */
export function createBigBookRecommendationSource(options: BigBookRecommendationOptions): BookRecommendationSource {
  const client = bigBookClientFrom(options);
  return {
    id: "big-book",
    async byIsbn(value, input = {}) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const count = input.count ?? 10;
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Recommendation count must be 1–100.");
      const book = await client.bookByIsbn(isbn);
      if (!book) return null;
      const similar = await client.similarBooks(book.id, count);
      return {
        source: "big-book",
        isbn,
        itemId: String(book.id),
        items: similar.map(({ id, title, image }) => ({
          itemId: String(id),
          title,
          ...(image?.startsWith("https://") ? { coverUrl: image } : {}),
        })),
      };
    },
  };
}
