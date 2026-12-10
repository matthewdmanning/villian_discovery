import { z } from "zod";
import { libbyAccountKey } from "../libby/libby-tags-cache.js";
import { readJsonObjectFile, writePrivateJsonFile } from "../shared/json-file.js";
import type { SyncApplyReport, SyncPlan } from "./sync-plan.js";

const ShelfHistoryEntrySchema = z
  .object({
    bookId: z.string().min(1),
    title: z.string(),
    progress: z.number().min(0).max(100).optional(),
    loanIds: z.array(z.string().min(1)).min(1),
    returnedAt: z.number().finite().optional(),
  })
  .strict();
const ShelfHistorySchema = z.array(ShelfHistoryEntrySchema);

/** A returned or pending Libby loan retained for the next Shelf read. */
export type ShelfHistoryEntry = z.infer<typeof ShelfHistoryEntrySchema>;

/** A returned-loan reminder remains visible for this long after it is first observed. */
export const RETURNED_REMINDER_MS = 30 * 24 * 60 * 60 * 1_000;
/** Keep at most this many returned-loan reminders per Libby account. */
export const MAX_RETURNED_REMINDERS = 50;
/** The key prefix used by the extension's account-scoped pending Shelf records. */
export const LEGACY_SHELF_HISTORY_PREFIX = "pendingShelf:";

/** Use this function to update account-scoped pending and returned loan history from a complete sync plan. Inputs: `stored` is untrusted saved history; `plan` is a complete sync preview; `report` contains verified apply outcomes; `now` is the current epoch time. Dependencies: `ShelfHistorySchema`, `SyncPlan`, and `SyncApplyReport`. */
export function shelfHistory(stored: unknown, plan: SyncPlan, report?: SyncApplyReport, now = Date.now()) {
  const recent = ShelfHistorySchema.safeParse(stored).data ?? [];
  const current = new Set(
    plan.snapshots.libby.filter((book) => book.fields.checkedOut?.value === true).map((book) => book.bookId),
  );
  const review = new Set(plan.conflicts.flatMap((conflict) => conflict.libbyBookIds));
  const successes = new Set(
    report?.outcomes.filter((outcome) => outcome.status === "success").map((outcome) => outcome.operationId),
  );
  if (!plan.schemas.fable.length) return recent;
  const entries: ShelfHistoryEntry[] = recent
    .filter((book) => !book.loanIds.some((id) => current.has(id)))
    .map((book) => ({ ...book, returnedAt: book.returnedAt ?? now }))
    .filter((book) => now - book.returnedAt < RETURNED_REMINDER_MS)
    .sort((left, right) => right.returnedAt - left.returnedAt)
    .slice(0, MAX_RETURNED_REMINDERS);
  for (const group of plan.groups) {
    const loans = group.libby.filter((book) => current.has(book.bookId));
    const first = loans[0];
    if (!first) continue;
    const operations = plan.operations.filter((operation) => operation.groupId === group.groupId);
    const pending =
      loans.some((book) => review.has(book.bookId)) ||
      operations.some((operation) => !successes.has(operation.id)) ||
      plan.rows.some((row) => row.groupId === group.groupId && row.conflict && row.libby && row.fable);
    if (!pending) continue;
    const progress = plan.rows.find((row) => row.groupId === group.groupId && row.field === "readingProgress")?.libby
      ?.value;
    entries.push({
      bookId: first.bookId,
      title: group.title,
      loanIds: loans.map((book) => book.bookId),
      ...(typeof progress === "number" ? { progress } : {}),
    });
  }
  return entries;
}

/** Use this function to expose only returned reminders in a sync plan. Inputs: `entries` is validated account history and `plan` is the current Libby snapshot; dependencies: `SyncPlan`. */
export function pendingReturned(
  entries: readonly ShelfHistoryEntry[],
  plan: SyncPlan,
): NonNullable<SyncPlan["pendingReturned"]> {
  const current = new Set(plan.snapshots.libby.map((book) => book.bookId));
  return entries
    .filter(({ loanIds }) => !loanIds.some((id) => current.has(id)))
    .map(({ bookId, title, progress }) => ({ bookId, title, ...(progress === undefined ? {} : { progress }) }));
}

