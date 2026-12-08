import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeTimeline } from "../../src/libby/libby-timeline.ts";

const storage = new Map();
const changeListeners = new Set();
const tabs = { create: vi.fn(), update: vi.fn(async () => undefined), remove: vi.fn(async () => undefined) };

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
const { TIMELINE_KEY, TIMELINE_POST_SOURCE } = await import("../../extension/src/timeline-messages.ts");
const { timelineUrls } = await import("../../src/libby/libby-timeline.ts");
const [LOANS_URL, RETURNS_URL] = timelineUrls();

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
  tabs.update.mockClear();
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

    // Loans were saved and went quiet, so the same tab moves on to returns.
    expect(tabs.create).toHaveBeenCalledWith({ url: LOANS_URL, active: false });
    expect(tabs.update).toHaveBeenCalledWith(7, { url: RETURNS_URL });
    expect(tabs.remove).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(tabs.remove).toHaveBeenCalledWith(7);
    expect((await pending)?.entries).toHaveLength(2);
    expect(changeListeners.size).toBe(0);
  });

  it("refreshes a stale timeline from the years since its update, then keeps it when nothing arrives", async () => {
    const updatedAt = Date.UTC(2025, 5, 1);
    const now = Date.UTC(2026, 0, 2);
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), updatedAt));
    tabs.create.mockResolvedValue({ id: 9 });

    const pending = timelineForShelf(now);
    await vi.advanceTimersByTimeAsync(4 * 15_000);

    expect((await pending)?.entries).toHaveLength(1);
    const visited = [tabs.create.mock.calls[0][0].url, ...tabs.update.mock.calls.map(([, change]) => change.url)];
    expect(visited).toEqual(timelineUrls(updatedAt));
    expect(visited.every((url) => !url.includes("/all,"))).toBe(true);
    expect(tabs.remove).toHaveBeenCalledWith(9);
    expect(changeListeners.size).toBe(0);
  });

  it("shares one capture between concurrent Shelf reads", async () => {
    tabs.create.mockResolvedValue({ id: 5 });

    const first = timelineForShelf();
    const second = timelineForShelf();
    await vi.advanceTimersByTimeAsync(2 * 15_000);
    await Promise.all([first, second]);

    expect(tabs.create).toHaveBeenCalledTimes(1);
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
