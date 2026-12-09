import { libbyIdOf } from "../../../../src/reviews/review-io.ts";
import type { BookSnapshot } from "../../../../src/sync/sync.ts";
import type { SyncOperation, SyncPlan, SyncPreviewOptions } from "../../../../src/sync/sync-plan.ts";
import { EDITION_FORMAT_LABELS, formatIcon } from "../../shared/format.ts";
import { type BookSummary, LINE_FIELDS, type StatusKey, summarizeBooks, toStatusKey } from "../../shared/sync-books.ts";
import { hasExactIsbnMatch, loanTimeLeft } from "./sync-format.ts";

type SyncGroup = SyncPlan["groups"][number];
type OutcomeStatus = "success" | "failed" | "unknown" | "skipped";

/** Use this function to decide which books the Shelf lists: checked-out books, books with changes or match questions still pending, and retained returned books. */
export function buildShelf(
  plan: SyncPlan | undefined,
  rows: Parameters<typeof summarizeBooks>[0],
  operations: SyncOperation[],
  outcomeOf: (operationId: string) => OutcomeStatus | undefined,
) {
  const pendingGroups = new Set(operations.filter((op) => outcomeOf(op.id) !== "success").map((op) => op.groupId));
  const bookGroups = new Map(plan?.groups.map((group) => [group.groupId, group]));
  const matchReviewIds = new Set(
    plan?.schemas.fable.length ? plan.conflicts.flatMap((conflict) => conflict.libbyBookIds) : [],
  );
  const books = summarizeBooks(rows);
  for (const book of books) {
    if (
      bookGroups.get(book.groupId)?.libby.some((entry) => matchReviewIds.has(entry.bookId)) ||
      book.rows.some((row) => row.conflict && row.libby && row.fable)
    )
      pendingGroups.add(book.groupId);
  }
  const shelfBooks = books.filter((book) => book.checkedOut || pendingGroups.has(book.groupId));
  const returnedBooks = new Map(plan?.pendingReturned?.map((book) => [`returned:${book.bookId}`, book]));
  for (const [groupId, book] of returnedBooks) {
    shelfBooks.push({
      groupId,
      title: book.title,
      checkedOut: false,
      progress: book.progress,
      status: book.progress === 100 ? "finished" : book.progress ? "progress" : "unopened",
      rows: [],
    });
  }
  return { books, shelfBooks, pendingGroups, bookGroups, returnedBooks };
}

/** Use this function to list the Libby books that need a Fable match decision: open conflicts, chosen matches, and books with catalog results. */
export function matchPickerBookIds(plan: SyncPlan): string[] {
  const catalogMatches = plan.catalogMatches ?? {};
  return [
    ...new Set([
      ...plan.conflicts.flatMap((conflict) => conflict.libbyBookIds),
      ...Object.keys(plan.options.matches ?? {}),
      ...Object.keys(plan.options.catalogSelections ?? {}),
      ...Object.keys(catalogMatches).filter((bookId) => {
        const results = catalogMatches[bookId];
        return results === null || (results?.length ?? 0) > 0;
      }),
    ]),
  ];
}

/** Use this function to label a Libby book in the match picker with its author, format and ISBN. */
export function matchHeading(book: Pick<BookSnapshot, "title" | "author" | "format" | "isbn">, icons = false): string {
  return `Match ${book.title} by ${book.author ?? "Unknown author"}${
    book.format ? ` · ${icons ? formatIcon(book.format) : EDITION_FORMAT_LABELS[book.format]}` : ""
  }${book.isbn ? ` · ISBN ${book.isbn}` : ""}`;
}

export type MatchPicker =
  | { kind: "exact"; book: BookSnapshot }
  | {
      kind: "choose";
      book: BookSnapshot;
      /** The select value: `library:<id>`, `catalog:<id>`, or empty when unmatched. */
      selected: string;
      hasChoice: boolean;
      /** The preview already adds a suggested Fable catalog edition, so an empty choice means "use it". */
      automaticAdd: boolean;
      catalogLookupFailed: boolean;
      noCatalogResult: string;
      libraryCandidates: BookSnapshot[];
      catalogCandidates: NonNullable<SyncPlan["catalogMatches"][string]>;
    };

/** Use this function to work out how one unsynced Libby checkout is matched: an exact ISBN needs no choice, otherwise the user picks among Fable library and catalog editions. */
export function matchPickerFor(plan: SyncPlan, bookId: string): MatchPicker | undefined {
  const book = plan.snapshots.libby.find((candidate) => candidate.bookId === bookId);
  if (!book) return undefined;
  const catalogSelections = plan.options.catalogSelections ?? {};
  const selectedLibrary = plan.options.matches?.[bookId];
  const selectedCatalog = catalogSelections[bookId];
  const automaticAdd =
    !selectedCatalog && plan.operations.some((operation) => operation.bookId === bookId && operation.create?.catalogId);
  const libraryIds = new Set(
    plan.conflicts.filter((conflict) => conflict.libbyBookIds.includes(bookId)).flatMap((c) => c.fableBookIds),
  );
  const libraryCandidates = plan.snapshots.fable.filter(
    (candidate) => libraryIds.has(candidate.bookId) || candidate.bookId === selectedLibrary,
  );
  const catalogResult = plan.catalogMatches?.[bookId];
  const catalogCandidates = (catalogResult ?? []).filter(
    (candidate) => !plan.snapshots.fable.some((saved) => saved.providerId === candidate.id),
  );
  if (hasExactIsbnMatch(book, [...libraryCandidates, ...(catalogResult ?? [])])) return { kind: "exact", book };
  return {
    kind: "choose",
    book,
    selected: selectedLibrary ? `library:${selectedLibrary}` : selectedCatalog ? `catalog:${selectedCatalog}` : "",
    hasChoice: libraryCandidates.length > 0 || catalogCandidates.length > 0 || !!(selectedLibrary || selectedCatalog),
    automaticAdd,
    catalogLookupFailed: catalogResult === null,
    noCatalogResult:
      catalogResult === null ? "Fable catalog lookup failed. Preview again to retry." : "No matching Fable editions",
    libraryCandidates,
    catalogCandidates,
  };
}

