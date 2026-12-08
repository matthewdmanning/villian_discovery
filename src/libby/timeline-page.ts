import { findTimelineEntries, type TimelineEntry } from "./libby-timeline.js";

/**
 * Libby's timeline has no API: the signed-in libbyapp.com page holds it. It is assumed to be stored per device in
 * the page's own storage (localStorage or IndexedDB), and to be delivered in the JSON responses the page receives
 * while it loads the timeline. Neither the storage key nor the request is known, so both are searched by shape.
 */

// The Node build has no DOM library, so the few IndexedDB members used in the page are typed here.
interface PageRequest<T> {
  result: T;
  transaction?: { abort(): void } | null;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  onupgradeneeded?: (() => void) | null;
  onblocked?: (() => void) | null;
}
interface PageDatabase {
  objectStoreNames: ArrayLike<string>;
  transaction(name: string, mode: "readonly"): { objectStore(name: string): { getAll(): PageRequest<unknown[]> } };
  close(): void;
}
interface PageIndexedDb {
  databases?(): Promise<{ name?: string }[]>;
  open(name: string): PageRequest<PageDatabase>;
}

/** Upper bound on the text kept from one page; a timeline is far smaller. */
export const MAX_TIMELINE_CHARS = 20_000_000;

/** Use this function to cheaply skip text that cannot hold a timeline entry before it is parsed. */
export function mayHoldTimeline(text: unknown): text is string {
  return typeof text === "string" && text.includes('"titleId"') && text.includes('"timestamp"');
}

/**
 * Use this function inside a libbyapp.com page to collect stored values that may hold timeline entries.
 * It runs through Playwright's `page.evaluate` and in the extension's content script, so it must stay
 * self-contained: no imports and no references outside its body. Values are returned as JSON text, unparsed.
 */
export async function readTimelineStorage(maxChars = 20_000_000): Promise<string[]> {
  const found: string[] = [];
  let total = 0;
  const keep = (value: unknown) => {
    let text: string | undefined;
    try {
      text = typeof value === "string" ? value : JSON.stringify(value);
    } catch {
      return;
    }
    if (typeof text !== "string" || total + text.length > maxChars) return;
    if (!text.includes('"titleId"') || !text.includes('"timestamp"')) return;
    total += text.length;
    found.push(text);
  };

  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key !== null) keep(localStorage.getItem(key));
  }

  const indexedDB = (globalThis as unknown as { indexedDB?: PageIndexedDb }).indexedDB;
  if (!indexedDB) return found;
  const databases = typeof indexedDB.databases === "function" ? await indexedDB.databases().catch(() => []) : [];
  for (const { name } of databases) {
    if (!name) continue;
    const db = await new Promise<PageDatabase | undefined>((resolve) => {
      const request = indexedDB.open(name);
      // A listed database already exists; never create or upgrade one.
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
      request.onblocked = () => resolve(undefined);
    });
    if (!db) continue;
    try {
      for (const storeName of Array.from(db.objectStoreNames)) {
        const values = await new Promise<unknown[]>((resolve) => {
          try {
            const request = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        });
        // One entry per record is common, so a store is checked as one list, as a timeline response would be.
        keep(values);
      }
    } finally {
      db.close();
    }
  }
  return found;
}

/** Use this function to parse collected page texts into timeline entries; unparseable or unrelated text is skipped. */
export function timelineFromTexts(texts: readonly string[]): TimelineEntry[] {
  return texts.flatMap((text) => {
    if (!mayHoldTimeline(text)) return [];
    try {
      return findTimelineEntries(JSON.parse(text));
    } catch {
      return [];
    }
  });
}
