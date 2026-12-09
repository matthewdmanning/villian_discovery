import { describe, expect, it, vi } from "vitest";
import type { BookMetadataSource, Edition } from "../../src/books/book-metadata.js";
import type { BookSnapshot } from "../../src/sync/sync.js";
import { resolveSyncSettings } from "../../src/sync/sync-config.js";
import { EDITION_WORK_PREFIX, linkEditions } from "../../src/sync/sync-editions.js";
import { applySync, createMemoryJournal, previewSync, type SyncAdapter } from "../../src/sync/sync-plan.js";

const EBOOK = "9781635575644";
const PRINT = "9781635575637";
const AUDIO = "9781526622419";
const context = { userId: "u", connectionId: "c" };

const loan = (over: Partial<BookSnapshot> = {}): BookSnapshot => ({
  bookId: "libby:1",
  title: "Piranesi",
  isbn: EBOOK,
  format: "ebook",
  fields: { checkedOut: { value: true }, readingProgress: { value: 40 } },
  ...over,
});
// Fable's title differs, so only the edition check can match it.
const fableBook = (over: Partial<BookSnapshot> = {}): BookSnapshot => ({
  bookId: "fable:9",
  title: "Piranesi: A Novel",
  author: "S. Clarke",
  isbn: PRINT,
  format: "ebook",
  fields: { readingProgress: { value: 10 } },
  ...over,
});
const metadataOf = (editions: Edition[] | Error): BookMetadataSource => ({
  id: "combined",
  byIsbn: vi.fn(async () => null),
  editions: vi.fn(async () => {
    if (editions instanceof Error) throw editions;
    return editions;
  }),
});
const work = [
  { isbn: EBOOK, format: "ebook" as const },
  { isbn: PRINT, format: "print" as const },
  { isbn: AUDIO, format: "audiobook" as const },
];

describe("linkEditions", () => {
  it("links a loan to the one Fable book that is another edition of its work", async () => {
    const metadata = metadataOf(work);
    const { libby, fable } = await linkEditions({ libby: [loan()], fable: [fableBook()] }, metadata);
    expect(libby[0]!.workId).toBe(`${EDITION_WORK_PREFIX}${EBOOK}`);
    expect(fable[0]!.workId).toBe(libby[0]!.workId);
    expect(metadata.editions).toHaveBeenCalledExactlyOnceWith(EBOOK);
  });

  it("links a verified audiobook edition without conflating another format", async () => {
    const editions: Edition[] = [
      { isbn: AUDIO, format: "audiobook" },
      { isbn: PRINT, format: "audiobook" },
      { isbn: EBOOK, format: "ebook" },
    ];
    const metadata = metadataOf(editions);
    const audiobook = loan({ isbn: AUDIO, format: "audiobook" });
    const fableAudio = fableBook({ isbn: PRINT, format: "audiobook" });
    const { libby, fable } = await linkEditions({ libby: [audiobook], fable: [fableAudio] }, metadata);

    expect(libby[0]!.workId).toBe(`${EDITION_WORK_PREFIX}${AUDIO}`);
    expect(fable[0]!.workId).toBe(libby[0]!.workId);
  });

  it("verifies work identity when edition format is unknown without changing snapshot formats", async () => {
    const unknownFormats: Edition[] = [{ isbn: EBOOK }, { isbn: PRINT, format: "ebook" }];
    const snapshots = { libby: [loan()], fable: [fableBook()] };

    await linkEditions(snapshots, metadataOf(unknownFormats));

    expect(snapshots.libby[0]!.workId).toBe(`${EDITION_WORK_PREFIX}${EBOOK}`);
    expect(snapshots.fable[0]!.workId).toBe(snapshots.libby[0]!.workId);
    expect(snapshots.libby[0]!.format).toBe("ebook");
    expect(snapshots.fable[0]!.format).toBe("ebook");
  });

  it("links different known formats as one work while preserving edition formats", async () => {
    const editions: Edition[] = [
      { isbn: EBOOK, format: "ebook" },
      { isbn: PRINT, format: "print" },
    ];
    const mismatchedFable = { libby: [loan()], fable: [fableBook({ format: "print" })] };
    await linkEditions(mismatchedFable, metadataOf(editions));
    expect(mismatchedFable.libby[0]!.workId).toBe(`${EDITION_WORK_PREFIX}${EBOOK}`);
    expect(mismatchedFable.fable[0]!.workId).toBe(mismatchedFable.libby[0]!.workId);
    expect(mismatchedFable.libby[0]!.format).toBe("ebook");
    expect(mismatchedFable.fable[0]!.format).toBe("print");

    const mismatchedLoan = { libby: [loan({ format: "audiobook" })], fable: [fableBook()] };
    await linkEditions(mismatchedLoan, metadataOf(editions));
    expect(mismatchedLoan.fable[0]!.workId).toBe(mismatchedLoan.libby[0]!.workId);
  });

  it("asks nothing when an ISBN already matches, or when no book can be checked", async () => {
    const metadata = metadataOf(work);
    await linkEditions({ libby: [loan({ isbn: PRINT })], fable: [fableBook()] }, metadata);
    await linkEditions({ libby: [loan({ isbn: undefined })], fable: [fableBook()] }, metadata);
    await linkEditions({ libby: [loan()], fable: [fableBook({ isbn: undefined })] }, metadata);
    await linkEditions({ libby: [loan({ workId: "provider" })], fable: [fableBook()] }, metadata);
    expect(metadata.editions).not.toHaveBeenCalled();
  });

  it("leaves ambiguous and failed checks unlinked while allowing a cross-format work link", async () => {
    const twoCopies = { libby: [loan()], fable: [fableBook(), fableBook({ bookId: "fable:10" })] };
    await linkEditions(twoCopies, metadataOf(work));
    expect(twoCopies.fable.map((book) => book.workId)).toEqual([undefined, undefined]);

    const audiobook = { libby: [loan()], fable: [fableBook({ format: "audiobook" })] };
    await linkEditions(audiobook, metadataOf(work));
    expect(audiobook.libby[0]!.workId).toBe(`${EDITION_WORK_PREFIX}${EBOOK}`);
    expect(audiobook.fable[0]!.format).toBe("audiobook");

    const claimedTwice = {
      libby: [loan(), loan({ bookId: "libby:2", isbn: PRINT })],
      fable: [fableBook({ isbn: AUDIO, format: "ebook" })],
    };
    await linkEditions(
      claimedTwice,
      metadataOf([
        { isbn: EBOOK, format: "ebook" },
        { isbn: PRINT, format: "ebook" },
        { isbn: AUDIO, format: "ebook" },
      ]),
    );
    expect(claimedTwice.fable[0]!.workId).toBeUndefined();

    const failed = { libby: [loan()], fable: [fableBook()] };
    await linkEditions(failed, metadataOf(new Error("Open Library could not be reached.")));
    expect(failed.libby[0]!.workId).toBeUndefined();
  });
});

