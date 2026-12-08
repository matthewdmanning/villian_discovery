import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeTimeline } from "../../src/libby/libby-timeline.ts";

const storage = new Map();
const changeListeners = new Set();
const tabs = { create: vi.fn(), remove: vi.fn(async () => undefined) };

vi.stubGlobal("chrome", {
  storage: {
    local: {
      get: async (key) => ({ [key]: storage.get(key) }),
      set: async (values) => {
        for (const [key, value] of Object.entries(values)) storage.set(key, value);
      },
    },
    onChanged: {
      addListener: (listener) => changeListeners.add(listener),
      removeListener: (listener) => changeListeners.delete(listener),
    },
  },
  tabs,
});

const { TIMELINE_STALE_MS, timelineForShelf } = await import("../../extension/src/timeline-store.ts");
const { TIMELINE_KEY, TIMELINE_POST_SOURCE, TIMELINE_URL } = await import("../../extension/src/timeline-messages.ts");

const entries = (...ids) =>
  ids.map((titleId, index) => ({
    title: { text: `Title ${titleId}`, titleId },
    timestamp: index + 1,
    activity: "Returned",
  }));

beforeEach(() => {
  vi.useFakeTimers();
  storage.clear();
  changeListeners.clear();
  tabs.create.mockReset();
  tabs.remove.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("timelineForShelf", () => {
  it("uses a fresh saved timeline without opening Libby", async () => {
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const saved = await timelineForShelf(1_000 + TIMELINE_STALE_MS - 1);

    expect(saved?.entries).toHaveLength(1);
    expect(tabs.create).not.toHaveBeenCalled();
  });

  it("captures on first run through a background timeline tab, then closes it", async () => {
    tabs.create.mockImplementation(async () => {
      // The service worker merges what the page delivers, which fires a storage change.
      setTimeout(() => {
        storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1", "2")));
        for (const listener of changeListeners) listener({ [TIMELINE_KEY]: {} }, "local");
      }, 500);
      return { id: 7 };
    });

    const pending = timelineForShelf();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(tabs.create).toHaveBeenCalledWith({ url: TIMELINE_URL, active: false });
    expect(tabs.remove).toHaveBeenCalledWith(7);
    expect((await pending)?.entries).toHaveLength(2);
    expect(changeListeners.size).toBe(0);
  });

  it("gives up after a timeout, closes the tab and keeps the stale timeline", async () => {
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));
    tabs.create.mockResolvedValue({ id: 9 });

    const pending = timelineForShelf(1_000 + TIMELINE_STALE_MS);
    await vi.advanceTimersByTimeAsync(25_000);

    expect((await pending)?.entries).toHaveLength(1);
    expect(tabs.remove).toHaveBeenCalledWith(9);
  });

  it("does not reopen Libby on every read after a capture saved nothing", async () => {
    tabs.create.mockResolvedValue({ id: 3 });

    const first = timelineForShelf(1_000);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await first).toBeUndefined();

    expect(await timelineForShelf(1_000 + TIMELINE_STALE_MS - 1)).toBeUndefined();
    expect(tabs.create).toHaveBeenCalledTimes(1);

    const retry = timelineForShelf(1_000 + TIMELINE_STALE_MS);
    await vi.advanceTimersByTimeAsync(25_000);
    await retry;
    expect(tabs.create).toHaveBeenCalledTimes(2);
  });

  it("returns nothing when the tab cannot open and no timeline was saved", async () => {
    tabs.create.mockRejectedValue(new Error("No window"));

    expect(await timelineForShelf()).toBeUndefined();
  });
});

describe("timeline capture script", () => {
  it("tags its posts with the source the relay accepts", () => {
    // The page-world script is plain JavaScript and cannot import the shared constant.
    const script = readFileSync(new URL("../../extension/public/timeline-capture.js", import.meta.url), "utf8");
    expect(script).toContain(`const SOURCE = "${TIMELINE_POST_SOURCE}";`);
  });
});
