import { describe, expect, it } from "vitest";
import { fetchAllPages } from "../../src/shared/pagination.js";

describe("fetchAllPages", () => {
  it("follows next links by query and stops on an empty page", async () => {
    const pages: Record<string, { next: string | null; results: number[] }> = {
      "0": { next: "https://api.fable.co/x?limit=2&offset=2", results: [1, 2] },
      "2": { next: "https://api.fable.co/x?limit=2&offset=4", results: [] },
    };
    const all = await fetchAllPages({ limit: 2, offset: 0 }, async (query) => pages[String(query.offset)]!);
    expect(all).toEqual([1, 2]);
  });
});
