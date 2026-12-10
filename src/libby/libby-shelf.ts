import { mediaAuthors, mediaNarrators } from "../borrow/matcher.js";
import { type Logger, silentLogger } from "../shared/logger.js";
import { LOOKUP_CONCURRENCY, mapLimit } from "../shared/map-limit.js";
import type { ShelfItem } from "../shared/types.js";
import type { LibbyClient } from "./libby-client.js";
import {
  type CardInfo,
  METADATA_DEADLINE_MS,
  type Metadata,
  resolveMetadata,
  type ShelfCatalog,
  withMetadata,
} from "./shelf-metadata.js";
import { type ReturnedClient, readReturnedRows } from "./shelf-returned.js";

export interface ShelfEntry {
  id: string;
  /** Absent for returned titles: their source does not say which card borrowed them. */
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

const returnedUnavailable = "Returned history is not connected yet.";

/** Returned titles from their source, leaving out titles checked out now. */
async function returnedTab(
  client: ReturnedClient,
  loans: ShelfItem[] | undefined,
  catalog?: ShelfCatalog,
): Promise<ShelfTab> {
  if (!Array.isArray(loans))
    return { status: "unavailable", reason: "Libby did not provide checked-out data to identify returned titles." };
  const read = await readReturnedRows(client);
  if (read.status === "unavailable") return read;
  const onLoan = new Set(loans.map((item) => item.id));
  const rows = read.rows.filter((row) => !onLoan.has(row.id));
  // Start the 8s metadata deadline AFTER timeline capture finishes so a cold browser export
  // (which can take up to 30s) does not expire the catalog lookup budget before it begins.
  const deadline = AbortSignal.timeout(METADATA_DEADLINE_MS);
  // Returned rows carry no format or card, so both come from the public title lookup.
  const items = await mapLimit(rows, LOOKUP_CONCURRENCY, async (row) =>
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

/** Use this function to load one Shelf section independently: `client` reads Libby, `section` selects the tab, and `catalog` and `logger` resolve and report metadata. */
export async function listShelfSection(
  client: Pick<LibbyClient, "sync"> & ReturnedClient,
  section: keyof ShelfData,
  catalog?: ShelfCatalog,
  logger: Pick<Logger, "warn"> = silentLogger,
): Promise<ShelfTab> {
  const state = await client.sync();
  // Returned history can be long, so its rows come back at once; `lookUpTitles` fills in the rows on screen.
  if (section === "returned") return returnedTab(client, state.loans);
  const deadline = AbortSignal.timeout(METADATA_DEADLINE_MS);
  const cards = new Map(
    (state.cards ?? []).map((card) => [
      card.cardId,
      { name: card.cardName ?? card.cardId, advantageKey: card.advantageKey },
    ]),
  );
  return shelfTab(
    section === "checkedOut" ? state.loans : state.holds,
    section === "checkedOut" ? "checked-out" : "holds",
    cards,
    deadline,
    catalog,
    logger,
  );
}

/** Use this function to find the format and narrators of returned titles by title ID. */
export async function lookUpTitles(
  titleIds: readonly string[],
  catalog: ShelfCatalog,
): Promise<Record<string, Metadata>> {
  const deadline = AbortSignal.timeout(METADATA_DEADLINE_MS);
  const found = await mapLimit(titleIds, LOOKUP_CONCURRENCY, async (id) => {
    return [id, await resolveMetadata(id, { narrators: [] }, undefined, catalog, deadline)] as const;
  });
  return Object.fromEntries(found);
}

/** Read Libby's current loans and holds, and returned titles (see `readReturnedRows`). */
export async function listShelf(
  client: Pick<LibbyClient, "sync"> & ReturnedClient,
  catalog?: ShelfCatalog,
  logger: Pick<Logger, "warn"> = silentLogger,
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
    returnedTab(client, state.loans, catalog),
  ]);
  return { checkedOut, holds, returned };
}

/** Use this response for demo mode; it intentionally contains no fabricated shelf rows. */
export const unavailableShelf = (reason: string): ShelfData => ({
  checkedOut: { status: "unavailable", reason },
  holds: { status: "unavailable", reason },
  returned: { status: "unavailable", reason: returnedUnavailable },
});
