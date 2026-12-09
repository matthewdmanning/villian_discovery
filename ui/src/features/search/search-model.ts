import type { BookRecord } from "../../../../src/books/book-metadata.ts";
import type { Match } from "../../shared/api.ts";

/** Use this function to say what an ISBN search found: nothing, a book with no author to match tagged books against, or the book's description. `isbnBook` is undefined while the lookup is pending. */
export function isbnLookupMessage(
  isbn: string | undefined,
  isbnBook: Pick<BookRecord, "title" | "subtitle" | "authors" | "source"> | null | undefined,
  suggestionCount = 0,
  workBook?: Pick<BookRecord, "title" | "subtitle" | "authors" | "source"> | null,
): string | undefined {
  if (!isbn) return undefined;
  if (!isbnBook && workBook)
    return `No exact ISBN match. Open Library lists ISBN ${isbn} under the work ${workBook.title}${workBook.subtitle ? `: ${workBook.subtitle}` : ""}${workBook.authors.length ? ` by ${workBook.authors.join(", ")}` : ""}; it may be another edition.`;
  if (isbnBook === null)
    return suggestionCount
      ? `No exact ISBN match for ${isbn}. The possible results below may be other editions.`
      : "No book metadata found for this ISBN.";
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
