import { describe, expect, it } from "vitest";
import { readReturnedRows } from "../../src/libby/shelf-returned.js";

describe("readReturnedRows", () => {
  it("reads titles and authors from the Borrowed tag", async () => {
    const read = await readReturnedRows({
      tags: async () => ({
        tags: [
          { uuid: "fav", name: "Favorites" },
          { uuid: "borrowed", name: "🏷️ Borrowed" },
        ],
      }),
      taggings: async (tag: { uuid: string }) => {
        expect(tag.uuid).toBe("borrowed");
        return {
          tag: {
            taggings: [
              { titleId: 222, sortTitle: "Piranesi", sortAuthor: "Clarke, Susanna" },
              { titleId: "333", sortTitle: "No author" },
            ],
          },
        };
      },
    } as never);

    expect(read).toEqual({
      status: "available",
      rows: [
        { id: "222", title: "Piranesi", author: "Clarke, Susanna" },
        { id: "333", title: "No author" },
      ],
    });
  });

  it("explains how to turn on the Borrowed tag when Libby has none", async () => {
    const read = await readReturnedRows({
      tags: async () => ({ tags: [{ uuid: "fav", name: "Favorites" }] }),
    } as never);

    expect(read).toEqual({
      status: "unavailable",
      reason: "Libby has no Borrowed tag. Turn on tagging borrowed titles in Libby's settings.",
    });
  });

  it("reports a Borrowed tag that cannot be read", async () => {
    const read = await readReturnedRows({
      tags: async () => ({ tags: [{ uuid: "borrowed", name: "Borrowed" }] }),
      taggings: async () => Promise.reject(new Error("HTTP 503")),
    } as never);

    expect(read).toEqual({ status: "unavailable", reason: "Could not read Libby's Borrowed tag: HTTP 503" });
  });
});
