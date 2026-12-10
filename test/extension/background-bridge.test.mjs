import { beforeEach, describe, expect, it, vi } from "vitest";

const { migrateLegacyData, syncTimeline, isLocalUiUrl, postToFable, sendLibbySession, NoLibbySessionError } =
  vi.hoisted(() => ({
    sendLibbySession: vi.fn(async () => undefined),
    NoLibbySessionError: class NoLibbySessionError extends Error {},
    migrateLegacyData: vi.fn(async () => ({
      importedReviews: 0,
      skippedReviews: 1,
      migratedSettings: false,
      settingsSkipped: true,
      migratedHistory: false,
      historySkipped: false,
      historyPending: false,
    })),
    syncTimeline: vi.fn(async () => ({ count: 1, updatedAt: 42 })),
    isLocalUiUrl: vi.fn((url) => url === "http://127.0.0.1:8787/"),
    postToFable: vi.fn(async () => "pasted"),
  }));

vi.mock("../../extension/src/server-bridge.ts", () => ({
  migrateLegacyData,
  syncTimeline,
  isLocalUiUrl,
  sendLibbySession,
  NoLibbySessionError,
  reportToLocalServer: async () => undefined,
}));
vi.mock("../../extension/src/fable-review.ts", () => ({ postToFable }));

const listeners = {};
// The loader names the running bundle, so the extension sees no rebuild and never reloads in these tests.
vi.stubGlobal("fetch", async () => ({ text: async () => "import './assets/background.ts';" }));
vi.stubGlobal("chrome", {
  action: {
    onClicked: { addListener: vi.fn((listener) => (listeners.clicked = listener)) },
    setBadgeText: vi.fn(async () => {}),
    setTitle: vi.fn(async () => {}),
  },
  runtime: {
    id: "extension-id",
    getURL: (path) => `chrome-extension://extension-id/${path}`,
    onMessage: { addListener: vi.fn((listener) => (listeners.message = listener)) },
    onInstalled: { addListener: vi.fn() },
  },
  tabs: {
    onUpdated: { addListener: vi.fn((listener) => (listeners.updated = listener)) },
    onRemoved: { addListener: vi.fn((listener) => (listeners.removed = listener)) },
  },
  scripting: { unregisterContentScripts: vi.fn(async () => {}) },
});

await import("../../extension/src/background.ts");

const settle = async () => {
  for (let index = 0; index < 30; index += 1) await Promise.resolve();
};

