import { describe, expect, it } from "vitest";
import { formatAwardEntry } from "../../src/awards/award-report.js";

describe("award report", () => {
  it("shows the stage labels, or Listed with the rank for a list", () => {
    const award = { id: "233", name: "Quill Award", aliases: [] };
    expect(
      formatAwardEntry({
        source: "librarything",
        award,
        workId: "144",
        stages: [{ stage: "winner", label: "Winner" }],
        category: "General Fiction",
        year: 2005,
        isbns: [],
      }),
    ).toBe("Quill Award 2005 — Winner [General Fiction] librarything work 144");
    expect(formatAwardEntry({ source: "librarything", award, workId: "110", stages: [], rank: "55", isbns: [] })).toBe(
      "Quill Award — Listed #55 librarything work 110",
    );
  });
});