describe("sync with edition checks", () => {
  const adapter = (books: () => BookSnapshot[], over: Partial<SyncAdapter> = {}): SyncAdapter => ({
    verified: true,
    fields: ["checkedOut", "readingProgress"],
    writableFields: [],
    read: async () => structuredClone(books()),
    write: async () => {},
    ...over,
  });

  it("matches a loan to its Fable edition in a preview, and not without metadata", async () => {
    const adapters = { libby: adapter(() => [loan()]), fable: adapter(() => [fableBook()]) };
    const settings = resolveSyncSettings();
    const linked = await previewSync({ context, settings, adapters, metadata: metadataOf(work) });
    expect(linked.groups.filter((group) => group.libby.length && group.fable.length)).toHaveLength(1);
    const unlinked = await previewSync({ context, settings, adapters });
    expect(unlinked.groups.filter((group) => group.libby.length && group.fable.length)).toHaveLength(0);
  });

  it("reconciles verified cross-format work editions in the sync preview", async () => {
    const fablePrint = fableBook({ format: "print" });
    const adapters = { libby: adapter(() => [loan()]), fable: adapter(() => [fablePrint]) };
    const preview = await previewSync({
      context,
      settings: resolveSyncSettings(),
      adapters,
      metadata: metadataOf(work),
    });
    const joined = preview.groups.filter((group) => group.libby.length && group.fable.length);

    expect(joined).toHaveLength(1);
    expect(joined[0]!.libby.map((book) => book.format)).toEqual(["ebook"]);
    expect(joined[0]!.fable.map((book) => book.format)).toEqual(["print"]);
  });

  it("does not read a failed edition check on apply as a change in the library", async () => {
    const fableBooks = [fableBook()];
    const adapters = {
      libby: adapter(() => [loan()]),
      fable: adapter(() => fableBooks, {
        writableFields: ["readingProgress"],
        write: async (_context, operation, assertCurrent) => {
          await assertCurrent();
          fableBooks[0]!.fields.readingProgress = { value: operation.after as number };
        },
      }),
    };
    const settings = resolveSyncSettings();
    const metadata = metadataOf(work);
    const plan = await previewSync({ context, settings, adapters, metadata });
    const progress = plan.operations.find((operation) => operation.field === "readingProgress");
    expect(progress).toMatchObject({ after: 40 });
    // Later reads cannot reach Open Library, so the link is missing from them.
    vi.mocked(metadata.editions).mockRejectedValue(new Error("Open Library could not be reached."));
    const report = await applySync({
      context,
      settings,
      plan,
      adapters,
      metadata,
      journal: createMemoryJournal(),
      approvals: { selected: [progress!.id], removals: [] },
    });
    expect(report.outcomes).toMatchObject([{ operationId: progress!.id, status: "success" }]);
    expect(fableBooks[0]!.fields.readingProgress).toEqual({ value: 40 });
  });
});
