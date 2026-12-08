// share.libbyapp.com has no authoritative documentation, so its responses are not faked here;
// test/libby/timeline-export.live.test.mjs reads a real share URL when one is given.
import { describe, expect, it, vi } from "vitest";
import { parseTimelineImportInput, readTimelineFromShareUrl } from "../../src/libby/timeline-import.js";

describe("timeline share-URL and JSON import", () => {
  it("rejects URLs outside share.libbyapp.com before requesting them", async () => {
    const fetchImpl = vi.fn();
    await expect(readTimelineFromShareUrl("https://example.com/timeline.json", fetchImpl as never)).rejects.toThrow(
      "https://share.libbyapp.com/",
    );
    await expect(readTimelineFromShareUrl("not a url", fetchImpl as never)).rejects.toThrow("valid");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts a local JSON export payload directly", async () => {
    const entries = await parseTimelineImportInput({
      version: 1,
      timeline: [{ title: { titleId: "9", text: "Circe" }, timestamp: 200, activity: "Borrowed" }],
    });
    expect(entries).toEqual([{ title: { titleId: "9", text: "Circe" }, timestamp: 200, activity: "Borrowed" }]);
  });

  it("asks for a URL or an export when given neither", async () => {
    await expect(parseTimelineImportInput({})).rejects.toThrow("Provide a Libby timeline export URL");
  });
});
