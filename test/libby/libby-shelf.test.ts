import { describe, expect, it, vi } from "vitest";
import { listShelfSection, lookUpTitles, type ShelfData, type ShelfTab } from "../../src/libby/libby-shelf.js";
import { createTitleCache, type ShelfCatalog } from "../../src/libby/shelf-metadata.js";
import type { JsonObjectFile } from "../../src/shared/json-file.js";
import { returnedClient } from "../fixtures.js";

/** Use this function to read available shelf rows in assertions without weakening the unavailable-state contract. */
const itemsOf = (tab: ShelfTab) => (tab.status === "available" ? tab.items : []);

/** Use this function to open the three Shelf tabs one after another, loading each section as the screen does. */
async function openEveryTab(
  client: Parameters<typeof listShelfSection>[0],
  catalog?: Parameters<typeof listShelfSection>[2],
  logger?: Parameters<typeof listShelfSection>[3],
): Promise<ShelfData> {
  const checkedOut = await listShelfSection(client, "checkedOut", catalog, logger);
  const holds = await listShelfSection(client, "holds", catalog, logger);
  const returned = await listShelfSection(client, "returned", catalog, logger);
  return { checkedOut, holds, returned };
}

describe("listShelfSection", () => {
  it("exposes current loans and holds and does not invent returned titles", async () => {
    const shelf = await openEveryTab({
      sync: async () => ({
        cards: [{ cardId: "card-1", cardName: "Main", advantageKey: "library" }],
        loans: [{ id: "loan-1", cardId: "card-1", title: "Loan", type: { id: "audiobook" } }],
        holds: [{ id: "hold-1", cardId: "card-1", title: "Hold", holdListPosition: 3 }],
      }),
      ...returnedClient([]),
    } as never);

    expect(shelf.checkedOut).toEqual({
      status: "available",
      items: [{ id: "loan-1", cardId: "card-1", title: "Loan", cardName: "Main", mediaType: "audiobook" }],
    });
    expect(shelf.holds).toEqual({
      status: "available",
      items: [{ id: "hold-1", cardId: "card-1", title: "Hold", cardName: "Main", holdListPosition: 3 }],
    });
    expect(shelf.returned).toEqual({ status: "available", items: [] });
  });

  it("lists returned titles, leaving out current loans", async () => {
    const shelf = await openEveryTab({
      sync: async () => ({
        cards: [{ cardId: "card-1", advantageKey: "library" }],
        loans: [
          { id: "111", cardId: "card-1", title: "Still Reading" },
          { id: "333", cardId: "card-1" },
        ],
        holds: [],
      }),
      ...returnedClient([
        { titleId: "111", title: "Still Reading", author: "Ann Writer" },
        { titleId: "222", title: "Piranesi", author: "Susanna Clarke" },
        { titleId: "333", title: "Current loan without a title" },
      ]),
    } as never);

    expect(shelf.returned).toEqual({
      status: "available",
      items: [{ id: "222", title: "Piranesi", author: "Susanna Clarke" }],
    });
  });

  it("keeps loans and holds when returned titles cannot be read", async () => {
    const shelf = await openEveryTab({
      sync: async () => ({ loans: [{ id: "a", cardId: "c", title: "A" }], holds: [] }),
      ...returnedClient(new Error("HTTP 503")),
    } as never);

    expect(itemsOf(shelf.checkedOut)).toHaveLength(1);
    expect(shelf.returned.status).toBe("unavailable");
    expect(shelf.returned.status === "unavailable" && shelf.returned.reason).toContain("HTTP 503");
  });

  it("keeps one row per card and title, and warns about Libby's repeats", async () => {
    const warnings: string[] = [];
    const loan = { id: "loan-1", cardId: "card-1", title: "Loan" };
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [
            { cardId: "card-1", advantageKey: "library" },
            { cardId: "card-2", advantageKey: "library" },
          ],
          loans: [loan, { ...loan, title: "Loan again" }, { ...loan, cardId: "card-2" }],
          holds: [],
        }),
      } as never,
      undefined,
      { warn: (message: string) => warnings.push(message) },
    );
    // The same title on another card is a separate loan and stays.
    expect(itemsOf(shelf.checkedOut).map((item) => [item.cardId, item.title])).toEqual([
      ["card-1", "Loan"],
      ["card-2", "Loan"],
    ]);
    expect(warnings).toEqual(["Libby returned 1 duplicate checked-out item(s); kept the first of each: card-1:loan-1"]);
  });

  it("stays quiet when Libby sends no repeats", async () => {
    const warnings: string[] = [];
    await openEveryTab(
      { sync: async () => ({ loans: [{ id: "a", cardId: "c", title: "A" }], holds: [] }) } as never,
      undefined,
      { warn: (message: string) => warnings.push(message) },
    );
    expect(warnings).toEqual([]);
  });

  it("does not treat missing loan or hold arrays as empty shelves", async () => {
    const shelf = await openEveryTab({ sync: async () => ({}) } as never);
    const malformed = await openEveryTab({ sync: async () => ({ loans: {}, holds: "not-a-list" }) } as never);

    expect(shelf.checkedOut).toEqual({ status: "unavailable", reason: "Libby did not provide checked-out data." });
    expect(shelf.returned).toEqual({
      status: "unavailable",
      reason: "Libby did not provide checked-out data to identify returned titles.",
    });
    expect(shelf.holds).toEqual({ status: "unavailable", reason: "Libby did not provide holds data." });
    expect(malformed.checkedOut.status).toBe("unavailable");
    expect(malformed.holds.status).toBe("unavailable");
  });

  it("uses explicit narrator credits and public catalog fallback only for audiobook rows", async () => {
    const calls: string[] = [];
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [{ cardId: "card-2", cardName: "Main", advantageKey: "library-2" }],
          loans: [
            { id: "audio-2", cardId: "card-2", title: "Audio", type: { id: "audiobook" } },
            {
              id: "ebook-2",
              cardId: "card-2",
              title: "Ebook",
              type: { id: "ebook" },
              creators: [
                { name: "Book Author", role: "Author" },
                { name: "Audio-only credit", role: "Narrator" },
              ],
            },
          ],
          holds: [
            {
              id: "audio-3",
              cardId: "card-2",
              title: "Explicit Audio",
              type: { id: "audiobook" },
              creators: [{ name: "Ian Holm", role: "Narrator" }],
            },
          ],
        }),
      } as never,
      {
        getLibraryMedia: async (library: string, id: string) => {
          calls.push(`${library}:${id}`);
          return { id, title: "Audio", creators: [{ name: "Catalog Voice", role: "Narrator" }] };
        },
      } as never,
    );

    expect(itemsOf(shelf.checkedOut)).toEqual([
      {
        id: "audio-2",
        cardId: "card-2",
        title: "Audio",
        narrators: ["Catalog Voice"],
        cardName: "Main",
        mediaType: "audiobook",
      },
      {
        id: "ebook-2",
        cardId: "card-2",
        title: "Ebook",
        author: "Book Author",
        cardName: "Main",
        mediaType: "ebook",
      },
    ]);
    expect(itemsOf(shelf.holds)[0]).toMatchObject({ narrators: ["Ian Holm"] });
    expect(calls).toEqual(["library-2:audio-2"]);
  });

  it("keeps shelf data when public narrator metadata fails", async () => {
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [{ cardId: "card-3", advantageKey: "library-3" }],
          loans: [{ id: "audio-4", cardId: "card-3", title: "Audio", type: { id: "audiobook" } }],
          holds: [],
        }),
      } as never,
      { getLibraryMedia: async () => Promise.reject(new Error("catalog down")) } as never,
    );

    expect(itemsOf(shelf.checkedOut)).toEqual([
      { id: "audio-4", cardId: "card-3", title: "Audio", cardName: "card-3", mediaType: "audiobook" },
    ]);
  });

  it("resolves missing loan and hold formats and audiobook credits by verified title ID", async () => {
    const lookedUp: string[] = [];
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [{ cardId: "card", cardName: "Main", advantageKey: "library" }],
          loans: [
            { id: "audio", cardId: "card", title: "Audio" },
            { id: "ebook", cardId: "card", title: "Ebook" },
            { id: "failed", cardId: "card", title: "Failed" },
            { id: "mismatch", cardId: "card", title: "Mismatch" },
          ],
          holds: [{ id: "hold", cardId: "card", title: "Hold", type: { id: "audiobook" } }],
        }),
      } as never,
      {
        getMedia: async (id: string) => {
          lookedUp.push(id);
          if (id === "failed") throw new Error("catalog down");
          if (id === "mismatch") return { id: "other", type: { id: "audiobook" } };
          return {
            id,
            type: { id: id === "ebook" ? "ebook" : "audiobook" },
            creators: [{ name: "Verified Voice", role: "Narrator" }],
          };
        },
      } as never,
    );

    expect(lookedUp).toEqual(["audio", "ebook", "failed", "mismatch", "hold"]);
    expect(itemsOf(shelf.checkedOut)).toEqual([
      {
        id: "audio",
        cardId: "card",
        title: "Audio",
        cardName: "Main",
        mediaType: "audiobook",
        narrators: ["Verified Voice"],
      },
      { id: "ebook", cardId: "card", title: "Ebook", cardName: "Main", mediaType: "ebook" },
      { id: "failed", cardId: "card", title: "Failed", cardName: "Main" },
      { id: "mismatch", cardId: "card", title: "Mismatch", cardName: "Main" },
    ]);
    expect(itemsOf(shelf.holds)).toEqual([
      {
        id: "hold",
        cardId: "card",
        title: "Hold",
        cardName: "Main",
        mediaType: "audiobook",
        narrators: ["Verified Voice"],
      },
    ]);
  });

  it("keeps the card catalog narrator fallback when global metadata fails", async () => {
    const calls: string[] = [];
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [{ cardId: "card", advantageKey: "library" }],
          loans: [{ id: "audio", cardId: "card", title: "Audio", type: { id: "audiobook" } }],
          holds: [],
        }),
      } as never,
      {
        getMedia: async () => {
          calls.push("global");
          throw new Error("global unavailable");
        },
        getLibraryMedia: async (library: string, id: string) => {
          calls.push(`${library}:${id}`);
          return { id, creators: [{ name: "Library Voice", role: "Narrator" }] };
        },
      } as never,
    );
    expect(calls).toEqual(["global", "library:audio"]);
    expect(itemsOf(shelf.checkedOut)[0]).toMatchObject({ mediaType: "audiobook", narrators: ["Library Voice"] });
  });

  it("does not attach a narrator from conflicting ebook metadata", async () => {
    const libraryCalls: string[] = [];
    const shelf = await openEveryTab(
      {
        sync: async () => ({
          cards: [{ cardId: "card", advantageKey: "library" }],
          loans: [
            { id: "global-conflict", cardId: "card", title: "One", type: { id: "audiobook" } },
            { id: "library-conflict", cardId: "card", title: "Two", type: { id: "audiobook" } },
          ],
          holds: [],
        }),
      } as never,
      {
        getMedia: async (id: string) => {
          if (id === "library-conflict") throw new Error("global unavailable");
          return { id, type: { id: "ebook" }, creators: [{ name: "Wrong Voice", role: "Narrator" }] };
        },
        getLibraryMedia: async (_library: string, id: string) => {
          libraryCalls.push(id);
          return { id, type: { id: "ebook" }, creators: [{ name: "Wrong Voice", role: "Narrator" }] };
        },
      } as never,
    );
    expect(libraryCalls).toEqual(["library-conflict"]);
    expect(itemsOf(shelf.checkedOut).every((item) => !item.narrators)).toBe(true);
  });
});

