import { describe, expect, it } from "vitest";
import { readReturnedRows } from "../../src/libby/shelf-returned.js";

/** One entry in the shape of Libby's timeline export. */
const exported = (titleId: string, text: string, timestamp: number, extra: Record<string, unknown> = {}) => ({
  title: { text, url: "https://example.test/t", titleId },
  timestamp,
  activity: "Returned",
  ...extra,
});

const read = (response: unknown) => readReturnedRows({ timelineLoans: async () => response } as never);

describe("readReturnedRows", () => {
  it("reads titles and authors from timeline export entries", async () => {
    const rows = await read({
      version: 1,
      timeline: [
        exported("e1", "Exported Audio", 1, {
          author: "Some Author",
          cover: { contentType: "image/jpeg", url: "https://example.test/c.jpg" },
          library: { text: "Library", key: "lib" },
        }),
      ],
    });

    expect(rows).toEqual({ status: "available", rows: [{ id: "e1", title: "Exported Audio", author: "Some Author" }] });
  });

  it("keeps the newest return of each title and skips other activity", async () => {
    const rows = await read({
      timeline: [
        exported("222", "Piranesi (earlier loan)", 1),
        exported("hold", "Held", 3, { activity: "Placed on hold" }),
        exported("333", "Borrowed title", 4, { activity: "Borrowed" }),
        exported("222", "Piranesi", 2),
      ],
    });

    expect(rows).toEqual({
      status: "available",
      rows: [
        { id: "333", title: "Borrowed title" },
        { id: "222", title: "Piranesi" },
      ],
    });
  });

  it("reports a response without a loan list instead of showing no returns", async () => {
    expect(await read({ result: "unexpected" })).toEqual({
      status: "unavailable",
      reason: "Could not read Libby's loan timeline: Libby's timeline had no loan list",
    });
  });

  it("reports a timeline that cannot be read", async () => {
    const rows = await readReturnedRows({ timelineLoans: async () => Promise.reject(new Error("HTTP 503")) } as never);

    expect(rows).toEqual({ status: "unavailable", reason: "Could not read Libby's loan timeline: HTTP 503" });
  });
});
