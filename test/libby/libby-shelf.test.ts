import { describe, expect, it, vi } from "vitest";
import { listShelf, type ShelfTab } from "../../src/libby/libby-shelf.js";

/** Use this function to read available shelf rows in assertions without weakening the unavailable-state contract. */
const itemsOf = (tab: ShelfTab) => (tab.status === "available" ? tab.items : []);

describe("listShelf", () => {
  it("exposes current loans and holds and does not invent returned titles", async () => {
    const shelf = await listShelf({
      sync: async () => ({
        cards: [{ cardId: "card-1", cardName: "Main", advantageKey: "library" }],
        loans: [{ id: "loan-1", cardId: "card-1", title: "Loan", type: { id: "audiobook" } }],
        holds: [{ id: "hold-1", cardId: "card-1", title: "Hold", holdListPosition: 3 }],
      }),
      timelineLoans: async () => ({ timeline: [] }),
    } as never);

    expect(shelf.checkedOut).toEqual({
      status: "available",
      items: [{ id: "loan-1", cardId: "card-1", title: "Loan", cardName: "Main", mediaType: "audiobook" }],
    });
    expect(shelf.holds).toEqual({
      status: "available",
      items: [{ id: "hold-1", cardId: "card-1", title: "Hold", cardName: "Main", holdListPosition: 3 }],
    });
    expect(shelf.returned).toEqual({
      status: "available",
      items: [],
    });
  });

  it("lists returned titles from the loan timeline, leaving out current loans", async () => {
    const shelf = await listShelf({
      sync: async () => ({
        cards: [{ cardId: "card-1", advantageKey: "library" }],
        loans: [
          { id: "111", cardId: "card-1", title: "Still Reading" },
          { id: "333", cardId: "card-1" },
        ],
        holds: [],
      }),
      timelineLoans: async () => ({
        timeline: [
          { titleId: "111", sortTitle: "Still Reading", sortAuthor: "Writer, Ann" },
          { titleId: 222, sortTitle: "Piranesi", sortAuthor: "Clarke, Susanna" },
          { titleId: "333", sortTitle: "Current loan without a title" },
          { titleId: "222", sortTitle: "Piranesi duplicate", sortAuthor: "Clarke, Susanna" },
        ],
      }),
    } as never);

    expect(shelf.returned).toEqual({
      status: "available",
      items: [{ id: "222", title: "Piranesi", author: "Clarke, Susanna" }],
    });
  });

  it("keeps loans and holds when the loan timeline cannot be read", async () => {
    const shelf = await listShelf({
      sync: async () => ({ loans: [{ id: "a", cardId: "c", title: "A" }], holds: [] }),
      timelineLoans: async () => Promise.reject(new Error("HTTP 503")),
    } as never);

    expect(itemsOf(shelf.checkedOut)).toHaveLength(1);
    expect(shelf.returned).toEqual({
      status: "unavailable",
      reason: "Could not read Libby's loan timeline: HTTP 503",
    });
  });

  it("keeps one row per card and title, and warns about Libby's repeats", async () => {
    const warnings: string[] = [];
    const loan = { id: "loan-1", cardId: "card-1", title: "Loan" };
    const shelf = await listShelf(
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
    await listShelf(
      { sync: async () => ({ loans: [{ id: "a", cardId: "c", title: "A" }], holds: [] }) } as never,
      undefined,
      { warn: (message: string) => warnings.push(message) },
    );
    expect(warnings).toEqual([]);
  });

  it("does not treat missing loan or hold arrays as empty shelves", async () => {
    const shelf = await listShelf({ sync: async () => ({}) } as never);
    const malformed = await listShelf({ sync: async () => ({ loans: {}, holds: "not-a-list" }) } as never);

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
    const shelf = await listShelf(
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
    const shelf = await listShelf(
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
    const shelf = await listShelf(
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
        tags: async () => ({ tags: [] }),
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
    const shelf = await listShelf(
      {
        sync: async () => ({
          cards: [{ cardId: "card", advantageKey: "library" }],
          loans: [{ id: "audio", cardId: "card", title: "Audio", type: { id: "audiobook" } }],
          holds: [],
        }),
        tags: async () => ({ tags: [] }),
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
    const shelf = await listShelf(
      {
        sync: async () => ({
          cards: [{ cardId: "card", advantageKey: "library" }],
          loans: [
            { id: "global-conflict", cardId: "card", title: "One", type: { id: "audiobook" } },
            { id: "library-conflict", cardId: "card", title: "Two", type: { id: "audiobook" } },
          ],
          holds: [],
        }),
        tags: async () => ({ tags: [] }),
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

  it("uses timeline metadata and borrowing-library metadata for returned formats and narrators", async () => {
    const libraryLookups: string[] = [];
    const shelf = await listShelf(
      {
        sync: async () => ({
          cards: [{ cardId: "card", cardName: "Main", advantageKey: "library" }],
          loans: [],
          holds: [],
        }),
        timelineLoans: async () => ({
          timeline: [
            {
              titleId: "direct",
              title: {
                title: "Direct",
                type: { id: "audiobook" },
                creators: [{ name: "Timeline Voice", role: "Narrator" }],
              },
              creators: [],
            },
            { titleId: "catalog", sortTitle: "Catalog", cardId: "card" },
          ],
        }),
      } as never,
      {
        getLibraryMedia: async (library: string, id: string) => {
          libraryLookups.push(`${library}:${id}`);
          return {
            id,
            type: { id: "audiobook" },
            creators: [{ name: "Library Voice", role: "Narrator" }],
          };
        },
        getMedia: async () => {
          throw new Error("Should use the borrowing library");
        },
      } as never,
    );

    expect(libraryLookups).toEqual(["library:catalog"]);
    expect(itemsOf(shelf.returned)).toEqual([
      { id: "direct", title: "Direct", mediaType: "audiobook", narrators: ["Timeline Voice"] },
      {
        id: "catalog",
        title: "Catalog",
        cardId: "card",
        cardName: "Main",
        mediaType: "audiobook",
        narrators: ["Library Voice"],
      },
    ]);
  });

  it("reads titles from timeline export entries and takes format from the lookup", async () => {
    const shelf = await listShelf(
      {
        sync: async () => ({ cards: [], loans: [], holds: [] }),
        timelineLoans: async () => ({
          version: 1,
          timeline: [
            {
              title: { text: "Exported Audio", url: "https://example.test/t", titleId: "e1" },
              author: "Some Author",
              activity: "Returned",
              cover: { contentType: "image/jpeg", url: "https://example.test/c.jpg" },
              library: { text: "Library", key: "lib" },
            },
          ],
        }),
      } as never,
      {
        getLibraryMedia: async () => {
          throw new Error("No card on the entry");
        },
        getMedia: async (id: string) => ({
          id,
          type: { id: "audiobook" },
          creators: [{ name: "Looked Up", role: "Narrator" }],
        }),
      } as never,
    );

    expect(itemsOf(shelf.returned)).toEqual([
      { id: "e1", title: "Exported Audio", author: "Some Author", mediaType: "audiobook", narrators: ["Looked Up"] },
    ]);
  });

  it("lists returned titles from a saved timeline, skipping other activity and current loans", async () => {
    const request = vi.fn();
    const shelf = await listShelf(
      {
        sync: async () => ({ cards: [], loans: [{ id: "onloan", title: "On loan", cardId: "c" }], holds: [] }),
        timelineLoans: request,
      } as never,
      undefined,
      undefined,
      [
        { title: { text: "Returned", titleId: "r1" }, author: "A", timestamp: 3, activity: "Returned" },
        { title: { text: "Held", titleId: "h1" }, timestamp: 2, activity: "Placed on hold" },
        { title: { text: "On loan", titleId: "onloan" }, timestamp: 1, activity: "Returned" },
      ],
    );

    expect(request).not.toHaveBeenCalled();
    expect(itemsOf(shelf.returned)).toEqual([{ id: "r1", title: "Returned", author: "A" }]);
  });

  it("resolves returned metadata by title ID and keeps timeline rows when metadata is absent or fails", async () => {
    const lookedUp: string[] = [];
    const shelf = await listShelf(
      {
        sync: async () => ({ loans: [], holds: [] }),
        timelineLoans: async () => ({
          timeline: ["audio", "ebook", "missing", "failed", "mismatch"].map((titleId) => ({
            titleId,
            sortTitle: `Timeline ${titleId}`,
          })),
        }),
      } as never,
      {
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
      } as never,
    );

    expect(lookedUp).toEqual(["audio", "ebook", "missing", "failed", "mismatch"]);
    expect(itemsOf(shelf.returned)).toEqual([
      { id: "audio", title: "Timeline audio", mediaType: "audiobook", narrators: ["Actual Voice"] },
      { id: "ebook", title: "Timeline ebook", mediaType: "ebook" },
      { id: "missing", title: "Timeline missing" },
      { id: "failed", title: "Timeline failed" },
      { id: "mismatch", title: "Timeline mismatch" },
    ]);
  });

  it("stops slow metadata enrichment and still returns every timeline title", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const calls: string[] = [];
    try {
      const pending = listShelf(
        {
          sync: async () => ({ loans: [], holds: [] }),
          timelineLoans: async () => ({
            timeline: ["1", "2", "3", "4", "5"].map((titleId) => ({ titleId, sortTitle: titleId })),
          }),
        } as never,
        {
          getMedia: (id: string, signal: AbortSignal) => {
            calls.push(id);
            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true });
            });
          },
        } as never,
      );
      await vi.waitFor(() => expect(calls).toHaveLength(4));
      controller.abort();
      expect(itemsOf((await pending).returned).map((item) => item.id)).toEqual(["1", "2", "3", "4", "5"]);
      expect(calls).toHaveLength(4);
    } finally {
      timeout.mockRestore();
    }
  });
});
