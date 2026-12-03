import type { BookRecord } from "../../../../src/books/book-metadata.ts";
import type { Match } from "../../shared/api.ts";

/** Use this function to say what an ISBN search found: nothing, a book with no author to match tagged books against, or the book's description. `isbnBook` is undefined while the lookup is pending. */
export function isbnLookupMessage(
  isbn: string | undefined,
  isbnBook: Pick<BookRecord, "title" | "subtitle" | "authors" | "source"> | null | undefined,
): string | undefined {
  if (!isbn) return undefined;
  if (isbnBook === null) return "No book metadata found for this ISBN.";
  if (!isbnBook) return undefined;
  if (!isbnBook.authors.length) return "The ISBN lookup returned no author to match against tagged books.";
  return `ISBN ${isbn} is ${isbnBook.title}${isbnBook.subtitle ? `: ${isbnBook.subtitle}` : ""} by ${isbnBook.authors.join(", ")} (${isbnBook.source === "google-books" ? "Google Books" : "Open Library"}).`;
}

/** Use this function to list the library and format choices the filters offer, one per distinct library or media type among the results. */
export function catalogFilterOptions(matches: Match[]): {
  libraries: [key: string, name: string][];
  formats: string[];
} {
  return {
    libraries: [
      ...new Map(
        matches.map((m) => [m.card.advantageKey.toLowerCase(), m.card.library?.name ?? m.card.advantageKey] as const),
      ).entries(),
    ],
    formats: [
      ...new Set(matches.map((m) => m.media.type?.id?.toLowerCase()).filter((type): type is string => Boolean(type))),
    ],
  };
}
