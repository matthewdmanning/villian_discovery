import { mediaAuthors, mediaNarrators } from "../borrow/matcher.js";
import { type Logger, silentLogger } from "../shared/logger.js";
import { LOOKUP_CONCURRENCY, mapLimit } from "../shared/map-limit.js";
import type { ShelfItem, ThunderMedia } from "../shared/types.js";
import { errorMessage } from "../shared/util.js";
import { type CatalogReader, narratorsForItem } from "./libby-audiobooks.js";
import type { LibbyClient } from "./libby-client.js";

export interface ShelfEntry {
  id: string;
  /** May be absent for returned titles if Libby omits their card. */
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function firstMediaType(...values: unknown[]): string | undefined {
  for (const value of values) {
    const candidate = typeof value === "string" ? value : isRecord(value) ? value.id : undefined;
    if (typeof candidate !== "string") continue;
    const mediaType = candidate.toLowerCase();
    if (mediaType === "ebook" || mediaType === "audiobook" || mediaType === "magazine") return mediaType;
  }
  return undefined;
}

function timelineRecords(value: unknown): Record<string, unknown>[] {
  const records = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.timeline)
      ? value.timeline
      : isRecord(value) && Array.isArray(value.items)
        ? value.items
        : undefined;
  if (!records?.every(isRecord)) throw new Error("Libby timeline response had no valid loan list");
  return records;
}

/** Read returned titles from Libby's loan timeline, excluding loans still active on the shelf. */
async function returnedTab(
  client: Pick<LibbyClient, "timelineLoans">,
  saved: unknown,
  loans: ShelfItem[] | undefined,
  cards: ReadonlyMap<string, { name: string; advantageKey: string }>,
  metadataSignal: AbortSignal,
  catalog?: CatalogReader,
): Promise<ShelfTab> {
  if (!Array.isArray(loans))
    return { status: "unavailable", reason: "Libby did not provide checked-out data to identify returned titles." };
  try {
    const onLoan = new Set(loans.map((item) => item.id));
    const titles = new Map<string, ShelfEntry>();
    // Entries in Libby's timeline export look like { title: { text, url, titleId }, author, publisher, isbn,
    // timestamp, activity, details, library, cover: { contentType, url } } (shamrock84/shamrock84.github.io,
    // scripts/probe-books.mjs, run 1). They carry no format, so it comes from the title-ID lookup below.
    // Whether the endpoint this client calls returns the same shape is unconfirmed.
    for (const record of timelineRecords(saved ?? (await client.timelineLoans(metadataSignal)))) {
      const nestedTitle = isRecord(record.title) ? record.title : undefined;
      const nestedMedia = isRecord(record.media) ? record.media : undefined;
      const idValue = record.titleId ?? nestedTitle?.titleId ?? nestedTitle?.id ?? record.id;
      const id = typeof idValue === "string" || typeof idValue === "number" ? String(idValue) : undefined;
      const title =
        firstString(
          typeof record.title === "string" ? record.title : undefined,
          record.sortTitle,
          nestedTitle?.title,
          nestedTitle?.text,
          record.titleName,
        ) ?? undefined;
      // Timeline entries record every activity; only titles that were returned belong on this tab.
      if (typeof record.activity === "string" && !/return/i.test(record.activity)) continue;
      if (!id || !title || onLoan.has(id) || titles.has(id)) continue;
      const nestedCard = isRecord(record.card) ? record.card : undefined;
      const cardId = firstString(record.cardId, record.libraryCardId, nestedCard?.cardId, nestedCard?.id);
      const card = cardId ? cards.get(cardId) : undefined;
      const author = firstString(record.sortAuthor, record.author, nestedTitle?.sortAuthor, nestedTitle?.author);
      const creators = [record.creators, nestedTitle?.creators, nestedMedia?.creators].find(
        (value) => Array.isArray(value) && value.length > 0,
      );
      const narrators = mediaNarrators({ ...(Array.isArray(creators) ? { creators } : {}) });
      const mediaAuthor = mediaAuthors({
        ...(Array.isArray(creators) ? { creators } : {}),
        ...(typeof nestedTitle?.firstCreatorName === "string"
          ? { firstCreatorName: nestedTitle.firstCreatorName }
          : typeof record.firstCreatorName === "string"
            ? { firstCreatorName: record.firstCreatorName }
            : {}),
      })[0];
      const mediaType = firstMediaType(
        record.mediaType,
        record.titleFormat,
        record.format,
        record.type,
        nestedTitle?.mediaType,
        nestedTitle?.format,
        nestedTitle?.type,
        nestedMedia?.mediaType,
        nestedMedia?.type,
      );
      titles.set(id, {
        id,
        title,
        ...(cardId ? { cardId } : {}),
        ...(card?.name ? { cardName: card.name } : {}),
        ...((author ?? mediaAuthor) ? { author: author ?? mediaAuthor } : {}),
        ...(mediaType ? { mediaType } : {}),
        ...(narrators.length ? { narrators } : {}),
      });
    }
    return {
      status: "available",
      items: await mapLimit([...titles.values()], LOOKUP_CONCURRENCY, async (item) => {
        const row = { ...item };
        if (!catalog || metadataSignal.aborted) return row;
        if (row.mediaType && (row.mediaType !== "audiobook" || row.narrators?.length)) return row;
        const card = item.cardId ? cards.get(item.cardId) : undefined;
        let media: ThunderMedia | undefined;
        if (card) {
          try {
            media = await catalog.getLibraryMedia(card.advantageKey, item.id, metadataSignal);
          } catch {
            // Fall back to global metadata when the borrowing library cannot resolve the title.
          }
        }
        if ((!media || String(media.id) !== item.id) && catalog.getMedia) {
          try {
            media = await catalog.getMedia(item.id, metadataSignal);
          } catch {
            return row;
          }
        }
        if (!media || String(media.id) !== item.id) return row;
        const mediaType = firstMediaType(media.type);
        if (!row.mediaType && mediaType) row.mediaType = mediaType;
        if (row.mediaType === "audiobook" && !row.narrators?.length && (!mediaType || mediaType === "audiobook")) {
          const narrators = mediaNarrators(media);
          if (narrators.length) row.narrators = narrators;
        }
        return row;
      }),
    };
  } catch (error) {
    return { status: "unavailable", reason: `Could not read Libby's loan timeline: ${errorMessage(error)}` };
  }
}

