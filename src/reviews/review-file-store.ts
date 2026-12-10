import { createJsonObjectFile } from "../shared/json-file.js";
import { parseReviewDraft, parseReviewDrafts, type ReviewDraft, type ReviewIO } from "./review-io.js";

export interface ReviewMergeResult {
  imported: string[];
  skipped: string[];
}

export interface ReviewFileStore extends ReviewIO {
  /** Use this method to import legacy drafts without replacing any server entry. */
  mergeLegacy(value: unknown): Promise<ReviewMergeResult>;
}

/** Use this function when the local Node host needs durable review drafts. Inputs: `path` is the private JSON file; dependencies: `ReviewIO`, filesystem promises, and review validators. */
export function createReviewFileStore(path: string): ReviewFileStore {
  const file = createJsonObjectFile(path, "Invalid review collection");

  return {
    /** Use this method when restoring drafts from the private file. Inputs: none; dependencies: `file`, `parseReviewDrafts`. */
    async read() {
      return parseReviewDrafts(await file.read());
    },
    /** Use this method when saving one book without replacing other drafts. Inputs: `draft` is one book's review, keyed by its Libby title ID; dependencies: review validators and `file`. */
    async write(draft) {
      const valid = parseReviewDraft(draft);
      await file.write({ ...(await file.read()), [valid.libbyId]: valid });
    },
    /** Use this method to import validated legacy drafts without overwriting existing raw entries. Inputs: `value` is a legacy review collection; dependencies: `file` and `parseReviewDraft`. */
    async mergeLegacy(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review collection");
      const incoming: Record<string, ReviewDraft> = {};
      for (const [libbyId, draft] of Object.entries(value)) {
        const parsed = parseReviewDraft(draft);
        if (parsed.libbyId !== libbyId) throw new Error("Review key does not match Libby title ID");
        incoming[libbyId] = parsed;
      }
      const current = await file.read();
      const imported: string[] = [];
      const skipped: string[] = [];
      const next = { ...current };
      for (const [libbyId, draft] of Object.entries(incoming)) {
        if (Object.hasOwn(current, libbyId)) skipped.push(libbyId);
        else {
          next[libbyId] = draft;
          imported.push(libbyId);
        }
      }
      if (imported.length) await file.write(next);
      return { imported, skipped };
    },
  };
}
