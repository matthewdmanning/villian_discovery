import { isRecord } from "../shared/util.js";
/**
 * Libby's timeline, as delivered to its own web page. Each entry follows the export shape observed in
 * shamrock84/shamrock84.github.io `scripts/probe-books.mjs`: `title: { text, titleId }`, `author`, `isbn`,
 * `timestamp` (epoch ms), `activity`. The page's request is not known, so the timeline is found by shape.
 */
export interface TimelineEntry {
  title: { text: string; titleId: string };
  author?: string;
  isbn?: string;
  /** Epoch milliseconds. */
  timestamp: number;
  activity?: string;
}

/** A timeline saved on this device, merged across captures. */
export interface SavedTimeline {
  version: 1;
  /** When the newest capture was merged (ms since epoch). */
  updatedAt: number;
  entries: TimelineEntry[];
}

function entryFrom(raw: unknown): TimelineEntry | undefined {
  if (!isRecord(raw) || !isRecord(raw.title)) return undefined;
  const { text, titleId } = raw.title;
  const id = typeof titleId === "string" || typeof titleId === "number" ? String(titleId) : undefined;
  if (!id || typeof text !== "string" || !text.trim() || typeof raw.timestamp !== "number") return undefined;
  return {
    title: { text, titleId: id },
    ...(typeof raw.author === "string" && raw.author ? { author: raw.author } : {}),
    ...(typeof raw.isbn === "string" && raw.isbn ? { isbn: raw.isbn } : {}),
    timestamp: raw.timestamp,
    ...(typeof raw.activity === "string" && raw.activity ? { activity: raw.activity.trim() } : {}),
  };
}

const validEntries = (values: unknown[]) => values.map(entryFrom).filter((entry): entry is TimelineEntry => !!entry);

/** Use this function to find timeline entries anywhere in a parsed response; returns none when it is not a timeline. */
export function findTimelineEntries(payload: unknown, depth = 0): TimelineEntry[] {
  if (depth > 4) return [];
  if (Array.isArray(payload)) {
    const entries = validEntries(payload);
    // Require most of the array to be timeline entries so an unrelated list is not taken for one.
    if (entries.length && entries.length >= payload.length / 2) return entries;
    return payload.slice(0, 3).flatMap((item) => findTimelineEntries(item, depth + 1));
  }
  if (isRecord(payload)) return Object.values(payload).flatMap((value) => findTimelineEntries(value, depth + 1));
  return [];
}

/**
 * Use this function to read entries from Libby's `timeline/all,loans,all` response, assumed to share the export's
 * `{ timeline: [...] }` envelope. Throws when that list is missing, so a changed shape is reported, not shown as empty.
 */
export function timelineFromResponse(response: unknown): TimelineEntry[] {
  if (!isRecord(response) || !Array.isArray(response.timeline)) throw new Error("Libby's timeline had no loan list");
  return validEntries(response.timeline);
}

const entryKey = (entry: TimelineEntry) => `${entry.title.titleId}|${entry.timestamp}|${entry.activity ?? ""}`;

/** Use this function to merge newly captured entries into a saved timeline, newest first, without duplicates. */
export function mergeTimeline(saved: unknown, incoming: TimelineEntry[], now = Date.now()): SavedTimeline {
  const existing = isRecord(saved) && Array.isArray(saved.entries) ? saved.entries : [];
  const byKey = new Map<string, TimelineEntry>();
  for (const entry of [...existing.map(entryFrom), ...incoming]) {
    if (entry) byKey.set(entryKey(entry), entry);
  }
  return {
    version: 1,
    updatedAt: now,
    entries: [...byKey.values()].sort((left, right) => right.timestamp - left.timestamp),
  };
}

/** Use this function to read a saved timeline from untrusted storage; returns undefined when none is usable. */
export function readSavedTimeline(stored: unknown): SavedTimeline | undefined {
  if (!isRecord(stored) || !Array.isArray(stored.entries)) return undefined;
  const updatedAt = Number(stored.updatedAt) || 0;
  const { entries } = mergeTimeline(stored, [], updatedAt);
  return entries.length ? { version: 1, updatedAt, entries } : undefined;
}

/** Activity filters of Libby's Timeline page, as its help page names them. */
export type TimelineActivity = "loans" | "holds" | "returns" | "renewals";

/** Activities the Shelf reads: loans for checked-out titles, returns for returned ones. */
export const SHELF_TIMELINE_ACTIVITIES: readonly TimelineActivity[] = ["loans", "returns"];

const TIMELINE_PAGE = "https://libbyapp.com/shelf/timeline/";

/**
 * Use this function to list the Timeline page URLs that show activity since `since` (ms since epoch), newest year
 * first. The route's three fields filter the page: year, activity and library (`all,loans,all` shows every loan).
 * Without `since` every year is shown. The page has no month field, so a refresh rereads the whole year of `since`;
 * merging removes the repeated entries. The `returns` and year values follow Libby's filter dialog and have not been
 * checked against a live session.
 */
export function timelineUrls(
  since?: number,
  now = Date.now(),
  activities: readonly TimelineActivity[] = SHELF_TIMELINE_ACTIVITIES,
): string[] {
  if (since === undefined || !Number.isFinite(since) || since <= 0)
    return activities.map((activity) => `${TIMELINE_PAGE}all,${activity},all`);
  const first = new Date(Math.min(since, now)).getFullYear();
  const urls: string[] = [];
  for (let year = new Date(now).getFullYear(); year >= first; year--) {
    for (const activity of activities) urls.push(`${TIMELINE_PAGE}${year},${activity},all`);
  }
  return urls;
}

/** Use this function to accept only Libby's export host; a share URL grants access to the history it holds. */
export function isShareTimelineUrl(raw: string | undefined): raw is string {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && url.hostname === "share.libbyapp.com";
  } catch {
    return false;
  }
}
