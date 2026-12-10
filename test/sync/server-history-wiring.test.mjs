import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LibbyClient } from "../../src/libby/libby-client.js";
import { libbyAccountKey } from "../../src/libby/libby-tags-cache.js";
import { legacyShelfHistoryKey, shelfHistoryAccountKey } from "../../src/sync/sync-shelf-history.js";

const state = vi.hoisted(() => ({
  createInput: undefined,
  libbyObserver: undefined,
  libbyAdapter: undefined,
}));

vi.mock("node:http", async () => {
  const actual = await vi.importActual("node:http");
  return {
    ...actual,
    createServer: vi.fn(() => ({
      address: () => ({ port: 8787 }),
      listen: () => undefined,
      on: () => undefined,
    })),
  };
});

vi.mock("../../src/sync/sync-orchestrator.js", () => ({
  createSyncOrchestrator: vi.fn((input) => {
    state.createInput = input;
    return {
      getSettings: async () => ({}),
      saveSettings: async () => ({}),
      previewSync: async () => ({}),
      applySync: async () => ({}),
    };
  }),
}));

vi.mock("../../src/sync/sync-adapters.js", () => ({
  disconnectedAdapter: vi.fn(() => ({})),
  fableAdapter: vi.fn(() => ({})),
  libbyAdapter: vi.fn((_client, observer) => {
    state.libbyObserver = observer;
    state.libbyAdapter = {};
    return state.libbyAdapter;
  }),
}));

vi.mock("../../src/discovery/browser.js", () => ({
  openBrowserSession: vi.fn(async () => {
    throw new Error("No browser in focused server test");
  }),
  openSite: vi.fn(),
}));

const originalIdentity = process.env.LIBBY_IDENTITY_TOKEN;
const originalTokenFile = process.env.LIBBY_TOKEN_FILE;
const directory = await mkdtemp(join(tmpdir(), "server-history-wiring-"));
const tokenFile = join(directory, "identity.json");
const historyFile = join(directory, "pending-shelf-history.json");
const cards = [{ cardId: "card-a", advantageKey: "library-a" }];
const accountKey = shelfHistoryAccountKey(cards);

let apiRoutes;

beforeAll(async () => {
  process.env.LIBBY_IDENTITY_TOKEN = "server-history-test-token";
  process.env.LIBBY_TOKEN_FILE = tokenFile;
  vi.spyOn(LibbyClient.prototype, "sync").mockResolvedValue({ cards, loans: [] });
  ({ apiRoutes } = await import("../../src/sync-server.ts"));
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (originalIdentity === undefined) delete process.env.LIBBY_IDENTITY_TOKEN;
  else process.env.LIBBY_IDENTITY_TOKEN = originalIdentity;
  if (originalTokenFile === undefined) delete process.env.LIBBY_TOKEN_FILE;
  else process.env.LIBBY_TOKEN_FILE = originalTokenFile;
  await rm(directory, { recursive: true, force: true });
});

function historyEntry(bookId = "libby:1") {
  return { bookId, title: "Dune", loanIds: [bookId], progress: 40 };
}

describe("integrated server Shelf history wiring", () => {
  it("derives the active account and imports only its legacy history without overwriting it", async () => {
    await writeFile(historyFile, JSON.stringify({ unknownAccount: [historyEntry("libby:unknown")] }));
    const otherAccount = libbyAccountKey([{ cardId: "card-b", advantageKey: "library-b" }]);
    const importRoute = apiRoutes["POST /api/sync/history/import"];

    await expect(
      importRoute({ histories: { [legacyShelfHistoryKey(otherAccount)]: [historyEntry()] } }),
    ).resolves.toEqual({ imported: false, skipped: false });
    await expect(
      importRoute({ histories: { [legacyShelfHistoryKey(accountKey)]: [historyEntry()] } }),
    ).resolves.toEqual({ imported: true, skipped: false });
    await expect(
      importRoute({ histories: { [legacyShelfHistoryKey(accountKey)]: [historyEntry("libby:replacement")] } }),
    ).resolves.toEqual({ imported: false, skipped: true });

    const saved = JSON.parse(await readFile(historyFile, "utf8"));
    expect(saved.unknownAccount).toEqual([historyEntry("libby:unknown")]);
    expect(saved[accountKey]).toEqual([historyEntry()]);
    expect(saved[accountKey]).not.toEqual([historyEntry("libby:replacement")]);
  });

  it("does not fail preview when the history file is inaccessible", async () => {
    const adapters = await state.createInput.adapters();
    state.libbyObserver({ cards, loans: [] });
    await rm(historyFile, { recursive: true, force: true });
    await mkdir(historyFile);

    const plan = {
      snapshots: { libby: [{ bookId: "libby:1", fields: { checkedOut: { value: true } } }] },
      conflicts: [],
      operations: [],
      groups: [],
      rows: [],
      schemas: { fable: ["readingProgress"] },
    };

    await expect(state.createInput.onPreview(plan, adapters)).resolves.toBeUndefined();
    expect(plan.pendingReturned).toBeUndefined();
  });
});
