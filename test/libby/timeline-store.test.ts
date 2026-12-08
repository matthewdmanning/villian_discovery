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
      // The refresh asks only for activity since the cached timeline's last update.
      await vi.waitFor(() => expect(capture).toHaveBeenCalledWith(200));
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
});
