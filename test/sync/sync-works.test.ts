import { describe, expect, it } from "vitest";
import type { BookSnapshot } from "../../src/sync/sync.js";
import { matchSnapshotGroups } from "../../src/sync/sync.js";
import { resolveSyncSettings } from "../../src/sync/sync-config.js";
import { CROSS_FORMAT_WORK_PREFIX, linkWorks } from "../../src/sync/sync-works.js";

const book = (bookId: string, over: Partial<BookSnapshot> = {}): BookSnapshot => ({
  bookId,
  title: "Piranesi",
  author: "Susanna Clarke",
  fields: { readingProgress: { value: 40 } },
  ...over,
});

describe("linkWorks", () => {
  it("links every format of one work for awards, across providers and name abbreviations", () => {
    const audio = book("libby:audio", { format: "audiobook" });
    const ebook = book("libby:ebook", { format: "ebook" });
    const print = book("fable:print", { author: "S. Clarke", format: "print" });
    const other = book("fable:other", { title: "Jonathan Strange & Mr Norrell", author: "S. Clarke" });
    linkWorks({ libby: [audio, ebook], fable: [print, other] });

    expect(audio.crossFormatWorkId).toBe(`${CROSS_FORMAT_WORK_PREFIX}fable:print|libby:audio|libby:ebook`);
    expect(ebook.crossFormatWorkId).toBe(audio.crossFormatWorkId);
    expect(print.crossFormatWorkId).toBe(audio.crossFormatWorkId);
    expect(other.crossFormatWorkId).toBeUndefined();
  });

  it("never joins reading progress across formats", () => {
    const snapshots = linkWorks({
      libby: [book("libby:audio", { format: "audiobook" })],
      fable: [book("fable:print", { format: "print" })],
    });
    const { groups } = matchSnapshotGroups(snapshots.libby, snapshots.fable, resolveSyncSettings().matching);

    expect(snapshots.libby[0]!.crossFormatWorkId).toBe(snapshots.fable[0]!.crossFormatWorkId);
    expect(groups.filter((group) => group.libby.length && group.fable.length)).toEqual([]);
  });

  it("links nothing when an initial fits two different authors", () => {
    const initial = book("fable:1", { author: "S. Clarke" });
    const susanna = book("libby:1");
    const simon = book("libby:2", { author: "Simon Clarke" });
    linkWorks({ libby: [susanna, simon], fable: [initial] });

    expect([initial, susanna, simon].map((entry) => entry.crossFormatWorkId)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
