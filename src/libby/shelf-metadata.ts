import type { ThunderMedia } from "../shared/types.js";
import { type CatalogReader, verifiedNarrators } from "./libby-audiobooks.js";
import type { ShelfEntry } from "./libby-shelf.js";
import type { ThunderClient } from "./thunder-client.js";

/** Kept catalog results per title; a title's format and narrators do not change, so they need no expiry. */
export interface MetadataCache {
  read(titleId: string): Promise<Metadata | undefined>;
  write(titleId: string, metadata: Metadata): Promise<void>;
}

/** Catalog reads the Shelf uses: the public title lookup and the card library's record, with an optional `metadata` cache. */
export type ShelfCatalog = CatalogReader & Pick<ThunderClient, "getMedia"> & { metadata?: MetadataCache };

export type CardInfo = { name: string; advantageKey: string };

/** Format and narrators known for one title. */
export interface Metadata {
  mediaType?: string | undefined;
  narrators: string[];
}

/** Catalog lookups stop at this deadline so a slow catalog never holds up the Shelf; rows keep what they have. */
export const METADATA_DEADLINE_MS = 8_000;

const needsLookup = ({ mediaType, narrators }: Metadata) =>
  !mediaType || (mediaType === "audiobook" && !narrators.length);

/** The catalog's record for this title, or undefined when the lookup fails or answers for another title. */
async function lookUp(read: () => Promise<ThunderMedia>, titleId: string): Promise<ThunderMedia | undefined> {
  try {
    const media = await read();
    return String(media.id) === titleId ? media : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fill a title's missing format and audiobook narrators from the public title lookup, then from the card's library.
 * Libby's own data wins: a catalog record of another format ends the search without adding narrators.
 */
export async function resolveMetadata(
  titleId: string,
  own: Metadata,
  card: CardInfo | undefined,
  catalog: ShelfCatalog | undefined,
  deadline: AbortSignal,
): Promise<Metadata> {
  if (!catalog || !needsLookup(own)) return own;
  const cached = await catalog.metadata?.read(titleId);
  // Libby's own data wins: a kept result of another format is ignored.
  if (cached && !needsLookup(cached) && (!own.mediaType || own.mediaType === cached.mediaType))
    return { mediaType: cached.mediaType, narrators: own.narrators.length ? own.narrators : cached.narrators };
  const reads = [
    () => catalog.getMedia(titleId, deadline),
    ...(card ? [() => catalog.getLibraryMedia(card.advantageKey, titleId, deadline)] : []),
  ];
  let { mediaType, narrators } = own;
  for (const read of reads) {
    if (deadline.aborted || !needsLookup({ mediaType, narrators })) break;
    const media = await lookUp(read, titleId);
    if (!media) continue;
    const catalogType = media.type?.id;
    if (mediaType && catalogType && catalogType !== mediaType) break;
    mediaType ??= catalogType;
    if (mediaType === "audiobook") narrators = verifiedNarrators(media, titleId);
  }
  // Keep only complete results, so a title cut off by the deadline is looked up again next time.
  if (!needsLookup({ mediaType, narrators })) await catalog.metadata?.write(titleId, { mediaType, narrators });
  return { mediaType, narrators };
}

export const withMetadata = (row: ShelfEntry, { mediaType, narrators }: Metadata): ShelfEntry => ({
  ...row,
  ...(mediaType ? { mediaType } : {}),
  ...(narrators.length ? { narrators } : {}),
});
