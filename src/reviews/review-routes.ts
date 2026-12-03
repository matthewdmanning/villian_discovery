import { parseReviewDraft, type ReviewIO } from "./review-io.js";

/** Use this function to build the review endpoints for the local server. Inputs: `store` holds the drafts; dependencies: `parseReviewDraft`. */
export function createReviewRoutes(store: ReviewIO) {
  return {
    "GET /api/reviews": () => store.read(),
    "PUT /api/reviews": async (input: unknown) => {
      const { draft } = (input ?? {}) as { draft?: unknown };
      await store.write(parseReviewDraft(draft));
      return { saved: true };
    },
  };
}
