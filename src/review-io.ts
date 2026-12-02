/** One local review draft; handing text to Fable does not publish the other answers. */
export interface ReviewDraft {
  rating?: number;
  didNotFinish: boolean;
  emoji?: string;
  spice?: string;
  characters?: string[];
  content?: string[];
  plot?: string[];
  setting?: string[];
  writingStyle?: string[];
  highlights: string[];
  audience: string[];
  text: string;
}

export type ReviewDrafts = Record<string, ReviewDraft>;

/** Read every saved draft and replace one book's draft without disturbing other books. */
export interface ReviewIO {
  read(): Promise<ReviewDrafts>;
  write(pageUrl: string, draft: ReviewDraft): Promise<void>;
}

/** Use this function to reject a review key that does not identify a Fable book page. Inputs: `pageUrl` is the book's URL; dependencies: `URL`. */
export function reviewPageUrl(pageUrl: string): string {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    throw new Error("Review page must be a Fable book URL");
  }
  if (url.protocol !== "https:" || url.hostname !== "fable.co" || !url.pathname.startsWith("/book/"))
    throw new Error("Review page must be a Fable book URL");
  return pageUrl;
}

/** Use this function when accepting stored or incoming review data. Inputs: `value` is an untrusted draft; dependencies: `ReviewDraft`. */
export function parseReviewDraft(value: unknown): ReviewDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review draft");
  const draft = value as Record<string, unknown>;
  const rating = draft.rating;
  const fields = ["characters", "content", "plot", "setting", "writingStyle"] as const;
  if (draft.spice !== undefined && typeof draft.spice !== "string") throw new Error("Invalid review draft");
  for (const field of fields) {
    const values = draft[field];
    if (values !== undefined && (!Array.isArray(values) || !values.every((item) => typeof item === "string")))
      throw new Error("Invalid review draft");
  }
  if (rating !== undefined && (typeof rating !== "number" || rating < 0 || rating > 5 || (rating * 4) % 1 !== 0))
    throw new Error("Review rating must use quarter-star steps from 0 to 5");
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

/** Use this function to validate a complete saved review collection. Inputs: `value` is the decoded collection; dependencies: `reviewPageUrl`, `parseReviewDraft`. */
export function parseReviewDrafts(value: unknown): ReviewDrafts {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review collection");
  return Object.fromEntries(
    Object.entries(value).map(([pageUrl, draft]) => [reviewPageUrl(pageUrl), parseReviewDraft(draft)]),
  );
}
