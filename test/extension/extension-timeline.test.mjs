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
  onCreated: listenerSet(listeners.created),
  onUpdated: listenerSet(listeners.updated),
};
const scripting = { executeScript: vi.fn() };
const fetchMock = vi.fn();

vi.stubGlobal("chrome", {
  storage: {
    local: {
      get: async (key) => ({ [key]: storage.get(key) }),
      set: async (values) => {
        for (const [key, value] of Object.entries(values)) storage.set(key, value);
      },
    },
  },
  tabs,
  scripting,
});
vi.stubGlobal("fetch", fetchMock);

const { TIMELINE_KEY, TIMELINE_STALE_MS, exportTabUrl, exportTimelineFromPage, timelineForShelf } = await import(
  "../../extension/src/timeline-store.ts"
);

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
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const saved = await timelineForShelf(1_000 + TIMELINE_STALE_MS - 1);

    expect(saved?.entries).toHaveLength(1);
    expect(tabs.create).not.toHaveBeenCalled();
  });

  it("opens loans then returns on the first read, syncing only on the first page", async () => {
    await timelineForShelf();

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

  it("opens only the years since the previous update and keeps the stale timeline when nothing is read", async () => {
    const updatedAt = Date.UTC(2025, 5, 1);
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), updatedAt));

    const saved = await timelineForShelf(updatedAt + TIMELINE_STALE_MS);

    const visited = tabs.create.mock.calls.map(([options]) => options.url);
    expect(visited).toEqual(timelineUrls(updatedAt));
    expect(visited.every((url) => !url.includes("/all,"))).toBe(true);
    expect(saved?.entries).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns nothing when the tab cannot open and no timeline was saved", async () => {
    tabs.create.mockRejectedValue(new Error("No window"));

    expect(await timelineForShelf()).toBeUndefined();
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
