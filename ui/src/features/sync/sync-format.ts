import { editionIsbn } from "../../../../src/sync/sync-editions.ts";
import type { SyncOperation } from "../../../../src/sync/sync-plan.ts";
import { DAY_MS, EDITION_FORMAT_LABELS, formatIcon } from "../../shared/format.ts";
import { hasValue } from "../../shared/sync-books.ts";

export const SYNC_FIELD_LABELS: Record<string, string> = {
  readingProgress: "Progress",
  checkedOut: "Checked out",
  finished: "Finished!",
  readingStatus: "Status",
};

/** Use this function to display normalized sync values without confusing empty, cleared, zero, or false values. */
export function displaySyncValue(value: unknown, field: string): string {
  if (value === undefined) return "Empty";
  if (value === null) return "Cleared";
  if (field === "readingProgress") return `${value}%`;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value === "currently-reading") return "Currently reading";
  if (value === "finished") return "Finished";
  return Array.isArray(value) ? value.join(", ") || "Empty" : String(value);
}

/** Use this function to tell whether a change overwrites a different value the destination app already holds. */
export function isAppConflict({ before }: SyncOperation): boolean {
  return hasValue(before?.value);
}

/** Use this function to say how long a loan ending at `expiresAt` has left, counting whole days from `now`. */
export function loanTimeLeft(expiresAt: string | undefined, now = Date.now()): string | undefined {
  const end = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  if (!Number.isFinite(end)) return undefined;
  const days = Math.ceil((end - now) / DAY_MS);
  return days <= 0 ? "Due today" : days === 1 ? "1 day left" : `${days} days left`;
}

type IsbnSource = { isbn?: string | undefined; bookId?: string | undefined; workId?: string | undefined };

/** Use this function to extract an ISBN from a book snapshot or its provider identifier. */
export function extractIsbn(book: IsbnSource): string | undefined {
  if (book.isbn) return book.isbn;
  if (book.bookId?.toLowerCase().startsWith("isbn:")) return book.bookId.slice(5);
  if (book.workId?.toLowerCase().startsWith("isbn:")) return book.workId.slice(5);
  return undefined;
}

/** Use this function to identify an exact ISBN match among candidate editions, comparing ISBN-10 and ISBN-13 forms alike. */
export function hasExactIsbnMatch(book: IsbnSource, candidates: IsbnSource[]): boolean {
  const bookIsbn = editionIsbn(extractIsbn(book));
  return Boolean(bookIsbn && candidates.some((candidate) => editionIsbn(extractIsbn(candidate)) === bookIsbn));
}

/** Use this function to label a match-picker edition with its title, format, and any author and ISBN. */
export function formatEdition(
  edition: {
    title: string;
    subtitle?: string | undefined;
    author?: string | undefined;
    isbn?: string | undefined;
    format?: keyof typeof EDITION_FORMAT_LABELS | undefined;
  },
  icons = false,
): string {
  return [
    edition.title,
    edition.subtitle,
    edition.author && `by ${edition.author}`,
    edition.format ? (icons ? formatIcon(edition.format) : EDITION_FORMAT_LABELS[edition.format]) : "Format unknown",
    edition.isbn && `ISBN ${edition.isbn}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
