// @vitest-environment jsdom
// Only documented Chrome extension APIs are faked here. Libby's pages and share.libbyapp.com have no authoritative
// documentation, so their behavior is not faked; test/libby/timeline-export.live.test.mjs checks it against Libby.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeTimeline, timelineUrls } from "../../src/libby/libby-timeline.ts";

const SHARE_URL = "https://share.libbyapp.com/data/abc/libbytimeline-all-loans.json";
const storage = new Map();
const listeners = { created: new Set(), updated: new Set() };
const listenerSet = (set) => ({ addListener: (fn) => set.add(fn), removeListener: (fn) => set.delete(fn) });
const tabs = {
  create: vi.fn(),
  remove: vi.fn(async () => undefined),
  // Each opened Libby tab reads as loaded, so the export script runs at once.
  get: vi.fn(async (id) => ({ id, status: "complete", url: "https://libbyapp.com/shelf/timeline" })),
  onCreated: listenerSet(listeners.created),
  onUpdated: listenerSet(listeners.updated),
};
const scripting = { executeScript: vi.fn() };
const fetchMock = vi.fn();

vi.stubGlobal("chrome", {
  storage: {
    local: {
      get: async (key) => ({ [key]: storage.get(key) }),
      remove: async (key) => {
        storage.delete(key);
      },
      set: async (values) => {
        for (const [key, value] of Object.entries(values)) storage.set(key, value);
      },
    },
  },
  tabs,
  scripting,
  webRequest: { onBeforeRequest: { addListener: () => undefined, removeListener: () => undefined } },
});
vi.stubGlobal("fetch", fetchMock);

const {
  LEGACY_TIMELINE_KEY,
  TIMELINE_STALE_MS,
  exportTabUrl,
  exportTimelineFromPage,
  finishCapture,
  timelineAccount,
  timelineForShelf,
  timelineKey,
} = await import("../../extension/src/timeline-store.ts");

// Fake identity tokens; the account's cards are only compared once a tab yields an export link.
const account = await timelineAccount("fake-token-a", { cards: [] });
const other = await timelineAccount("fake-token-b", { cards: [] });
const KEY = timelineKey(account.scope);

const entries = (...ids) =>
  ids.map((titleId, index) => ({
    title: { text: `Title ${titleId}`, titleId },
    timestamp: index + 1,
    activity: "Returned",
  }));

beforeEach(() => {
  vi.useFakeTimers();
  storage.clear();
  listeners.created.clear();
  listeners.updated.clear();
  tabs.create.mockReset().mockResolvedValue({ id: 7 });
  tabs.remove.mockClear();
  // A failed injection (chrome.scripting rejects) ends each page's export without reading anything.
  scripting.executeScript.mockReset().mockRejectedValue(new Error("Injection failed"));
  fetchMock.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("timelineForShelf", () => {
  it("uses a fresh saved timeline without opening Libby", async () => {
    storage.set(KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const saved = await timelineForShelf(account, 1_000 + TIMELINE_STALE_MS - 1);

    expect(saved?.entries).toHaveLength(1);
    expect(tabs.create).not.toHaveBeenCalled();
  });

  it("opens loans then returns on the first read, syncing only on the first page", async () => {
    await timelineForShelf(account);

    expect(tabs.create.mock.calls.map(([options]) => options)).toEqual(
      timelineUrls().map((url) => ({ url, active: false })),
    );
    expect(scripting.executeScript.mock.calls.map(([options]) => options.args)).toEqual([
      [15_000, true],
      [15_000, false],
    ]);
    expect(tabs.remove).toHaveBeenCalledTimes(2);
    expect(listeners.created.size + listeners.updated.size).toBe(0);
  });

  it("opens only the years since the last complete capture and keeps the stale timeline when nothing is read", async () => {
    const capturedAt = Date.UTC(2025, 5, 1);
    // A later import advanced updatedAt, but browser coverage still starts at the last capture.
    const updatedAt = Date.UTC(2026, 0, 1);
    storage.set(KEY, mergeTimeline(undefined, entries("1"), updatedAt, capturedAt));

    const saved = await timelineForShelf(account, updatedAt + TIMELINE_STALE_MS);

    const visited = tabs.create.mock.calls.map(([options]) => options.url);
    expect(visited).toEqual(timelineUrls(capturedAt));
    expect(visited.every((url) => !url.includes("/all,"))).toBe(true);
    expect(saved?.entries).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns nothing when the tab cannot open and no timeline was saved", async () => {
    tabs.create.mockRejectedValue(new Error("No window"));

    expect(await timelineForShelf(account)).toBeUndefined();
  });

  it("keeps each identity's timeline apart and discards the unscoped one", async () => {
    storage.set(LEGACY_TIMELINE_KEY, mergeTimeline(undefined, entries("legacy"), 1_000));
    storage.set(KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const mine = await timelineForShelf(account, 1_000);
    tabs.create.mockRejectedValue(new Error("No window"));
    const theirs = await timelineForShelf(other, 1_000);

    expect(mine?.entries.map((entry) => entry.title.titleId)).toEqual(["1"]);
    expect(theirs).toBeUndefined();
    expect(storage.has(LEGACY_TIMELINE_KEY)).toBe(false);
  });
});

describe("finishCapture", () => {
  const stored = mergeTimeline(undefined, entries("1"), 1_000, 500);

  it("advances the capture time only when every page succeeded", () => {
    const next = finishCapture(stored, [entries("2"), []], 2_000, 3_000);

    expect(next?.capturedAt).toBe(2_000);
    expect(next?.updatedAt).toBe(3_000);
    expect(next?.entries).toHaveLength(2);
  });

  it("saves a partial capture's entries but keeps the previous capture time", () => {
    const next = finishCapture(stored, [entries("2"), undefined], 2_000, 3_000);

    expect(next?.capturedAt).toBe(500);
    expect(next?.entries).toHaveLength(2);
  });

  it("writes nothing when a failed capture read nothing", () => {
    expect(finishCapture(stored, [undefined, []], 2_000, 3_000)).toBeUndefined();
    expect(finishCapture(stored, [], 2_000, 3_000)).toBeUndefined();
  });
});

describe("exportTabUrl", () => {
  it("accepts the timeline tab or a tab it opened", () => {
    expect(exportTabUrl({ id: 7, url: SHARE_URL }, 7)).toBe(SHARE_URL);
    expect(exportTabUrl({ id: 8, openerTabId: 7, pendingUrl: SHARE_URL }, 7)).toBe(SHARE_URL);
  });

  it("leaves a share link the user opened elsewhere alone", () => {
    expect(exportTabUrl({ id: 20, pendingUrl: SHARE_URL }, 7)).toBeUndefined();
    expect(exportTabUrl({ id: 21, openerTabId: 3, url: SHARE_URL }, 7)).toBeUndefined();
  });

  it("ignores links outside share.libbyapp.com and tabs without an id", () => {
    expect(exportTabUrl({ id: 7, url: "https://example.com/timeline.json" }, 7)).toBeUndefined();
    expect(exportTabUrl({ id: 7, url: "http://share.libbyapp.com/data/x.json" }, 7)).toBeUndefined();
    expect(exportTabUrl({ url: SHARE_URL }, 7)).toBeUndefined();
  });
});

describe("exportTimelineFromPage", () => {
  it("rejects when the page has no Actions control", async () => {
    document.body.replaceChildren();
    const pending = expect(exportTimelineFromPage(500)).rejects.toThrow("not found");
    await vi.advanceTimersByTimeAsync(1_000);
    await pending;
  });
});
