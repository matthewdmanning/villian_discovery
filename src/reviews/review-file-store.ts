import { readJsonObjectFile, writePrivateJsonFile } from "../shared/json-file.js";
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
  let writes: Promise<void> = Promise.resolve();
  /** Use this function to load the stored entries as written, so a save keeps entries that no longer validate. */
  const readDisk = () => readJsonObjectFile(path, "Invalid review collection");
  /** Use this function to atomically persist the complete raw collection while retaining entries that do not validate. */
  const persist = (next: Record<string, unknown>) => writePrivateJsonFile(path, next);

  return {
    /** Use this method when restoring drafts from the private file. Inputs: none; dependencies: `writes`, `readDisk`, `parseReviewDrafts`. */
    async read() {
      await writes.catch(() => undefined);
      return parseReviewDrafts(await readDisk());
    },
    /** Use this method when saving one book without replacing other drafts. Inputs: `draft` is one book's review, keyed by its Libby title ID; dependencies: review validators and filesystem promises. */
    async write(draft) {
      const valid = parseReviewDraft(draft);
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const next = { ...(await readDisk()), [valid.libbyId]: valid };
          await persist(next);
        });
      writes = save;
      return save;
    },
    /** Use this method to import validated legacy drafts without overwriting existing raw entries. Inputs: `value` is a legacy review collection; dependencies: `readDisk`, `parseReviewDraft`, `persist`, and the queued write lock. */
    async mergeLegacy(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review collection");
      const incoming: Record<string, ReviewDraft> = {};
      for (const [libbyId, draft] of Object.entries(value)) {
        const parsed = parseReviewDraft(draft);
        if (parsed.libbyId !== libbyId) throw new Error("Review key does not match Libby title ID");
        incoming[libbyId] = parsed;
      }
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const current = await readDisk();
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
          if (imported.length) await persist(next);
          return { imported, skipped };
        });
      writes = save.then(() => undefined);
      return save;
    },
  };
}
