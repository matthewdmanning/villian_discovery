import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTimelineFileCache, timelineAccountScope } from "../../src/libby/timeline-store.js";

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
});
