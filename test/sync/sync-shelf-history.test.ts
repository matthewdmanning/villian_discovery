import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { libbyAccountKey } from "../../src/libby/libby-tags-cache.js";
import type { SyncPlan } from "../../src/sync/sync-plan.js";
import {
  createShelfHistoryFileStore,
  legacyShelfHistoryKey,
  pendingReturned,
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

function pendingPlan(): SyncPlan {
  const libby = {
    bookId: "libby:1",
    title: "Dune",
    fields: { checkedOut: { value: true }, readingProgress: { value: 40 } },
  };
  const fable = { bookId: "fable:1", title: "Dune", fields: { readingProgress: { value: 20 } } };
  return {
    id: "plan",
    context: { userId: "local", connectionId: "libby-and-fable" },
    settings: {} as SyncPlan["settings"],
    rows: [
      {
        groupId: "group",
        field: "readingProgress",
        title: "Dune",
        libby: { value: 40 },
        fable: { value: 20 },
        conflict: true,
      },
    ],
    groups: [{ groupId: "group", title: "Dune", libby: [libby], fable: [fable] }],
    operations: [
      {
        id: "operation",
        groupId: "group",
        bookId: "fable:1",
        title: "Dune",
        field: "readingProgress",
        target: "fable",
        source: "libby",
        before: { value: 20 },
        after: 40,
        removal: false,
      },
    ],
    conflicts: [],
    snapshots: { libby: [libby], fable: [fable] },
    catalogMatches: {},
    options: {},
    capabilities: "",
    schemas: { libby: ["checkedOut", "readingProgress"], fable: ["readingProgress"] },
  } as unknown as SyncPlan;
}

describe("shelfHistory", () => {
  it("retains pending current loans and ages returned reminders", () => {
    const old: ShelfHistoryEntry = { bookId: "libby:old", title: "Old", loanIds: ["libby:old"], returnedAt: 90 };
    const result = shelfHistory([old], pendingPlan(), undefined, 100);

    expect(result).toEqual([old, { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"], progress: 40 }]);
  });

  it("does not create pending history when the destination schema is absent", () => {
    const plan = pendingPlan();
    plan.schemas.fable = [];
    expect(shelfHistory([], plan)).toEqual([]);
  });

  it("derives returned reminders without comparing account identities", () => {
    const plan = pendingPlan();
    expect(
      pendingReturned(
        [
          { bookId: "libby:1", title: "Current", loanIds: ["libby:1"] },
          { bookId: "libby:old", title: "Returned", loanIds: ["libby:old"], progress: 80 },
        ],
        plan,
      ),
    ).toEqual([{ bookId: "libby:old", title: "Returned", progress: 80 }]);
  });

  it("rejects an account key without a trusted card identity", () => {
    expect(() => shelfHistoryAccountKey([])).toThrow("card identity");
    expect(() => shelfHistoryAccountKey([{ cardId: "", advantageKey: "library" }])).toThrow("card identity");
  });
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

  it("imports legacy history once and preserves an existing legacy key", async () => {
    const path = await filePath();
    const store = createShelfHistoryFileStore(path);
    const entry: ShelfHistoryEntry = { bookId: "libby:1", title: "Dune", loanIds: ["libby:1"] };

    await expect(store.mergeLegacy(accountA, [entry])).resolves.toEqual({ imported: true, skipped: false });
    await expect(store.mergeLegacy(accountA, [entry])).resolves.toEqual({ imported: false, skipped: true });
    expect(await store.read(accountA)).toEqual([entry]);

    const legacyPath = await filePath();
    await mkdir(join(legacyPath, ".."), { recursive: true });
    await writeFile(legacyPath, JSON.stringify({ [legacyShelfHistoryKey(accountA)]: [entry] }));
    const legacyStore = createShelfHistoryFileStore(legacyPath);
    await expect(legacyStore.read(accountA)).resolves.toEqual([entry]);
    await expect(legacyStore.mergeLegacy(accountA, [entry])).resolves.toEqual({ imported: false, skipped: true });
  });

  it("rejects unknown account keys before reading or writing", async () => {
    const store = createShelfHistoryFileStore(await filePath());
    await expect(store.read("unknown")).rejects.toThrow("account key");
    await expect(store.write("unknown", [])).rejects.toThrow("account key");
    await expect(store.mergeLegacy("unknown", [])).rejects.toThrow("account key");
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
