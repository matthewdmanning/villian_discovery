// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeTimeline } from "../../src/libby/libby-timeline.ts";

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

const { TIMELINE_KEY, TIMELINE_STALE_MS, exportTimelineFromPage, timelineForShelf } = await import(
  "../../extension/src/timeline-store.ts"
);
const { timelineUrls } = await import("../../src/libby/libby-timeline.ts");
const [LOANS_URL, RETURNS_URL] = timelineUrls();

const entries = (...ids) =>
  ids.map((titleId, index) => ({
    title: { text: `Title ${titleId}`, titleId },
    timestamp: index + 1,
    activity: "Returned",
  }));
const exportResponse = (...ids) => ({ ok: true, json: async () => ({ version: 1, timeline: entries(...ids) }) });

beforeEach(() => {
  vi.useFakeTimers();
  storage.clear();
  listeners.created.clear();
  listeners.updated.clear();
  tabs.create.mockReset().mockResolvedValue({ id: 7 });
  tabs.remove.mockClear();
  scripting.executeScript.mockReset();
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

  it("syncs, exports loans then returns from their Timeline pages and closes each tab", async () => {
    scripting.executeScript.mockResolvedValue([{ result: SHARE_URL }]);
    fetchMock.mockResolvedValueOnce(exportResponse("1", "2")).mockResolvedValueOnce(exportResponse("3"));

    const saved = await timelineForShelf();

    expect(tabs.create.mock.calls.map(([options]) => options)).toEqual([
      { url: LOANS_URL, active: false },
      { url: RETURNS_URL, active: false },
    ]);
    // Only the first page syncs the timeline.
    expect(scripting.executeScript.mock.calls.map(([options]) => options.args)).toEqual([
      [15_000, true],
      [15_000, false],
    ]);
    expect(fetchMock).toHaveBeenCalledWith(SHARE_URL);
    expect(saved?.entries.map((item) => item.title.titleId).sort()).toEqual(["1", "2", "3"]);
    expect(tabs.remove).toHaveBeenCalledTimes(2);
    expect(listeners.created.size + listeners.updated.size).toBe(0);
  });

  it("refreshes a stale timeline from the years since its update only", async () => {
    const updatedAt = Date.UTC(2025, 5, 1);
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), updatedAt));
    scripting.executeScript.mockResolvedValue([{ result: SHARE_URL }]);
    fetchMock.mockImplementation(async () => exportResponse("2"));

    const saved = await timelineForShelf(updatedAt + TIMELINE_STALE_MS);

    const visited = tabs.create.mock.calls.map(([options]) => options.url);
    expect(visited).toEqual(timelineUrls(updatedAt));
    expect(visited.every((url) => !url.includes("/all,"))).toBe(true);
    expect(saved?.entries.map((item) => item.title.titleId).sort()).toEqual(["1", "2"]);
  });

  it("reads the export from the tab it opens and closes that tab too", async () => {
    scripting.executeScript.mockImplementation(async () => {
      for (const listener of listeners.created) listener({ id: 8, openerTabId: 7, pendingUrl: SHARE_URL });
      return [{ result: undefined }];
    });
    fetchMock.mockResolvedValue(exportResponse("1"));

    expect((await timelineForShelf())?.entries).toHaveLength(1);
    expect(tabs.remove).toHaveBeenCalledWith(7);
    expect(tabs.remove).toHaveBeenCalledWith(8);
  });

  it("leaves a share link the user opens in another tab alone", async () => {
    scripting.executeScript.mockImplementation(async () => {
      // The user opens their own export elsewhere while the capture runs; then the capture's export tab opens.
      for (const listener of listeners.created) listener({ id: 20, pendingUrl: `${SHARE_URL}?mine` });
      for (const listener of listeners.created) listener({ id: 8, openerTabId: 7, pendingUrl: SHARE_URL });
      return [{ result: undefined }];
    });
    fetchMock.mockResolvedValue(exportResponse("1"));

    await timelineForShelf();

    expect(fetchMock).not.toHaveBeenCalledWith(`${SHARE_URL}?mine`);
    expect(fetchMock).toHaveBeenCalledWith(SHARE_URL);
    expect(tabs.remove).not.toHaveBeenCalledWith(20);
    expect(tabs.remove).toHaveBeenCalledWith(8);
  });

  it("ignores export links outside share.libbyapp.com", async () => {
    scripting.executeScript.mockResolvedValue([{ result: "https://example.com/timeline.json" }]);
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const pending = timelineForShelf(1_000 + TIMELINE_STALE_MS);
    await vi.advanceTimersByTimeAsync(timelineUrls(1_000).length * 35_000);

    expect((await pending)?.entries).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the stale timeline when Libby's controls are missing", async () => {
    scripting.executeScript.mockRejectedValue(new Error("Libby control not found"));
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));

    expect((await timelineForShelf(1_000 + TIMELINE_STALE_MS))?.entries).toHaveLength(1);
    expect(tabs.remove).toHaveBeenCalledWith(7);
  });

  it("returns nothing when the tab cannot open and no timeline was saved", async () => {
    tabs.create.mockRejectedValue(new Error("No window"));

    expect(await timelineForShelf()).toBeUndefined();
  });
});

