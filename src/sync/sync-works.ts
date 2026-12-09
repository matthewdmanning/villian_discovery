import { sameWork, workBucket } from "../shared/work-identity.js";
import { type BookSnapshot, snapshotWork } from "./sync.js";

/** Cross-format work IDs set by `linkWorks` start with this. */
export const CROSS_FORMAT_WORK_PREFIX = "works:";

/**
 * Link every snapshot, from either provider and in any format, that names the same work by the shared
 * `sameWork` rule. The link is for work-level data such as awards, which apply to every edition and format. It is
 * never used to match reading progress: `crossFormatWorkId` is separate from `workId`, and sync groups books only
 * by `workId`, shared ISBNs, confirmed choices and format-compatible title fallback.
 *
 * A cluster links only when every pair in it is the same work, so an abbreviation that fits two different
 * authors ("S. Clarke" for Susanna and for Simon Clarke) links nothing. Mutates and returns `snapshots`.
 */
export function linkWorks(snapshots: { libby: BookSnapshot[]; fable: BookSnapshot[] }): {
  libby: BookSnapshot[];
  fable: BookSnapshot[];
} {
  const books = [...snapshots.libby, ...snapshots.fable];
  for (const book of books) delete book.crossFormatWorkId;
  const buckets = new Map<string, BookSnapshot[]>();
  for (const book of books) {
    const key = workBucket(snapshotWork(book));
    if (key) buckets.set(key, [...(buckets.get(key) ?? []), book]);
  }
  for (const members of buckets.values()) {
    const clusters: BookSnapshot[][] = [];
    for (const book of members) {
      const joined = clusters.filter((cluster) =>
        cluster.some((other) => sameWork(snapshotWork(book), snapshotWork(other))),
      );
      const merged = [book, ...joined.flat()];
      for (const cluster of joined) clusters.splice(clusters.indexOf(cluster), 1);
      clusters.push(merged);
    }
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      const works = cluster.map(snapshotWork);
      if (!works.every((work, index) => works.slice(index + 1).every((other) => sameWork(work, other)))) continue;
      const id = `${CROSS_FORMAT_WORK_PREFIX}${cluster
        .map((book) => book.bookId)
        .sort()
        .join("|")}`;
      for (const book of cluster) book.crossFormatWorkId = id;
    }
  }
  return snapshots;
}
