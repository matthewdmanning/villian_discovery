import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { libbyClient, timelineAccount, timelineForShelf } = vi.hoisted(() => ({
  libbyClient: vi.fn(),
  timelineAccount: vi.fn(),
  timelineForShelf: vi.fn(),
}));

vi.mock("../../extension/src/libby-session.ts", () => ({ libbyClient }));
vi.mock("../../extension/src/timeline-store.ts", () => ({ timelineAccount, timelineForShelf }));

const { LOCAL_SERVER_URL, migrateLegacyData, reportToLocalServer, syncTimeline, uploadTimeline } = await import(
  "../../extension/src/server-bridge.ts"
);
const entries = [{ title: { text: "Dune", titleId: "1" }, timestamp: 7, activity: "Returned" }];

beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.unstubAllGlobals());

function stubPage({
  executeScript,
  tabs = [{ id: 7, status: "complete", url: `${LOCAL_SERVER_URL}/` }],
  storage = {},
  loadingTabs = [],
  libbyShelf = true,
} = {}) {
  const inner = executeScript ?? vi.fn(async ({ func, args }) => [{ result: await func(...args) }]);
  // The identity check runs in the page; tests that exercise it call the real function.
  const runScript = vi.fn(async (injection) =>
    injection.func.name === "checkLocalServer" && libbyShelf !== "real"
      ? [{ result: { ok: libbyShelf } }]
      : inner(injection),
  );
  const stored = structuredClone(storage);
  const sessionStored = {};
  vi.stubGlobal("chrome", {
    tabs: {
      query: vi.fn(async (filter) => (filter?.status === "loading" ? loadingTabs : tabs)),
      create: vi.fn(async () => ({})),
      onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    scripting: { executeScript: runScript },
    storage: {
      session: {
        get: vi.fn(async () => structuredClone(sessionStored)),
        set: vi.fn(async (values) => Object.assign(sessionStored, structuredClone(values))),
      },
      local: {
        get: vi.fn(async () => structuredClone(stored)),
        set: vi.fn(async (values) => Object.assign(stored, structuredClone(values))),
      },
    },
  });
  return runScript;
}

describe("extension server bridge", () => {
  it("uploads through the exact local UI tab and its same-origin endpoint", async () => {
    const request = vi.fn(async () => new Response(JSON.stringify({ count: 1, updatedAt: 42 })));
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const executeScript = stubPage();

    await expect(uploadTimeline(entries)).resolves.toEqual({ count: 1, updatedAt: 42 });
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 7 },
        args: [LOCAL_SERVER_URL, "POST /api/timeline/import", entries],
      }),
    );
    expect(request).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/timeline/import`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ timeline: entries }),
      }),
    );
  });

  it("merges valid legacy drafts and settings without requiring Libby sign-in", async () => {
    const request = vi.fn(async (path, init) => {
      if (path === `${LOCAL_SERVER_URL}/api/timeline/import`)
        return new Response(JSON.stringify({ count: 1, updatedAt: 42 }));
      if (path === `${LOCAL_SERVER_URL}/api/reviews/import`)
        return new Response(JSON.stringify({ imported: ["1"], skipped: ["2"] }));
      if (path === `${LOCAL_SERVER_URL}/api/sync/settings/import`)
        return new Response(JSON.stringify({ imported: true }));
      throw new Error(`Unexpected request: ${path} ${init?.method ?? "GET"}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const legacy = {
      reviewDrafts: {
        1: { libbyId: "1", didNotFinish: false, highlights: [], audience: [], text: "one" },
        2: { libbyId: "2", didNotFinish: false, highlights: [], audience: [], text: "two" },
      },
      syncSettings: { progress: "latest" },
    };
    const executeScript = stubPage({ storage: legacy });

    await expect(migrateLegacyData()).resolves.toEqual({
      importedReviews: 1,
      skippedReviews: 1,
      migratedSettings: true,
      settingsSkipped: false,
      migratedHistory: false,
      historySkipped: false,
      historyPending: false,
    });
    await expect(migrateLegacyData()).resolves.toEqual({
      importedReviews: 0,
      skippedReviews: 0,
      migratedSettings: false,
      settingsSkipped: false,
      migratedHistory: false,
      historySkipped: false,
      historyPending: false,
    });
    expect(request).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/reviews/import`,
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"drafts"') }),
    );
    expect(request).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/sync/settings/import`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ progress: "latest" }) }),
    );
    // One identity check, then one migration; the second call finds nothing left to send.
    expect(executeScript).toHaveBeenCalledTimes(2);
  });

  it("preserves existing server settings when the import route declines them", async () => {
    const request = vi.fn(async (path) => {
      if (path === `${LOCAL_SERVER_URL}/api/sync/settings/import`)
        return new Response(JSON.stringify({ imported: false }));
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({ storage: { syncSettings: { progress: "furthest" } } });

    await expect(migrateLegacyData()).resolves.toEqual({
      importedReviews: 0,
      skippedReviews: 0,
      migratedSettings: false,
      settingsSkipped: true,
      migratedHistory: false,
      historySkipped: false,
      historyPending: false,
    });
    expect(request).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/sync/settings/import`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ progress: "furthest" }) }),
    );
  });

  it("migrates pending shelf history without deleting the browser copy", async () => {
    const request = vi.fn(async (path) => {
      if (path === `${LOCAL_SERVER_URL}/api/sync/history/import`)
        return new Response(JSON.stringify({ imported: true, skipped: false }));
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const executeScript = stubPage({ storage: { "pendingShelf:account": [{ bookId: "libby:1" }] } });

    await expect(migrateLegacyData()).resolves.toEqual({
      importedReviews: 0,
      skippedReviews: 0,
      migratedSettings: false,
      settingsSkipped: false,
      migratedHistory: true,
      historySkipped: false,
      historyPending: false,
    });
    expect(request).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/sync/history/import`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ histories: { "pendingShelf:account": [{ bookId: "libby:1" }] } }),
      }),
    );
    expect(await chrome.storage.local.get(null)).toMatchObject({ "pendingShelf:account": [{ bookId: "libby:1" }] });
    // One identity check, then one migration; the second call finds nothing left to send.
    expect(executeScript).toHaveBeenCalledTimes(2);
  });

  it("keeps history for a later try when no server Libby account matches it", async () => {
    const request = vi.fn(async (path) => {
      if (path === `${LOCAL_SERVER_URL}/api/sync/history/import`)
        return new Response(JSON.stringify({ imported: false, skipped: false }));
      if (path === `${LOCAL_SERVER_URL}/api/sync/settings/import`)
        return new Response(JSON.stringify({ imported: true }));
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const storage = { syncSettings: { progress: "latest" }, "pendingShelf:other-account": [{ bookId: "libby:1" }] };
    stubPage({ storage });

    await expect(migrateLegacyData()).resolves.toMatchObject({
      migratedSettings: true,
      migratedHistory: false,
      historySkipped: false,
      historyPending: true,
    });
    // Settings are settled and not sent again; the unmatched history is retried alone.
    await migrateLegacyData();
    const settingsCalls = request.mock.calls.filter(
      ([path]) => path === `${LOCAL_SERVER_URL}/api/sync/settings/import`,
    );
    const historyCalls = request.mock.calls.filter(([path]) => path === `${LOCAL_SERVER_URL}/api/sync/history/import`);
    expect(settingsCalls).toHaveLength(1);
    expect(historyCalls).toHaveLength(2);
  });

  it("reuses a local UI tab that is still loading instead of opening another", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ count: 1, updatedAt: 42 }))),
    );
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({ tabs: [], loadingTabs: [{ id: 9, status: "loading", pendingUrl: `${LOCAL_SERVER_URL}/` }] });
    chrome.tabs.get = vi.fn(async (id) => ({ id, status: "complete", url: `${LOCAL_SERVER_URL}/` }));

    await uploadTimeline(entries);
    expect(chrome.tabs.create).not.toHaveBeenCalled();
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({ target: { tabId: 9 } }));
  });

  it("wakes a sleeping local UI tab before uploading through it", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ count: 1, updatedAt: 42 })));
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const sleeping = { id: 7, status: "unloaded", discarded: true, url: `${LOCAL_SERVER_URL}/` };
    stubPage({ tabs: [sleeping] });
    // Chrome loads a sleeping tab only once something reloads it.
    let status = "unloaded";
    chrome.tabs.reload = vi.fn(async () => {
      status = "complete";
    });
    chrome.tabs.get = vi.fn(async () => ({ ...sleeping, status }));

    await expect(uploadTimeline(entries)).resolves.toEqual({ count: 1, updatedAt: 42 });
    expect(chrome.tabs.reload).toHaveBeenCalledWith(7);
  });

  it("sends nothing to a process on the port that is not libby-shelf", async () => {
    const request = vi.fn(async (path) => {
      if (path === `${LOCAL_SERVER_URL}/api/status`) return new Response(JSON.stringify({ app: "something-else" }));
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({ libbyShelf: "real", storage: { syncSettings: { progress: "latest" } } });

    await expect(uploadTimeline(entries)).rejects.toThrow("is not libby-shelf");
    await expect(migrateLegacyData()).rejects.toThrow("is not libby-shelf");
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls.every(([path]) => path === `${LOCAL_SERVER_URL}/api/status`)).toBe(true);
  });

  it("sends private data once the server identifies as libby-shelf", async () => {
    const request = vi.fn(async (path) =>
      path === `${LOCAL_SERVER_URL}/api/status`
        ? new Response(JSON.stringify({ app: "libby-shelf" }))
        : new Response(JSON.stringify({ count: 1, updatedAt: 42 })),
    );
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({ libbyShelf: "real" });

    await expect(uploadTimeline(entries)).resolves.toEqual({ count: 1, updatedAt: 42 });
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      `${LOCAL_SERVER_URL}/api/status`,
      `${LOCAL_SERVER_URL}/api/timeline/import`,
    ]);
  });

  it("reports a sync-history migration failure without marking it complete", async () => {
    const request = vi.fn(
      async () => new Response(JSON.stringify({ error: "History service is offline" }), { status: 503 }),
    );
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({ storage: { "pendingShelf:account": [{ bookId: "libby:1" }] } });

    await expect(migrateLegacyData()).rejects.toThrow("History service is offline");
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("exports the signed-in browser timeline and uploads its entries", async () => {
    const sync = vi.fn(async () => ({ cards: [{ cardId: "card-1" }] }));
    libbyClient.mockResolvedValue({ identityToken: "secret-token", sync });
    timelineAccount.mockResolvedValue({ scope: "account-scope", cards: [] });
    timelineForShelf.mockResolvedValue({ entries });
    const uploader = vi.fn(async () => ({ count: 1, updatedAt: 42 }));

    await expect(syncTimeline(uploader)).resolves.toEqual({ count: 1, updatedAt: 42 });
    expect(timelineAccount).toHaveBeenCalledWith("secret-token", { cards: [{ cardId: "card-1" }] });
    expect(uploader).toHaveBeenCalledWith(entries);
  });

  it("does not resend imported drafts when the settings import fails after them", async () => {
    const request = vi.fn(async (path) => {
      if (path === `${LOCAL_SERVER_URL}/api/reviews/import`)
        return new Response(JSON.stringify({ imported: ["1"], skipped: [] }));
      if (path === `${LOCAL_SERVER_URL}/api/sync/settings/import`)
        return new Response(JSON.stringify({ error: "Disk full" }), { status: 400 });
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    stubPage({
      storage: {
        reviewDrafts: { 1: { libbyId: "1", didNotFinish: false, highlights: [], audience: [], text: "one" } },
        syncSettings: { progress: "latest" },
      },
    });

    await expect(migrateLegacyData()).rejects.toThrow("Disk full");
    await expect(migrateLegacyData()).rejects.toThrow("Disk full");
    const reviewCalls = request.mock.calls.filter(([path]) => path === `${LOCAL_SERVER_URL}/api/reviews/import`);
    expect(reviewCalls).toHaveLength(1);
  });

  it("drops a log report instead of opening a tab when the local UI is closed", async () => {
    stubPage({ tabs: [] });

    await reportToLocalServer("failed: Open a signed-in Libby tab first.");
    expect(chrome.tabs.create).not.toHaveBeenCalled();
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  });

  it("sends waiting reports one at a time, oldest first, once the local UI is open", async () => {
    const posted = [];
    vi.stubGlobal("fetch", async (_path, init) => {
      posted.push(JSON.parse(init.body).message);
      return new Response("{}");
    });
    vi.stubGlobal("location", { origin: LOCAL_SERVER_URL });
    const tabs = [];
    stubPage({ tabs });

    await reportToLocalServer("failed: first");
    tabs.push({ id: 7, status: "complete", url: `${LOCAL_SERVER_URL}/` });
    await reportToLocalServer("sent 2 timeline entries");
    await reportToLocalServer("sent 3 timeline entries");

    expect(posted).toEqual(["failed: first", "sent 2 timeline entries", "sent 3 timeline entries"]);
  });
});
