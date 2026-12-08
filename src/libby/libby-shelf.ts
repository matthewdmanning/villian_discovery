import { mediaAuthors, mediaNarrators } from "../borrow/matcher.js";
import { type Logger, silentLogger } from "../shared/logger.js";
import { LOOKUP_CONCURRENCY, mapLimit } from "../shared/map-limit.js";
import type { ShelfItem, ThunderMedia } from "../shared/types.js";
import { type CatalogReader, verifiedNarrators } from "./libby-audiobooks.js";
import type { LibbyClient } from "./libby-client.js";
import type { TimelineEntry } from "./libby-timeline.js";
import type { ThunderClient } from "./thunder-client.js";

export interface ShelfEntry {
  id: string;
  /** Absent for returned titles: Libby's timeline does not say which card borrowed them. */
  cardId?: string;
  title: string;
  author?: string;
  narrators?: string[];
  cardName?: string;
  mediaType?: string;
  holdListPosition?: number;
}

export type ShelfTab = { status: "available"; items: ShelfEntry[] } | { status: "unavailable"; reason: string };

export interface ShelfData {
  checkedOut: ShelfTab;
  holds: ShelfTab;
  returned: ShelfTab;
}

/** Catalog reads the Shelf uses: the public title lookup and the card library's record. */
export type ShelfCatalog = CatalogReader & Pick<ThunderClient, "getMedia">;

type CardInfo = { name: string; advantageKey: string };

/** Format and narrators known for one title. */
interface Metadata {
  mediaType?: string | undefined;
  narrators: string[];
}