/** Our own store contract, kept in memory. */
function memoryFile(): JsonObjectFile {
  let saved = "{}";
  return {
    read: async () => JSON.parse(saved),
    write: async (next) => {
      saved = JSON.stringify(next);
    },
  };
}

/** A `ShelfCatalog` that knows every title as an ebook and records what it was asked. */
function ebookCatalog(asked: string[]): ShelfCatalog {
  const read = async (id: string) => {
    asked.push(id);
    return { id, title: id, type: { id: "ebook" } };
  };
  return { getMedia: read, getLibraryMedia: (_library, id) => read(id) };
}

describe("returned section", () => {
  it("returns rows without asking the catalog", async () => {
    const asked: string[] = [];
    const tab = await listShelfSection(
      { sync: async () => ({ loans: [] }), ...returnedClient([{ titleId: "1", title: "One" }]) } as never,
      "returned",
      ebookCatalog(asked),
    );

    expect(tab).toEqual({ status: "available", items: [{ id: "1", title: "One" }] });
    expect(asked).toEqual([]);
  });
});

describe("title cache", () => {
  it("asks the catalog once for a title, also after a restart", async () => {
    const asked: string[] = [];
    const file = memoryFile();
    const quiet = { warn: () => {} };
    await lookUpTitles(["7"], createTitleCache(ebookCatalog(asked), file, quiet));

    const again = await lookUpTitles(["7"], createTitleCache(ebookCatalog(asked), file, quiet));

    expect(again).toEqual({ "7": { mediaType: "ebook", narrators: [] } });
    expect(asked).toEqual(["7"]);
  });

  it("tries a failed lookup again", async () => {
    const asked: string[] = [];
    const down: ShelfCatalog = {
      getMedia: async () => Promise.reject(new Error("catalog down")),
      getLibraryMedia: async () => Promise.reject(new Error("catalog down")),
    };
    const file = memoryFile();
    const quiet = { warn: () => {} };
    await lookUpTitles(["7"], createTitleCache(down, file, quiet));

    await lookUpTitles(["7"], createTitleCache(ebookCatalog(asked), file, quiet));

    expect(asked).toEqual(["7"]);
  });
});

