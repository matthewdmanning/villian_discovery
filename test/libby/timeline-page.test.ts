// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readTimelineStorage, timelineFromTexts } from "../../src/libby/timeline-page.js";

const entry = (titleId: string, timestamp: number) => ({
  title: { titleId, text: `Title ${titleId}` },
  timestamp,
  activity: "Borrowed",
});

/** A request that settles on a later tick, as IndexedDB requests do. */
function request<T>(result: T, fail = false) {
  const pending = {
    result,
    transaction: { abort: vi.fn() },
    onsuccess: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onupgradeneeded: null as (() => void) | null,
  };
  setTimeout(() => (fail ? pending.onerror?.() : pending.onsuccess?.()));
  return pending;
}

/** A fake IndexedDB holding `stores` per database name; `broken` databases fail to open. */
function fakeIndexedDb(databases: Record<string, Record<string, unknown[]>>, broken: string[] = []) {
  const closed: string[] = [];
  return {
    closed,
    databases: async () => [...Object.keys(databases), ...broken].map((name) => ({ name })),
    open: (name: string) => {
      const stores = databases[name] ?? {};
      return request(
        {
          objectStoreNames: Object.keys(stores),
          transaction: (store: string) => ({ objectStore: () => ({ getAll: () => request(stores[store] ?? []) }) }),
          close: () => closed.push(name),
        },
        broken.includes(name),
      );
    },
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("readTimelineStorage", () => {
  it("collects timeline-shaped values from localStorage and every IndexedDB store", async () => {
    localStorage.setItem("dewey:timeline", JSON.stringify({ timeline: [entry("1", 1)] }));
    localStorage.setItem("dewey:sentry.identity", "token-without-timeline-fields");
    const indexedDB = fakeIndexedDb({ libby: { activity: [entry("2", 2), { other: true }], empty: [] } }, ["gone"]);
    vi.stubGlobal("indexedDB", indexedDB);

    const texts = await readTimelineStorage();

    expect(timelineFromTexts(texts).map((item) => item.title.titleId)).toEqual(["1", "2"]);
    expect(texts.some((text) => text.includes("token-without"))).toBe(false);
    expect(indexedDB.closed).toEqual(["libby"]);
  });

  it("stops keeping text past the size limit", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDb({}));
    localStorage.setItem("a", JSON.stringify([entry("1", 1)]));
    localStorage.setItem("b", JSON.stringify([entry("2", 2), entry("3", 3)]));

    const texts = await readTimelineStorage(JSON.stringify([entry("1", 1)]).length + 10);

    expect(texts).toHaveLength(1);
  });

  it("reads localStorage alone when IndexedDB cannot list databases", async () => {
    vi.stubGlobal("indexedDB", { open: vi.fn() });
    localStorage.setItem("a", JSON.stringify([entry("4", 4)]));

    expect(timelineFromTexts(await readTimelineStorage()).map((item) => item.title.titleId)).toEqual(["4"]);
  });
});

describe("timelineFromTexts", () => {
  it("skips text that is not JSON or holds no timeline", () => {
    const texts = ['{"titleId": "1", "timestamp": broken', JSON.stringify({ titleId: "1", timestamp: 1 })];
    expect(timelineFromTexts(texts)).toEqual([]);
  });
});
