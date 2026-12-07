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

const { TIMELINE_KEY, TIMELINE_STALE_MS, TIMELINE_URL, exportTimelineFromPage, timelineForShelf } = await import(
  "../../extension/src/timeline-store.ts"
);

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

  it("exports the timeline through Libby's Timeline page and closes the tab", async () => {
    scripting.executeScript.mockResolvedValue([{ result: SHARE_URL }]);
    fetchMock.mockResolvedValue(exportResponse("1", "2"));

    const saved = await timelineForShelf();

    expect(tabs.create).toHaveBeenCalledWith({ url: TIMELINE_URL, active: false });
    expect(scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({ target: { tabId: 7 } }));
    expect(fetchMock).toHaveBeenCalledWith(SHARE_URL);
    expect(saved?.entries).toHaveLength(2);
    expect(tabs.remove).toHaveBeenCalledWith(7);
    expect(listeners.created.size + listeners.updated.size).toBe(0);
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

  it("ignores export links outside share.libbyapp.com", async () => {
    scripting.executeScript.mockResolvedValue([{ result: "https://example.com/timeline.json" }]);
    storage.set(TIMELINE_KEY, mergeTimeline(undefined, entries("1"), 1_000));

    const pending = timelineForShelf(1_000 + TIMELINE_STALE_MS);
    await vi.advanceTimersByTimeAsync(35_000);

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

  it("rejects when Libby shows no Actions control", async () => {
    const pending = expect(exportTimelineFromPage(500)).rejects.toThrow("not found");
    await vi.advanceTimersByTimeAsync(1_000);
    await pending;
  });
});
