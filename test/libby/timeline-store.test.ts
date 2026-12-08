import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createTimelineFileCache,
  createTimelineStore,
  timelineAccountScope,
  timelineForShelf,
} from "../../src/libby/timeline-store.js";

describe("local timeline cache", () => {
  it("survives recreating the store and isolates accounts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "timeline-cache-"));
    try {
      const path = join(dir, "timeline.json");
      const scope = timelineAccountScope("fake-account");
      const first = createTimelineFileCache(path, scope);
      const entries = [{ title: { titleId: "1", text: "Example" }, timestamp: 100, activity: "Returned" }];
      await first.merge(entries, 200);
      const restarted = createTimelineFileCache(path, scope);
      expect(await restarted.read()).toEqual({ version: 1, updatedAt: 200, entries });
      await expect(createTimelineFileCache(path, timelineAccountScope("other-account")).read()).rejects.toThrow(
        "another account",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("returns cached data before a slow browser refresh", async () => {
    const dir = await mkdtemp(join(tmpdir(), "timeline-cache-"));
    try {
      const cache = createTimelineFileCache(join(dir, "timeline.json"), timelineAccountScope("fake-account"));
      const cached = await cache.merge(
        [{ title: { titleId: "1", text: "Example" }, timestamp: 100, activity: "Returned" }],
        200,
      );
      const capture = vi.fn(() => new Promise<never>(() => {}));
      expect(await timelineForShelf(createTimelineStore(cache, { capture }), 4_000_000)).toEqual(cached);
      // The cache was written without a complete capture, so the refresh exports every year.
      await vi.waitFor(() => expect(capture).toHaveBeenCalledWith(undefined));
      expect(capture).toHaveBeenCalledOnce();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads the whole timeline when nothing is cached", async () => {
    const dir = await mkdtemp(join(tmpdir(), "timeline-cache-"));
    try {
      const cache = createTimelineFileCache(join(dir, "timeline.json"), timelineAccountScope("fake-account"));
      const entries = [{ title: { titleId: "1", text: "Example" }, timestamp: 100, activity: "Returned" }];
      const capture = vi.fn(async () => entries);

      expect((await timelineForShelf(createTimelineStore(cache, { capture })))?.entries).toEqual(entries);
      expect(capture).toHaveBeenCalledWith(undefined);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refreshes from the last complete capture, not from an import", async () => {
    const dir = await mkdtemp(join(tmpdir(), "timeline-cache-"));
    try {
      const cache = createTimelineFileCache(join(dir, "timeline.json"), timelineAccountScope("fake-account"));
      const entry = { title: { titleId: "1", text: "Example" }, timestamp: 100, activity: "Returned" };
      // An import into an empty cache must not count as a capture, or the all-years backfill would be skipped.
      await cache.merge([entry], 200);
      const capture = vi.fn(async () => [entry]);
      const store = createTimelineStore(cache, { capture });

      const refreshed = await store.refresh();
      expect(capture).toHaveBeenLastCalledWith(undefined);
      expect(refreshed.capturedAt).toEqual(expect.any(Number));

      await cache.merge([entry], 300);
      expect((await cache.read())?.capturedAt).toBe(refreshed.capturedAt);
      await store.refresh();
      expect(capture).toHaveBeenLastCalledWith(refreshed.capturedAt);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps the last complete capture when a refresh fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), "timeline-cache-"));
    try {
      const cache = createTimelineFileCache(join(dir, "timeline.json"), timelineAccountScope("fake-account"));
      const entry = { title: { titleId: "1", text: "Example" }, timestamp: 100, activity: "Returned" };
      await cache.merge([entry], 200, 150);
      const store = createTimelineStore(cache, { capture: async () => Promise.reject(new Error("export failed")) });

      await expect(store.refresh()).rejects.toThrow("export failed");
      expect(await cache.read()).toMatchObject({ updatedAt: 200, capturedAt: 150 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
