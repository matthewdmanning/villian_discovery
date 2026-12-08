import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { mergeTimeline, readSavedTimeline, type SavedTimeline, type TimelineEntry } from "./libby-timeline.js";
// Libby's timeline has no API; its entries must be read by interacting with the browser.
// The Libby browser session is assumed to remain open.
export interface TimelineBrowserSource {
  /** Reads activity since `since` (ms since epoch), or the whole timeline when it is absent. */
  capture(since?: number): Promise<readonly TimelineEntry[]>;
}

/** A cache boundary for timeline data; a future cloud store can implement the same two methods. */
export interface TimelineCache {
  read(): Promise<SavedTimeline | undefined>;
  /** Pass `capturedAt` only for the entries of a complete browser capture (see `SavedTimeline.capturedAt`). */
  merge(entries: readonly TimelineEntry[], now?: number, capturedAt?: number): Promise<SavedTimeline>;
}

/** A timeline cache that knows how to refresh itself from the signed-in browser. */
export interface TimelineStore extends TimelineCache {
  refresh(): Promise<SavedTimeline>;
}

/** A saved timeline is refreshed in the background after this interval. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;

interface StoredTimeline extends SavedTimeline {
  accountScope: string;
}

/** Use this function to derive an account scope from `identityToken` without storing the token; uses SHA-256. */
export function timelineAccountScope(identityToken: string): string {
  if (!identityToken) throw new Error("Timeline cache needs a Libby identity");
  return createHash("sha256").update(identityToken).digest("hex");
}

/** Use this function to create a durable cache at `path` scoped by `accountScope`; uses filesystem operations and timeline validation. */
export function createTimelineFileCache(path: string, accountScope: string): TimelineCache {
  if (!accountScope) throw new Error("Timeline cache needs an account scope");
  let writes: Promise<SavedTimeline> = Promise.resolve({ version: 1, updatedAt: 0, entries: [] });

  async function readDisk(): Promise<SavedTimeline | undefined> {
    let text: string;
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("Invalid Libby timeline cache");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid Libby timeline cache");
    const stored = parsed as Partial<StoredTimeline>;
    if (stored.accountScope !== accountScope) throw new Error("Timeline cache belongs to another account");
    if (stored.version !== 1 || !Array.isArray(stored.entries) || typeof stored.updatedAt !== "number")
      throw new Error("Invalid Libby timeline cache");
    const saved = readSavedTimeline(stored);
    if (saved) return saved;
    // An empty timeline is a valid capture; it should not trigger a browser tab on every Shelf read.
    if (stored.entries.length === 0 && Number.isFinite(stored.updatedAt)) {
      return mergeTimeline(stored, [], stored.updatedAt);
    }
    throw new Error("Invalid Libby timeline cache");
  }

  async function writeDisk(saved: SavedTimeline): Promise<void> {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${randomUUID()}.tmp`;
    const value: StoredTimeline = { ...saved, accountScope };
    try {
      await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
      await chmod(temp, 0o600);
      // Keep the previous complete file until the replacement is ready.
      await rename(temp, path);
    } catch (error) {
      await unlink(temp).catch(() => undefined);
      throw error;
    }
  }

  return {
    async read() {
      await writes.catch(() => undefined);
      return readDisk();
    },
    async merge(entries, now = Date.now(), capturedAt) {
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const saved = await readDisk();
          const next = mergeTimeline(saved, [...entries], now, capturedAt ?? saved?.capturedAt);
          await writeDisk(next);
          return next;
        });
      writes = save;
      return save;
    },
  };
}

/** Use this function to combine `cache` with browser `source` and serialize refreshes. */
export function createTimelineStore(cache: TimelineCache, source: TimelineBrowserSource): TimelineStore {
  let refreshing: Promise<SavedTimeline> | undefined;
  return {
    read: cache.read,
    merge: cache.merge,
    refresh() {
      // Export only the years since the last complete capture; imports do not count, so they cannot skip a backfill.
      // The capture throws when any page fails, so a partial capture never advances `capturedAt`.
      const started = Date.now();
      refreshing ??= cache
        .read()
        .catch(() => undefined)
        .then((saved) => source.capture(saved?.capturedAt))
        .then((entries) => cache.merge(entries, Date.now(), started))
        .finally(() => {
          refreshing = undefined;
        });
      return refreshing;
    },
  };
}

/** Use this function to read `store` and refresh stale data in the background using `now`. */
export async function timelineForShelf(store: TimelineStore, now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await store.read();
  if (!saved) return store.refresh();
  if (now - saved.updatedAt >= TIMELINE_STALE_MS) void store.refresh().catch(() => undefined);
  return saved;
}
