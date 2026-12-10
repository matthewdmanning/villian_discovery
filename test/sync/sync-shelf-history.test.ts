import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { libbyAccountKey } from "../../src/libby/libby-tags-cache.js";
import type { BookSnapshot } from "../../src/sync/sync.js";
import { previewSync, type SyncAdapters } from "../../src/sync/sync-plan.js";
import {
  createShelfHistoryFileStore,
  MAX_RETURNED_REMINDERS,
  pendingReturned,
  RETURNED_REMINDER_MS,
  type ShelfHistoryEntry,
  shelfHistory,
  shelfHistoryAccountKey,
} from "../../src/sync/sync-shelf-history.js";

const dirs: string[] = [];
const accountA = libbyAccountKey([{ cardId: "card-a", advantageKey: "library-a" }]);
const accountB = libbyAccountKey([{ cardId: "card-b", advantageKey: "library-b" }]);

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function filePath() {
  const dir = await mkdtemp(join(tmpdir(), "shelf-history-"));
  dirs.push(dir);
  return join(dir, "nested", "history.json");
}

it("retains a previously observed pending loan after return and clears a verified add", async () => {
  const loan: BookSnapshot = {
    bookId: "libby:one",
    title: "One Book",
    fields: { checkedOut: { value: true }, readingProgress: { value: 20 } },
  };
  let loans = [loan];
  const adapters: SyncAdapters = {
    libby: {
      verified: true,
      fields: ["checkedOut", "readingProgress"],
      writableFields: [],
      read: async () => loans,
      write: async () => {},
    },
    fable: {
      verified: true,
      fields: ["readingStatus"],
      writableFields: [],
      createFields: ["readingStatus"],
      read: async () => [],
      write: async () => {},
    },
  };
  const input = { context: { userId: "user", connectionId: "connection" }, settings: {}, adapters };
  const plan = await previewSync(input);
  const history = shelfHistory(undefined, plan);
  expect(history).toEqual([{ bookId: "libby:one", title: "One Book", loanIds: ["libby:one"], progress: 20 }]);
  expect(
    shelfHistory(history, plan, {
      planId: plan.id,
      outcomes: [{ operationId: plan.operations[0]!.id, status: "success", message: "Verified" }],
    }),
  ).toEqual([]);
  loans = [];
  const afterReturn = await previewSync({ ...input, options: { matches: { "libby:one": "fable:one" } } });
  expect(afterReturn.options.matches).toEqual({});
  expect(afterReturn.operations).toEqual([]);
  expect(shelfHistory(history, afterReturn, undefined, 1_000)).toEqual([{ ...history[0], returnedAt: 1_000 }]);
  expect(shelfHistory(undefined, afterReturn)).toEqual([]);
  expect(pendingReturned(shelfHistory(history, afterReturn), afterReturn)).toEqual([
    { bookId: "libby:one", title: "One Book", progress: 20 },
  ]);
});

describe("returned-loan reminders", () => {
  const plan = (libby: BookSnapshot[] = []) =>
    ({
      snapshots: { libby },
      conflicts: [],
      groups: [],
      operations: [],
      rows: [],
      schemas: { fable: ["readingStatus"] },
    }) as never;
  const returned = (bookId: string, returnedAt?: number) => ({
    bookId,
    title: bookId,
    loanIds: [bookId],
    ...(returnedAt === undefined ? {} : { returnedAt }),
  });

  it("keeps the first time a loan was seen returned", () => {
    const first = shelfHistory([returned("a")], plan(), undefined, 5_000);
    expect(shelfHistory(first, plan(), undefined, 9_000)).toEqual([returned("a", 5_000)]);
  });

  it("drops a reminder once it is older than the reminder period", () => {
    const now = 100 * RETURNED_REMINDER_MS;
    const kept = returned("kept", now - RETURNED_REMINDER_MS + 1);
    expect(shelfHistory([returned("old", now - RETURNED_REMINDER_MS), kept], plan(), undefined, now)).toEqual([kept]);
  });

  it("keeps only the newest reminders", () => {
    const stored = Array.from({ length: MAX_RETURNED_REMINDERS + 5 }, (_, index) => returned(`b${index}`, index));
    const kept = shelfHistory(stored, plan(), undefined, 1_000);
    expect(kept).toHaveLength(MAX_RETURNED_REMINDERS);
    expect(kept[0]).toEqual(returned(`b${MAX_RETURNED_REMINDERS + 4}`, MAX_RETURNED_REMINDERS + 4));
    expect(kept.at(-1)).toEqual(returned("b5", 5));
  });

  it("leaves stored entries alone when Fable is not connected", () => {
    const stored = [returned("a")];
    expect(shelfHistory(stored, { ...(plan() as object), schemas: { fable: [] } } as never, undefined, 1)).toEqual(
      stored,
    );
  });
});

it("rejects an account key for an account without library cards", () => {
  expect(() => shelfHistoryAccountKey([])).toThrow("card identity");
});

describe("shelf history store", () => {
  it("keeps account histories isolated and preserves unknown accounts", async () => {
    const path = await filePath();
    const store = createShelfHistoryFileStore(path);
    const entry: ShelfHistoryEntry = { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"] };
    await store.write(accountA, [entry]);
    await store.write(accountB, [{ ...entry, bookId: "libby:2", loanIds: ["libby:2"] }]);

    expect(await store.read(accountA)).toEqual([entry]);
    expect(await store.read(accountB)).toEqual([{ ...entry, bookId: "libby:2", loanIds: ["libby:2"] }]);
  });

  it("does not replace an invalid existing account record", async () => {
    const path = await filePath();
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, JSON.stringify({ [accountA]: { damaged: true }, unknown: ["keep"] }));
    const store = createShelfHistoryFileStore(path);
    const entry: ShelfHistoryEntry = { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"] };

    await expect(store.write(accountA, [entry])).rejects.toThrow();
    await expect(readFile(path, "utf8")).resolves.toContain("damaged");
    await expect(readFile(path, "utf8")).resolves.toContain("keep");
  });

  it("imports legacy history once without replacing existing server history", async () => {
    const path = await filePath();
    const store = createShelfHistoryFileStore(path);
    const entry: ShelfHistoryEntry = { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"] };

    await expect(store.mergeLegacy(accountA, [entry])).resolves.toEqual({ imported: true, skipped: false });
    await expect(store.mergeLegacy(accountA, [entry])).resolves.toEqual({ imported: false, skipped: true });
    expect(await store.read(accountA)).toEqual([entry]);
  });

  it("serializes concurrent writes without dropping another account", async () => {
    const path = await filePath();
    const store = createShelfHistoryFileStore(path);
    const entry: ShelfHistoryEntry = { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"] };
    await Promise.all([store.write(accountA, [entry]), store.write(accountB, [entry])]);

    const raw = JSON.parse(await readFile(path, "utf8"));
    expect(raw[accountA]).toEqual([entry]);
    expect(raw[accountB]).toEqual([entry]);
  });
});