/** Catalog lookups stop at this deadline so a slow catalog never holds up the Shelf; rows keep what they have. */
const METADATA_DEADLINE_MS = 8_000;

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
async function resolveMetadata(
  titleId: string,
  own: Metadata,
  card: CardInfo | undefined,
  catalog: ShelfCatalog | undefined,
  deadline: AbortSignal,
): Promise<Metadata> {
  if (!catalog) return own;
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

const withMetadata = (row: ShelfEntry, { mediaType, narrators }: Metadata): ShelfEntry => ({
  ...row,
  ...(mediaType ? { mediaType } : {}),
  ...(narrators.length ? { narrators } : {}),
});

/**
 * Libby has no timeline API (`sentry.libbyapp.com/timeline/...` answers 404 `unrecognized_route`), so returned
 * titles need a timeline saved from Libby's own page, which only the browser extension captures.
 */
const timelineUnavailable = "Returned titles need Libby's timeline, which only the browser extension can read.";

/** Returned titles: timeline entries that record a return, newest first, leaving out titles on loan now. */
async function returnedTab(
  timeline: TimelineEntry[] | undefined,
  loans: ShelfItem[] | undefined,
  deadline: AbortSignal,
  catalog?: ShelfCatalog,
): Promise<ShelfTab> {
  if (!Array.isArray(loans))
    return { status: "unavailable", reason: "Libby did not provide checked-out data to identify returned titles." };
  if (!timeline) return { status: "unavailable", reason: timelineUnavailable };
  const onLoan = new Set(loans.map((item) => item.id));
  const rows = new Map<string, ShelfEntry>();
  for (const { title, author, activity } of timeline.toSorted((left, right) => right.timestamp - left.timestamp)) {
    // The timeline records every activity; only returns belong on this tab.
    if (activity && !/return/i.test(activity)) continue;
    if (onLoan.has(title.titleId) || rows.has(title.titleId)) continue;
    rows.set(title.titleId, { id: title.titleId, title: title.text, ...(author ? { author } : {}) });
  }
  // Timeline entries carry no format or card, so both come from the public title lookup.
  const items = await mapLimit([...rows.values()], LOOKUP_CONCURRENCY, async (row) =>
    withMetadata(row, await resolveMetadata(row.id, { narrators: [] }, undefined, catalog, deadline)),
  );
  return { status: "available", items };
}

async function entries(
  items: ShelfItem[],
  cards: ReadonlyMap<string, CardInfo>,
  deadline: AbortSignal,
  catalog?: ShelfCatalog,
): Promise<ShelfEntry[]> {
  return (
    await mapLimit(items, LOOKUP_CONCURRENCY, async (item) => {
      if (!item.title) return [];
      const author = mediaAuthors({
        ...(Array.isArray(item.creators) ? { creators: item.creators } : {}),
        ...(typeof item.firstCreatorName === "string" ? { firstCreatorName: item.firstCreatorName } : {}),
      })[0];
      const card = cards.get(item.cardId);
      const mediaType = typeof item.type?.id === "string" ? item.type.id : undefined;
      const own = { mediaType, narrators: mediaType === "audiobook" ? mediaNarrators(item) : [] };
      const position = typeof item.holdListPosition === "number" ? item.holdListPosition : undefined;
      const row: ShelfEntry = {
        id: item.id,
        cardId: item.cardId,
        title: item.title,
        ...(author ? { author } : {}),
        ...(card?.name ? { cardName: card.name } : {}),
        ...(position === undefined ? {} : { holdListPosition: position }),
      };
      return [withMetadata(row, await resolveMetadata(item.id, own, card, catalog, deadline))];
    })
  ).flat();
}

/** Drop repeats of one loan or hold (same card and title). Libby should never send them; warn so it stays visible. */
export function uniqueShelfItems(items: ShelfItem[], label: string, logger: Pick<Logger, "warn">): ShelfItem[] {
  const seen = new Set<string>();
  const repeats: string[] = [];
  const unique = items.filter((item) => {
    const key = `${item.cardId}:${item.id}`;
    if (seen.has(key)) {
      repeats.push(key);
      return false;
    }
    seen.add(key);
    return true;
  });
  if (repeats.length)
    logger.warn(
      `Libby returned ${repeats.length} duplicate ${label} item(s); kept the first of each: ${repeats.join(", ")}`,
    );
  return unique;
}

async function shelfTab(
  value: unknown,
  label: string,
  cards: ReadonlyMap<string, CardInfo>,
  deadline: AbortSignal,
  catalog: ShelfCatalog | undefined,
  logger: Pick<Logger, "warn">,
): Promise<ShelfTab> {
  return Array.isArray(value)
    ? {
        status: "available",
        items: await entries(uniqueShelfItems(value as ShelfItem[], label, logger), cards, deadline, catalog),
      }
    : { status: "unavailable", reason: `Libby did not provide ${label} data.` };
}

/**
 * Read Libby's current loans and holds, and returned titles from `savedTimeline`, the timeline the extension captured.
 * Without it, the Returned tab is unavailable.
 */
export async function listShelf(
  client: LibbyClient,
  catalog?: ShelfCatalog,
  logger: Pick<Logger, "warn"> = silentLogger,
  savedTimeline?: TimelineEntry[],
): Promise<ShelfData> {
  const state = await client.sync();
  const cards = new Map(
    (state.cards ?? []).map((card) => [
      card.cardId,
      { name: card.cardName ?? card.cardId, advantageKey: card.advantageKey },
    ]),
  );
  const deadline = AbortSignal.timeout(METADATA_DEADLINE_MS);
  const [checkedOut, holds, returned] = await Promise.all([
    shelfTab(state.loans, "checked-out", cards, deadline, catalog, logger),
    shelfTab(state.holds, "holds", cards, deadline, catalog, logger),
    returnedTab(savedTimeline, state.loans, deadline, catalog),
  ]);
  return { checkedOut, holds, returned };
}

/** Use this response for demo mode; it intentionally contains no fabricated shelf rows. */
export const unavailableShelf = (reason: string): ShelfData => ({
  checkedOut: { status: "unavailable", reason },
  holds: { status: "unavailable", reason },
  returned: { status: "unavailable", reason },
});
