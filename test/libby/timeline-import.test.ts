import { describe, expect, it, vi } from "vitest";
import { parseTimelineImportInput, readTimelineFromShareUrl } from "../../src/libby/timeline-import.js";

describe("timeline share-URL and JSON import", () => {
  it("fetches and parses a share.libbyapp.com export URL", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        version: 1,
        timeline: [
          { title: { titleId: "7", text: "Dune" }, author: "Frank Herbert", timestamp: 100, activity: "Returned" },
        ],
      }),
    }));

    const entries = await readTimelineFromShareUrl(
      "https://share.libbyapp.com/data/abc123/libbytimeline.json",
      fetchImpl as never,
    );
    expect(entries).toEqual([
      { title: { titleId: "7", text: "Dune" }, author: "Frank Herbert", timestamp: 100, activity: "Returned" },
    ]);
  });

  it("rejects non-Libby URLs and never leaks share URLs in HTTP errors", async () => {
    await expect(readTimelineFromShareUrl("https://example.com/timeline.json")).rejects.toThrow(
      "https://share.libbyapp.com/",
    );

    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404 }));
    let caught: unknown;
    try {
      await readTimelineFromShareUrl("https://share.libbyapp.com/data/secret-id/timeline.json", fetchImpl as never);
    } catch (error) {
      caught = error;
    }
    expect((caught as Error).message).toContain("HTTP 404");
    expect((caught as Error).message).not.toContain("secret-id");
  });

  it("accepts a local JSON export payload directly", async () => {
    const entries = await parseTimelineImportInput({
      version: 1,
      timeline: [{ title: { titleId: "9", text: "Circe" }, timestamp: 200, activity: "Borrowed" }],
    });
    expect(entries).toEqual([{ title: { titleId: "9", text: "Circe" }, timestamp: 200, activity: "Borrowed" }]);
  });
});
