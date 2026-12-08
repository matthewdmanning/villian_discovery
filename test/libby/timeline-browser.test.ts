// Libby's Timeline page and share.libbyapp.com have no authoritative documentation, so the browser export is not
// faked here; test/libby/timeline-export.live.test.mjs runs it against a signed-in Libby session.
import { describe, expect, it } from "vitest";
import { DATA_EXPORT_LABEL, SYNC_TIMELINE_LABEL } from "../../src/libby/timeline-browser.js";

describe("browser timeline export labels", () => {
  it("matches the Data export labels public sources report", () => {
    expect(DATA_EXPORT_LABEL.test("Data")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Data (json)")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Data (JSON)")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Spreadsheet")).toBe(false);
  });

  it("matches the sync label without matching the export control", () => {
    expect(SYNC_TIMELINE_LABEL.test("Sync timeline")).toBe(true);
    expect(SYNC_TIMELINE_LABEL.test("Export Timeline")).toBe(false);
  });
});
