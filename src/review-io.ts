/** One local review draft; handing text to Fable does not publish the other answers. */
export interface ReviewDraft {
  /** Book title saved with the draft so it can be listed before data is gathered. */
  title?: string | undefined;
  rating?: number | undefined;
  didNotFinish: boolean;
  emoji?: string | undefined;
  spice?: string | undefined;
  characters?: string[] | undefined;
  content?: string[] | undefined;
  plot?: string[] | undefined;
  setting?: string[] | undefined;
  writingStyle?: string[] | undefined;
  highlights: string[];
  audience: string[];
  text: string;
}

/** Draft fields that hold a list of chosen labels, in one place so callers do not repeat them. */
export const REVIEW_LIST_FIELDS = ["characters", "content", "plot", "setting", "writingStyle"] as const;

export type ReviewDrafts = Record<string, ReviewDraft>;

/** Read every saved draft and replace one book's draft without disturbing other books. */
export interface ReviewIO {
  read(): Promise<ReviewDrafts>;
  write(pageUrl: string, draft: ReviewDraft): Promise<void>;
}

/** Use this function to check whether a URL identifies a Fable book page that can hold a review. Inputs: `pageUrl` is the book's URL; dependencies: `URL`. */
export function isReviewPageUrl(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl);
    return url.protocol === "https:" && url.hostname === "fable.co" && url.pathname.startsWith("/book/");
  } catch {
    return false;
  }
}

/** Use this function to reject a review key that does not identify a Fable book page. Inputs: `pageUrl` is the book's URL; dependencies: `isReviewPageUrl`. */
export function reviewPageUrl(pageUrl: string): string {
  if (!isReviewPageUrl(pageUrl)) throw new Error("Review page must be a Fable book URL");
  return pageUrl;
}

/** Use this function when accepting stored or incoming review data. Inputs: `value` is an untrusted draft; dependencies: `ReviewDraft`. */
export function parseReviewDraft(value: unknown): ReviewDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review draft");
  const draft = value as Record<string, unknown>;
  const rating = draft.rating;
  const fields = REVIEW_LIST_FIELDS;
  if (draft.title !== undefined && typeof draft.title !== "string") throw new Error("Invalid review draft");
  if (draft.spice !== undefined && typeof draft.spice !== "string") throw new Error("Invalid review draft");
  for (const field of fields) {
    const values = draft[field];
    if (values !== undefined && (!Array.isArray(values) || !values.every((item) => typeof item === "string")))
      throw new Error("Invalid review draft");
  }
  if (rating !== undefined && (typeof rating !== "number" || rating <= 0 || rating > 5 || (rating * 4) % 1 !== 0))
    throw new Error("Review rating must use quarter-star steps above 0 up to 5");
  if (
    typeof draft.didNotFinish !== "boolean" ||
    (draft.emoji !== undefined && typeof draft.emoji !== "string") ||
    !Array.isArray(draft.highlights) ||
    !draft.highlights.every((item) => typeof item === "string") ||
    !Array.isArray(draft.audience) ||
    !draft.audience.every((item) => typeof item === "string") ||
    typeof draft.text !== "string"
  )
    throw new Error("Invalid review draft");
  return {
    ...(draft.title === undefined ? {} : { title: draft.title as string }),
    ...(rating === undefined ? {} : { rating: rating as number }),
    didNotFinish: draft.didNotFinish,
    ...(draft.emoji === undefined ? {} : { emoji: draft.emoji as string }),
    ...(draft.spice === undefined ? {} : { spice: draft.spice as string }),
    ...Object.fromEntries(
      fields.filter((field) => draft[field] !== undefined).map((field) => [field, [...(draft[field] as string[])]]),
    ),
    highlights: [...draft.highlights],
    audience: [...draft.audience],
    text: draft.text,
  };
}

/** Use this function to read a saved review collection; an invalid entry is left out so it cannot hide the others. Inputs: `value` is the decoded collection; dependencies: `isReviewPageUrl`, `parseReviewDraft`. */
export function parseReviewDrafts(value: unknown): ReviewDrafts {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review collection");
  const drafts: ReviewDrafts = {};
  for (const [pageUrl, draft] of Object.entries(value)) {
    if (!isReviewPageUrl(pageUrl)) continue;
    try {
      drafts[pageUrl] = parseReviewDraft(draft);
    } catch {
      // Keep the rest readable; the stored entry stays untouched on disk.
    }
  }
  return drafts;
}
