import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseReviewDraft, parseReviewDrafts, type ReviewIO, reviewPageUrl } from "./review-io.js";

/** Use this function when the local Node host needs durable review drafts. Inputs: `path` is the private JSON file; dependencies: `ReviewIO`, filesystem promises, and review validators. */
export function createReviewFileStore(path: string): ReviewIO {
  let writes: Promise<void> = Promise.resolve();

  /** Use this function to load the stored entries as written, so a save keeps entries that no longer validate. Inputs: none; dependencies: `readFile`, `path`. */
  async function readDisk(): Promise<Record<string, unknown>> {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid review collection");
    return value as Record<string, unknown>;
  }

  return {
    /** Use this method when restoring drafts from the private file. Inputs: none; dependencies: `writes`, `readDisk`, `parseReviewDrafts`. */
    async read() {
      await writes.catch(() => undefined);
      return parseReviewDrafts(await readDisk());
    },
    /** Use this method when saving one book without replacing other drafts. Inputs: `pageUrl` is the Fable book key; `draft` is its review; dependencies: review validators and filesystem promises. */
    async write(pageUrl, draft) {
      reviewPageUrl(pageUrl);
      const valid = parseReviewDraft(draft);
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const next = { ...(await readDisk()), [pageUrl]: valid };
          await mkdir(dirname(path), { recursive: true, mode: 0o700 });
          const temp = `${path}.${randomUUID()}.tmp`;
          try {
            await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
            await chmod(temp, 0o600);
            await rename(temp, path);
          } catch (error) {
            await unlink(temp).catch(() => undefined);
            throw error;
          }
        });
      writes = save;
      return save;
    },
  };
}