/** Use this function to derive the stable account key from the server's own Libby cards. Inputs: `cards` is a complete trusted card list read from Libby; dependencies: `libbyAccountKey`. */
export function shelfHistoryAccountKey(
  cards: ReadonlyArray<Readonly<{ cardId: string; advantageKey: string }>>,
): string {
  if (
    !Array.isArray(cards) ||
    cards.length === 0 ||
    cards.some(
      (card) =>
        !card ||
        typeof card.cardId !== "string" ||
        !card.cardId.trim() ||
        typeof card.advantageKey !== "string" ||
        !card.advantageKey.trim(),
    )
  )
    throw new Error("Libby account needs a card identity");
  return libbyAccountKey(cards);
}

/** Use this function to validate an account key before reading or writing its history. Inputs: `accountKey` is a canonical key derived from Libby cards; dependencies: `libbyAccountKey`. */
function validAccountKey(accountKey: string): string {
  if (!accountKey.startsWith("cards:")) throw new Error("Invalid Libby account key");
  let value: unknown;
  try {
    value = JSON.parse(accountKey.slice("cards:".length));
  } catch {
    throw new Error("Invalid Libby account key");
  }
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some(
      (card) =>
        !Array.isArray(card) ||
        card.length !== 2 ||
        typeof card[0] !== "string" ||
        !card[0].trim() ||
        typeof card[1] !== "string" ||
        !card[1].trim(),
    )
  )
    throw new Error("Invalid Libby account key");
  const cards = value.map(([cardId, advantageKey]) => ({ cardId, advantageKey }));
  if (libbyAccountKey(cards) !== accountKey) throw new Error("Invalid Libby account key");
  return accountKey;
}

/** Use this function to map a canonical account key to the extension's legacy storage key without accepting an arbitrary account. Inputs: `accountKey` is a canonical key derived from Libby cards; dependencies: `validAccountKey`. */
export function legacyShelfHistoryKey(accountKey: string): string {
  return `${LEGACY_SHELF_HISTORY_PREFIX}${validAccountKey(accountKey)}`;
}

export interface ShelfHistoryMergeResult {
  imported: boolean;
  skipped: boolean;
}

export interface ShelfHistoryStore {
  read(accountKey: string): Promise<ShelfHistoryEntry[]>;
  write(accountKey: string, entries: readonly ShelfHistoryEntry[]): Promise<void>;
  /** Import one legacy account's history only when neither canonical nor legacy server data exists. */
  mergeLegacy(accountKey: string, value: unknown): Promise<ShelfHistoryMergeResult>;
}

/** Use this function to create an account-isolated file store for pending and returned Shelf history. Inputs: `path` is the private JSON file; dependencies: filesystem promises, `ShelfHistorySchema`, and `validAccountKey`. */
export function createShelfHistoryFileStore(path: string): ShelfHistoryStore {
  let writes: Promise<void> = Promise.resolve();
  const readDisk = () => readJsonObjectFile(path, "Invalid Shelf history");
  const persist = (next: Record<string, unknown>) => writePrivateJsonFile(path, next);

  return {
    async read(accountKey) {
      const key = validAccountKey(accountKey);
      await writes.catch(() => undefined);
      const current = await readDisk();
      const saved = Object.hasOwn(current, key) ? current[key] : current[legacyShelfHistoryKey(key)];
      if (saved === undefined) return [];
      return ShelfHistorySchema.parse(saved);
    },
    async write(accountKey, entries) {
      const key = validAccountKey(accountKey);
      const nextEntries = ShelfHistorySchema.parse([...entries]);
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const current = await readDisk();
          if (Object.hasOwn(current, key)) ShelfHistorySchema.parse(current[key]);
          await persist({ ...current, [key]: nextEntries });
        });
      writes = save;
      return save;
    },
    async mergeLegacy(accountKey, value) {
      const key = validAccountKey(accountKey);
      const nextEntries = ShelfHistorySchema.parse(value);
      const legacyKey = legacyShelfHistoryKey(key);
      const save = writes
        .catch(() => undefined)
        .then(async () => {
          const current = await readDisk();
          if (Object.hasOwn(current, key) || Object.hasOwn(current, legacyKey))
            return { imported: false, skipped: true } satisfies ShelfHistoryMergeResult;
          await persist({ ...current, [key]: nextEntries });
          return { imported: true, skipped: false } satisfies ShelfHistoryMergeResult;
        });
      writes = save.then(() => undefined);
      return save;
    },
  };
}