describe("exportTimelineFromPage", () => {
  const button = (label, onClick) => {
    const element = document.createElement("button");
    element.textContent = label;
    element.addEventListener("click", onClick);
    document.body.append(element);
    return element;
  };

  beforeEach(() => {
    document.body.replaceChildren();
  });

  it("clicks Actions, Export Timeline, then returns the Data (json) link", async () => {
    button("Actions", () =>
      button("Export Timeline", () => {
        const link = document.createElement("a");
        link.href = SHARE_URL;
        link.textContent = "Data (json)";
        document.body.append(link);
      }),
    );

    expect(await exportTimelineFromPage(1_000)).toBe(SHARE_URL);
  });

  it("clicks the Data control when it is not a link", async () => {
    const data = vi.fn();
    button("Actions", () => button("Export Timeline", () => button("Data", data)));

    expect(await exportTimelineFromPage(1_000)).toBeUndefined();
    expect(data).toHaveBeenCalledOnce();
  });

  /**
   * Builds a Libby-like Actions control that toggles its menu, as Libby's does: clicking Actions while the menu is
   * open closes it. Choosing a menu item also closes it. `withSync` adds the Sync timeline item.
   */
  const actionsMenu = (withSync) => {
    const clicks = [];
    const menu = document.createElement("div");
    const item = (label, onClick) => {
      const element = document.createElement(label === "Data (json)" ? "a" : "button");
      element.textContent = label;
      element.addEventListener("click", () => {
        clicks.push(label);
        onClick();
      });
      return element;
    };
    const dataLink = item("Data (json)", () => {});
    dataLink.href = SHARE_URL;
    const close = () => menu.replaceChildren();
    const open = () =>
      menu.replaceChildren(
        ...(withSync ? [item("Sync timeline", close)] : []),
        item("Export Timeline", () => menu.replaceChildren(dataLink)),
      );
    document.body.append(
      item("Actions", () => (menu.childElementCount ? close() : open())),
      menu,
    );
    return clicks;
  };

  it("syncs the timeline, then reopens Actions to export", async () => {
    const clicks = actionsMenu(true);

    const pending = exportTimelineFromPage(1_000, true);
    await vi.advanceTimersByTimeAsync(2_500);

    expect(await pending).toBe(SHARE_URL);
    expect(clicks).toEqual(["Actions", "Sync timeline", "Actions", "Export Timeline"]);
  });

  it("exports from the open menu when Libby shows no sync control", async () => {
    const clicks = actionsMenu(false);

    const pending = exportTimelineFromPage(1_000, true);
    await vi.advanceTimersByTimeAsync(4_000);

    // Clicking Actions again would close the menu and lose Export Timeline.
    expect(await pending).toBe(SHARE_URL);
    expect(clicks).toEqual(["Actions", "Export Timeline"]);
  });

  it("rejects when Libby shows no Actions control", async () => {
    const pending = expect(exportTimelineFromPage(500)).rejects.toThrow("not found");
    await vi.advanceTimersByTimeAsync(1_000);
    await pending;
  });
});
