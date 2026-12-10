import type { ThunderMedia } from "../shared/types.js";
import { type CatalogReader, verifiedNarrators } from "./libby-audiobooks.js";
import type { ShelfEntry } from "./libby-shelf.js";
import type { ThunderClient } from "./thunder-client.js";

/** Catalog reads the Shelf uses: the public title lookup and the card library's record. */
export type ShelfCatalog = CatalogReader & Pick<ThunderClient, "getMedia">;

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
  return { mediaType, narrators };
}

export const withMetadata = (row: ShelfEntry, { mediaType, narrators }: Metadata): ShelfEntry => ({
  ...row,
  ...(mediaType ? { mediaType } : {}),
  ...(narrators.length ? { narrators } : {}),
});
