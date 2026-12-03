import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_REVIEW_DRAFT, type ReviewDraft, type ReviewDrafts } from "../../../../src/reviews/review-io.ts";
import { errorMessage } from "../../../../src/shared/util.ts";
import type { LibraryApi } from "../../shared/api.ts";

/** How long to wait after the last review edit before saving. */
export const REVIEW_SAVE_DELAY_MS = 500;

/** Keep unposted review drafts, load the saved ones, and save edits after a pause or on demand. */
export function useReviewDrafts(api: LibraryApi) {
  const [reviewDrafts, setReviewDrafts] = useState<ReviewDrafts>({});
  const reviewDraftsRef = useRef<ReviewDrafts>({});
  const reviewWrites = useRef<Promise<void>>(Promise.resolve());
  const reviewFailure = useRef<string | undefined>(undefined);
  const [reviewReady, setReviewReady] = useState(false);
  const [reviewError, setReviewError] = useState<string>();
  const pendingReviews = useRef(new Set<string>());
  const reviewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Queue a write for every draft changed since the last save. */
  const saveReviews = useCallback(() => {
    clearTimeout(reviewTimer.current);
    reviewTimer.current = undefined;
    for (const libbyId of pendingReviews.current) {
      const draft = reviewDraftsRef.current[libbyId];
      if (!draft) continue;
      reviewWrites.current = reviewWrites.current
        .then(() => api.reviews.write(draft))
        .then(
          () => {
            reviewFailure.current = undefined;
            setReviewError(undefined);
          },
          (error: unknown) => {
            reviewFailure.current = errorMessage(error);
            setReviewError(`Could not save review: ${reviewFailure.current}`);
          },
        );
    }
    pendingReviews.current.clear();
  }, [api]);
  const setReviewDraft = useCallback(
    (libbyId: string, patch: Partial<ReviewDraft>) => {
      const next: ReviewDraft = {
        ...EMPTY_REVIEW_DRAFT,
        ...reviewDraftsRef.current[libbyId],
        ...patch,
        libbyId,
      };
      reviewDraftsRef.current = { ...reviewDraftsRef.current, [libbyId]: next };
      setReviewDrafts(reviewDraftsRef.current);
      // Wait for a pause in typing so one burst of edits is one save.
      pendingReviews.current.add(libbyId);
      clearTimeout(reviewTimer.current);
      reviewTimer.current = setTimeout(saveReviews, REVIEW_SAVE_DELAY_MS);
    },
    [saveReviews],
  );
  const flushReviews = useCallback(async () => {
    saveReviews();
    await reviewWrites.current;
    if (reviewFailure.current) throw new Error(reviewFailure.current);
  }, [saveReviews]);
  // Save pending edits when the store goes away.
  useEffect(() => saveReviews, [saveReviews]);

  useEffect(() => {
    let active = true;
    void api.reviews.read().then(
      (saved) => {
        if (!active) return;
        reviewDraftsRef.current = { ...saved, ...reviewDraftsRef.current };
        setReviewDrafts(reviewDraftsRef.current);
        setReviewReady(true);
      },
      (error: unknown) => {
        if (!active) return;
        setReviewError(`Could not load reviews: ${errorMessage(error)}`);
        setReviewReady(true);
      },
    );
    return () => {
      active = false;
    };
  }, [api]);
  return { reviewDrafts, setReviewDraft, reviewReady, reviewError, flushReviews };
}