async function entries(
  items: ShelfItem[],
  cards: ReadonlyMap<string, { name: string; advantageKey: string }>,
  metadataSignal: AbortSignal,
  catalog?: CatalogReader,
): Promise<ShelfEntry[]> {
  return (
    await mapLimit(items, LOOKUP_CONCURRENCY, async (item) => {
      if (!item.title) return [];
      const author = mediaAuthors({
        ...(Array.isArray(item.creators) ? { creators: item.creators } : {}),
        ...(typeof item.firstCreatorName === "string" ? { firstCreatorName: item.firstCreatorName } : {}),
      })[0];
      const card = cards.get(item.cardId);
      let mediaType = typeof item.type?.id === "string" ? item.type.id : undefined;
      let narrators = mediaType === "audiobook" ? mediaNarrators(item) : [];
      let conflictingType = false;
      if (
        (!mediaType || (mediaType === "audiobook" && !narrators.length)) &&
        catalog?.getMedia &&
        !metadataSignal.aborted
      ) {
        try {
          const media = await catalog.getMedia(item.id, metadataSignal);
          if (String(media.id) === item.id) {
            const catalogType = typeof media.type?.id === "string" ? media.type.id : undefined;
            conflictingType = !!(mediaType && catalogType && mediaType !== catalogType);
            mediaType ??= catalogType;
            if (mediaType === "audiobook" && (!catalogType || catalogType === "audiobook"))
              narrators = mediaNarrators(media);
          }
        } catch {
          // Current loans and holds remain useful when public metadata is unavailable.
        }
      }
      if (mediaType === "audiobook" && !narrators.length && !conflictingType && !metadataSignal.aborted)
        narrators = await narratorsForItem({ ...item, type: { id: "audiobook" } }, card, catalog, metadataSignal);
      const position = typeof item.holdListPosition === "number" ? item.holdListPosition : undefined;
      return [
        {
          id: item.id,
          cardId: item.cardId,
          title: item.title,
          ...(author ? { author } : {}),
          ...(narrators.length ? { narrators } : {}),
          ...(card?.name ? { cardName: card.name } : {}),
          ...(mediaType ? { mediaType } : {}),
          ...(position === undefined ? {} : { holdListPosition: position }),
        },
      ];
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
  cards: ReadonlyMap<string, { name: string; advantageKey: string }>,
  metadataSignal: AbortSignal,
  catalog: CatalogReader | undefined,
  logger: Pick<Logger, "warn">,
): Promise<ShelfTab> {
  return Array.isArray(value)
    ? {
        status: "available",
        items: await entries(uniqueShelfItems(value as ShelfItem[], label, logger), cards, metadataSignal, catalog),
      }
    : { status: "unavailable", reason: `Libby did not provide ${label} data.` };
}

/** Read Libby's current loans and holds, and returned titles from `savedTimeline` entries or else Libby's loan timeline request. */
export async function listShelf(
  client: LibbyClient,
  catalog?: CatalogReader,
  logger: Pick<Logger, "warn"> = silentLogger,
  savedTimeline?: unknown,
): Promise<ShelfData> {
  const state = await client.sync();
  const cards = new Map(
    (state.cards ?? []).map((card) => [
      card.cardId,
      { name: card.cardName ?? card.cardId, advantageKey: card.advantageKey },
    ]),
  );
  const metadataSignal = AbortSignal.timeout(8_000);
  const [checkedOut, holds, returned] = await Promise.all([
    shelfTab(state.loans, "checked-out", cards, metadataSignal, catalog, logger),
    shelfTab(state.holds, "holds", cards, metadataSignal, catalog, logger),
    returnedTab(client, savedTimeline, state.loans, cards, metadataSignal, catalog),
  ]);
  return { checkedOut, holds, returned };
}

/** Use this response for demo mode; it intentionally contains no fabricated shelf rows. */
export const unavailableShelf = (reason: string): ShelfData => ({
  checkedOut: { status: "unavailable", reason },
  holds: { status: "unavailable", reason },
  returned: { status: "unavailable", reason },
});
