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

const { TIMELINE_STALE_MS, timelineForShelf } = await import("../../extension/src/libby-timeline.ts");
const { TIMELINE_KEY, TIMELINE_URL } = await import("../../extension/src/timeline-messages.ts");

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

  it("returns nothing when the tab cannot open and no timeline was saved", async () => {
    tabs.create.mockRejectedValue(new Error("No window"));

    expect(await timelineForShelf()).toBeUndefined();
  });
});
