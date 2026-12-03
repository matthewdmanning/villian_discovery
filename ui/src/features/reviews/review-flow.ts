import { EMPTY_REVIEW_DRAFT, isReviewPageUrl, libbyIdOf } from "../../../../src/reviews/review-io.ts";
import type { SyncField } from "../../../../src/sync/sync.ts";
import type { SyncPlan } from "../../../../src/sync/sync-plan.ts";
import type { ReviewDraft } from "../../app/store.tsx";
import { summarizeBooks } from "../../shared/sync-books.ts";
import type { ReviewStep } from "./reviews-config.ts";

type ReviewSource = { rows: SyncField[]; plan: Pick<SyncPlan, "groups"> };

/** A book the reader can review. */
export type BookChoice = { title: string; libbyId: string; pageUrl: string | undefined; rating: number | undefined };
/** A saved draft, or the empty one shown before a book is chosen. */
export type DraftView = Omit<ReviewDraft, "libbyId"> & { libbyId?: string };
type ListField = Extract<ReviewStep, { kind: "multi" }>["field"];

export const RATING_REQUIRED_MESSAGE = "Choose a star rating to continue.";
export const TEXT_REQUIRED_MESSAGE = "Write a review before opening Fable.";
export const NO_PAGE_MESSAGE = "Saved. This book has no Fable page yet, so there is nothing to open.";

/** List the books that can be reviewed: matched books with a Libby id, then books that only have a saved draft. */
export function reviewChoices(
  syncResult: ReviewSource | undefined,
  drafts: Readonly<Record<string, ReviewDraft>>,
): BookChoice[] {
  const groups = new Map(syncResult?.plan.groups.map((group) => [group.groupId, group]));
  const books: BookChoice[] = [];
  for (const book of summarizeBooks(syncResult?.rows ?? [])) {
    const group = groups.get(book.groupId);
    const libbyId = group?.libby.map((entry) => libbyIdOf(entry.bookId)).find(Boolean);
    if (!libbyId) continue;
    const pageUrl = group?.fable.map((entry) => entry.pageUrl).find((url) => url && isReviewPageUrl(url));
    books.push({ title: book.title, libbyId, pageUrl, rating: book.rating });
  }
  // Books with a saved draft stay listed after a reload, before data is gathered.
  for (const saved of Object.values(drafts)) {
    if (!books.some((book) => book.libbyId === saved.libbyId))
      books.push({
        title: saved.title ?? saved.libbyId,
        libbyId: saved.libbyId,
        pageUrl: saved.pageUrl,
        rating: undefined,
      });
  }
  return books;
}

/** The draft for a book, or an empty draft when none is saved yet. */
export function draftFor(selected: BookChoice | undefined, drafts: Readonly<Record<string, ReviewDraft>>): DraftView {
  return selected
    ? (drafts[selected.libbyId] ?? { libbyId: selected.libbyId, ...EMPTY_REVIEW_DRAFT })
    : { ...EMPTY_REVIEW_DRAFT };
}

/** The rating shown for a book: the reader's own, else the one from their library, else 0. */
export function effectiveRating(draft: DraftView, selected: BookChoice): number {
  return draft.rating ?? selected.rating ?? 0;
}

/** Patch that adds a choice to a multi-select field, or removes it if it is already chosen. */
export function toggleChoice(draft: DraftView, field: ListField, value: string): Partial<ReviewDraft> {
  const current = draft[field] ?? [];
  return { [field]: current.includes(value) ? current.filter((item) => item !== value) : [...current, value] };
}

/** Patch that clears the answer to a skipped question. */
export function skipPatch(step: ReviewStep): Partial<ReviewDraft> {
  return { [step.field]: "kind" in step && step.kind === "multi" ? [] : undefined };
}

/** What jumping to a step from the progress list does: go there, or go back to the rating if none is chosen. */
export function jumpTo(index: number, hasRating: boolean): { step: number; message: string } {
  if (index > 0 && !hasRating) return { step: 0, message: RATING_REQUIRED_MESSAGE };
  return { step: index, message: "" };
}

/** What submitting the form does at a step: show a message, move on, or send the review. */
export function submitOutcome(input: {
  step: number;
  stepCount: number;
  hasRating: boolean;
  text: string;
}): { kind: "message"; message: string } | { kind: "next" } | { kind: "send" } {
  if (input.step === 0 && !input.hasRating) return { kind: "message", message: RATING_REQUIRED_MESSAGE };
  if (input.step < input.stepCount - 1) return { kind: "next" };
  if (!input.text.trim()) return { kind: "message", message: TEXT_REQUIRED_MESSAGE };
  return { kind: "send" };
}

/** The message shown once the review was handed to Fable. */
export const POSTED_MESSAGES = {
  pasted: "Pasted into Fable's review box. Check it, then post it on Fable.",
  copied: "Copied. Paste it into Fable's review box.",
  manual: "Could not copy. Copy your review by hand, then paste it into Fable's review box.",
} as const;