describe("lookUpTitles", () => {
  it("resolves format and narrators by title ID, and neither without a matching record", async () => {
    const lookedUp: string[] = [];

    const found = await lookUpTitles(["audio", "ebook", "missing", "failed", "mismatch"], {
      getMedia: async (id: string) => {
        lookedUp.push(id);
        if (id === "failed") throw new Error("catalog down");
        if (id === "mismatch") return { id: "different", type: { id: "audiobook" } };
        if (id === "missing") return { id };
        return {
          id,
          type: { id: id === "audio" ? "audiobook" : "ebook" },
          creators: [{ name: "Actual Voice", role: "Narrator" }],
        };
      },
    } as never);

    expect(lookedUp).toEqual(["audio", "ebook", "missing", "failed", "mismatch"]);
    expect(found).toEqual({
      audio: { mediaType: "audiobook", narrators: ["Actual Voice"] },
      ebook: { mediaType: "ebook", narrators: [] },
      missing: { narrators: [] },
      failed: { narrators: [] },
      mismatch: { narrators: [] },
    });
  });

  it("stops slow lookups at the deadline and still answers for every title", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const calls: string[] = [];
    try {
      const pending = lookUpTitles(["1", "2", "3", "4", "5"], {
        getMedia: (id: string, signal: AbortSignal) => {
          calls.push(id);
          return new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true });
          });
        },
      } as never);
      await vi.waitFor(() => expect(calls).toHaveLength(4));
      controller.abort();

      expect(await pending).toEqual({
        "1": { narrators: [] },
        "2": { narrators: [] },
        "3": { narrators: [] },
        "4": { narrators: [] },
        "5": { narrators: [] },
      });
      expect(calls).toHaveLength(4);
    } finally {
      timeout.mockRestore();
    }
  });
});