/** Use this function to turn a match-picker choice (`library:<id>`, `catalog:<id>` or empty) into new preview options that replace any earlier choice for the book. */
export function applyMatchChoice(options: SyncPreviewOptions, bookId: string, choice: string): SyncPreviewOptions {
  const { [bookId]: _previousMatch, ...otherMatches } = options.matches ?? {};
  const { [bookId]: _previousCatalog, ...otherCatalogSelections } = options.catalogSelections ?? {};
  return {
    ...options,
    matches: otherMatches,
    catalogSelections: otherCatalogSelections,
    ...(choice.startsWith("library:")
      ? { matches: { ...otherMatches, [bookId]: choice.slice("library:".length) } }
      : choice.startsWith("catalog:")
        ? { catalogSelections: { ...otherCatalogSelections, [bookId]: choice.slice("catalog:".length) } }
        : {}),
  };
}

/** Use this function to compute the status change a book's operations make, as before and after display statuses. */
function statusChange(
  book: BookSummary,
  operations: SyncOperation[],
): { before: StatusKey; after: StatusKey } | undefined {
  const statusOp = operations.find(
    (operation) => operation.field === "readingStatus" || operation.field === "finished",
  );
  let before: StatusKey | undefined;
  let after: StatusKey | undefined;
  if (statusOp) {
    if (statusOp.field === "readingStatus") {
      before = toStatusKey(statusOp.before?.value) ?? book.status;
      after = toStatusKey(statusOp.after);
    } else if (statusOp.field === "finished") {
      if (statusOp.after === true) {
        after = "finished";
        before = toStatusKey(statusOp.before?.value) ?? (book.status === "finished" ? "progress" : book.status);
      } else if (statusOp.after === false) {
        after = "progress";
        before = "finished";
      }
    }
  }
  return before !== undefined && after !== undefined && before !== after ? { before, after } : undefined;
}

/** Use this function to derive everything one Shelf line shows for a book: its changes, progress, rating and status cells, byline and links. */
export function shelfLineModel(
  book: BookSummary,
  bookOperations: SyncOperation[],
  group: SyncGroup | undefined,
  outcomeOf: (operationId: string) => OutcomeStatus | undefined,
) {
  const lineOperations = bookOperations.filter(
    (operation) => LINE_FIELDS.has(operation.field) && !operation.removal && !operation.blocked,
  );
  // Progress shows on the line, so its change never repeats in the pulldown.
  const progress = bookOperations.find((operation) => operation.field === "readingProgress" && !operation.removal);
  const detailOperations = bookOperations.filter(
    (operation) => !lineOperations.includes(operation) && operation !== progress,
  );
  const selectable = lineOperations.filter((operation) => !operation.blocked && outcomeOf(operation.id) !== "success");
  const progressOutcome = progress && outcomeOf(progress.id);
  const progressSynced = progressOutcome === "success";
  const before = progress?.before?.value;
  const loans = book.checkedOut ? (group?.libby ?? []) : [];
  const expiresAt = loans
    .flatMap((entry) => (entry.expiresAt ? [entry.expiresAt] : []))
    .sort()
    .at(-1);
  const narrators = [...new Set(loans.flatMap((entry) => entry.narrators ?? []))];
  const author = [...(group?.libby ?? []), ...(group?.fable ?? [])].find((entry) => entry.author)?.author;
  const byline = [author, narrators.length ? `Narrated by ${narrators.join(", ")}` : undefined, loanTimeLeft(expiresAt)]
    .filter(Boolean)
    .join(" · ");
  const ratingOp = bookOperations.find((operation) => operation.field === "rating");
  const beforeRating = typeof ratingOp?.before?.value === "number" ? ratingOp.before.value : undefined;
  const afterRating = typeof ratingOp?.after === "number" ? ratingOp.after : undefined;
  return {
    lineOperations,
    detailOperations,
    selectable,
    /** Every change shown on the line has been applied. */
    applied: lineOperations.length > 0 && lineOperations.every((operation) => outcomeOf(operation.id) === "success"),
    /** The progress change's blocked reason, or the failed outcome of applying it; the pulldown never lists progress. */
    progressBlocked: progress?.blocked,
    progressFailure: progressOutcome && progressOutcome !== "success" ? progressOutcome : undefined,
    /** After a successful sync the line shows the new progress and no change. */
    progressCell:
      (book.progress === undefined || progressSynced) && typeof progress?.after === "number"
        ? progress.after
        : undefined,
    progressChange:
      typeof progress?.after === "number" && !progressSynced
        ? progress.after - (typeof before === "number" ? before : 0)
        : undefined,
    loan: loans.find((entry) => entry.loanUrl)?.loanUrl,
    fablePage: group?.fable.find((entry) => entry.pageUrl)?.pageUrl,
    byline: byline || undefined,
    conflictingFields: book.rows.filter(
      (row) => row.conflict && row.libby && row.fable && row.field !== "readingProgress",
    ),
    rating:
      afterRating !== undefined && afterRating !== beforeRating
        ? { before: beforeRating, after: afterRating }
        : undefined,
    status: statusChange(book, bookOperations),
    libbyId: group?.libby.map((entry) => libbyIdOf(entry.bookId)).find(Boolean),
  };
}