describe("extension automatic bridge", () => {
  beforeEach(() => {
    migrateLegacyData.mockClear();
    syncTimeline.mockClear();
    postToFable.mockClear();
    sendLibbySession.mockClear();
    chrome.action.setBadgeText.mockClear();
    chrome.action.setTitle.mockClear();
  });

  it("still uploads the timeline when the legacy migration fails, and says so on the action", async () => {
    migrateLegacyData.mockRejectedValueOnce(new Error("No Libby login on the server"));
    listeners.clicked();
    await settle();
    expect(syncTimeline).toHaveBeenCalledOnce();
    expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ text: "" });
    expect(chrome.action.setTitle).toHaveBeenLastCalledWith({
      title: "Libby Shelf: extension data not migrated: No Libby login on the server",
    });
  });

  it("notes shelf history that waits for a matching server account", async () => {
    migrateLegacyData.mockResolvedValueOnce({
      importedReviews: 0,
      skippedReviews: 0,
      migratedSettings: false,
      settingsSkipped: false,
      migratedHistory: false,
      historySkipped: false,
      historyPending: true,
    });
    listeners.clicked();
    await settle();
    expect(chrome.action.setTitle).toHaveBeenLastCalledWith({
      title: "Libby Shelf: shelf history waits for a matching server Libby account",
    });
  });

  it("stays quiet on a page load without a Libby tab, but reports it on a click", async () => {
    sendLibbySession.mockRejectedValue(new NoLibbySessionError("Open a signed-in Libby tab first."));
    listeners.updated(9, { status: "complete" }, { url: "http://127.0.0.1:8787/" });
    await settle();
    expect(chrome.action.setBadgeText).not.toHaveBeenCalled();
    expect(syncTimeline).not.toHaveBeenCalled();

    listeners.clicked();
    await settle();
    expect(chrome.action.setBadgeText).toHaveBeenCalledWith({ text: "!" });
    sendLibbySession.mockResolvedValue(undefined);
  });

  it("attempts one timeline transfer per local UI load and retries after navigation", async () => {
    listeners.updated(7, { status: "complete" }, { url: "http://127.0.0.1:8787/" });
    await settle();
    expect(migrateLegacyData).toHaveBeenCalledOnce();
    expect(syncTimeline).toHaveBeenCalledOnce();
    expect(chrome.action.setTitle).toHaveBeenLastCalledWith({
      title: "Libby Shelf: 1 legacy review drafts kept on server; existing server sync settings kept",
    });

    listeners.updated(7, { status: "complete" }, { url: "http://127.0.0.1:8787/" });
    await settle();
    expect(migrateLegacyData).toHaveBeenCalledOnce();
    expect(syncTimeline).toHaveBeenCalledOnce();

    listeners.updated(7, { status: "loading" }, { url: "http://127.0.0.1:8787/" });
    listeners.updated(7, { status: "complete" }, { url: "http://127.0.0.1:8787/" });
    await settle();
    expect(migrateLegacyData).toHaveBeenCalledTimes(2);
    expect(syncTimeline).toHaveBeenCalledTimes(2);
  });

  it("does not start a transfer for a route change inside the loaded UI", async () => {
    listeners.updated(11, { status: "complete" }, { url: "http://127.0.0.1:8787/" });
    await settle();
    syncTimeline.mockClear();
    // pushState navigation reports a new URL without a load status.
    listeners.updated(11, { url: "http://127.0.0.1:8787/sync" }, { url: "http://127.0.0.1:8787/sync" });
    listeners.updated(11, { url: "http://127.0.0.1:8787/shelf" }, { url: "http://127.0.0.1:8787/shelf" });
    await settle();
    expect(syncTimeline).not.toHaveBeenCalled();
  });

  it("forwards an authorized local UI Fable review request", async () => {
    const sendResponse = vi.fn();
    const keepPort = listeners.message(
      { type: "fable-review", requestId: "request-1", pageUrl: "https://fable.co/book/dune", text: "Good" },
      { id: "extension-id", tab: { url: "http://127.0.0.1:8787/" } },
      sendResponse,
    );
    await settle();

    expect(keepPort).toBe(true);
    expect(postToFable).toHaveBeenCalledWith("https://fable.co/book/dune", "Good");
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, result: "pasted", requestId: "request-1" });
  });

  it("rejects non-book Fable URLs and unauthorized page senders", async () => {
    const sendResponse = vi.fn();
    listeners.message(
      { type: "fable-review", requestId: "request-2", pageUrl: "https://fable.co/settings", text: "Good" },
      { id: "extension-id", tab: { url: "http://127.0.0.1:8787/" } },
      sendResponse,
    );
    await settle();
    expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: "Not a Fable book page", requestId: "request-2" });
    expect(postToFable).not.toHaveBeenCalled();

    const unauthorizedResponse = vi.fn();
    listeners.message(
      { type: "fable-review", requestId: "request-3", pageUrl: "https://fable.co/book/dune", text: "Good" },
      { id: "extension-id", tab: { url: "https://evil.example/" } },
      unauthorizedResponse,
    );
    await settle();
    expect(unauthorizedResponse).toHaveBeenCalledWith({
      ok: false,
      error: "The local UI page is not authorized.",
      requestId: "request-3",
    });
    expect(postToFable).not.toHaveBeenCalled();
  });
});
