import { describe, expect, it } from "vitest";
import {
  countStatus,
  filterByChip,
  keyRows,
  reportFileName,
  reportJson,
} from "../../ui/src/features/search/results-model.ts";

const rows = [
  { input: "Piranesi by Susanna Clarke", status: "borrowed", library: "nypl" },
  { input: "Dune - Frank Herbert", status: "held", library: "nypl" },
  { input: "Project Hail Mary by Andy Weir", status: "would-hold", library: "bpl" },
  { input: "isbn:9780593135204", status: "would-borrow", library: "bpl" },
  { input: "Unknown Book", status: "skipped", message: "Not available at your libraries" },
];

describe("results model", () => {
  it("counts rows per status for the summary", () => {
    expect(countStatus(rows, "held")).toBe(1);
    expect(countStatus(rows, "skipped")).toBe(1);
    expect(countStatus(rows, "error")).toBe(0);
  });

  it("shows every row for the all chip", () => {
    expect(filterByChip(rows, "all")).toHaveLength(5);
  });

  it("includes a preview run's would-borrow and would-hold rows under the borrowed and held chips", () => {
    expect(filterByChip(rows, "borrowed").map((r) => r.status)).toEqual(["borrowed", "would-borrow"]);
    expect(filterByChip(rows, "held").map((r) => r.status)).toEqual(["held", "would-hold"]);
    expect(filterByChip(rows, "skipped").map((r) => r.input)).toEqual(["Unknown Book"]);
  });

  it("keys the same book in two libraries apart", () => {
    const dune = { input: "Dune - Frank Herbert", status: "held" };
    const keys = keyRows([
      { ...dune, library: "nypl" },
      { ...dune, library: "bpl" },
    ]).map((r) => r.key);
    expect(new Set(keys).size).toBe(2);
  });

  it("names the exported report after the configured file, or libby-report.json", () => {
    expect(reportFileName("reports/2026/plan.json")).toBe("plan.json");
    expect(reportFileName(undefined)).toBe("libby-report.json");
    expect(reportFileName("")).toBe("libby-report.json");
  });

  it("exports the rows as indented JSON", () => {
    expect(JSON.parse(reportJson(rows))).toEqual(rows);
    expect(reportJson(rows.slice(4))).toContain('\n  {\n    "input": "Unknown Book"');
  });
});
