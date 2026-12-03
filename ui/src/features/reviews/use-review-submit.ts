import { useCallback, useState } from "react";
import { errorMessage } from "../../../../src/shared/util.ts";
import type { PostReview } from "../../shared/SyncReview.tsx";
import { type BookChoice, type DraftView, NO_PAGE_MESSAGE, POSTED_MESSAGES } from "./review-flow.ts";

/** Save the review, then hand its text to Fable. Reports progress through `setMessage`. */
export function useReviewSubmit({
  flushReviews,
  postReview,
  setMessage,
}: {
  flushReviews: () => Promise<void>;
  postReview: PostReview;
  setMessage: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const send = useCallback(
    async (selected: BookChoice, draft: DraftView) => {
      setBusy(true);
      setMessage("");
      try {
        await flushReviews();
      } catch (error) {
        setMessage(`Could not save review: ${errorMessage(error)}`);
        setBusy(false);
        return;
      }
      const pageUrl = selected.pageUrl ?? draft.pageUrl;
      if (!pageUrl) {
        setMessage(NO_PAGE_MESSAGE);
        setBusy(false);
        return;
      }
      try {
        const result = await postReview(pageUrl, draft.text.trim());
        setMessage(POSTED_MESSAGES[result]);
      } catch (error) {
        setMessage(`Could not open Fable: ${errorMessage(error)}`);
      } finally {
        setBusy(false);
      }
    },
    [flushReviews, postReview, setMessage],
  );
  return { busy, send };
}
