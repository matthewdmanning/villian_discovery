import {
  isShareTimelineUrl,
  mergeTimeline,
  readSavedTimeline,
  type SavedTimeline,
  timelineFromResponse,
  timelineUrls,
} from "../../src/libby/libby-timeline.ts";

/** `chrome.storage.local` key of the saved timeline. */
export const TIMELINE_KEY = "libbyTimeline";
/** A saved timeline older than this is refreshed the next time the Shelf is read. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;
const CAPTURE_TIMEOUT_MS = 30_000;

/**
 * Runs inside Libby's Timeline tab through `chrome.scripting.executeScript`, so it must stay self-contained.
 * With `sync`, it first selects Actions → Sync timeline, because Libby keeps the timeline per device; a missing sync
 * control is skipped, and the export continues from the menu that is already open. Then it clicks Actions → Export Timeline → Data (json), matching visible text or ARIA labels
 * because Libby's class names change between releases. Returns the export link when the Data control is a link;
 * otherwise it clicks it and the caller catches the tab it opens.
 */
export async function exportTimelineFromPage(waitMs = 15_000, sync = false): Promise<string | undefined> {
  const labelOf = (element: Element) =>
    (element.getAttribute("aria-label") || element.textContent || "").replace(/\s+/g, " ").trim();
  const findControl = (pattern: RegExp) =>
    [...document.querySelectorAll<HTMLElement>("button, a, [role='button'], [role='menuitem']")].find((element) =>
      pattern.test(labelOf(element)),
    );
  const waitForControl = (pattern: RegExp, timeoutMs = waitMs) =>
    new Promise<HTMLElement>((resolve, reject) => {
      const start = Date.now();
      const check = () => {
        const control = findControl(pattern);
        if (control) return resolve(control);
        if (Date.now() - start > timeoutMs) return reject(new Error(`Libby control ${pattern} not found`));
        // Background tabs pause animation frames, so poll with a timer.
        setTimeout(check, 100);
      };
      check();
    });

  if (sync) {
    (await waitForControl(/^actions$/i)).click();
    try {
      (await waitForControl(/^sync timeline$/i, 3_000)).click();
      // Libby re-renders the Actions control after a sync; give it a moment before reopening the menu.
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    } catch {
      // No sync control: the Actions menu is still open, and Export Timeline is in it.
    }
  }
  // Clicking Actions while its menu is open would close it, so open the menu only when Export Timeline is not shown.
  if (!findControl(/^export timeline$/i)) (await waitForControl(/^actions$/i)).click();
  (await waitForControl(/^export timeline$/i)).click();
  const data = await waitForControl(/^data(?:\s*\(json\))?$/i);
  const href = data.closest("a")?.href;
  if (href && new URL(href).hostname === "share.libbyapp.com") return href;
  data.click();
  return undefined;
}

/** Use this function to read the timeline saved on this device, or undefined when none was captured yet. */
export async function savedTimeline(): Promise<SavedTimeline | undefined> {
  return readSavedTimeline((await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY]);
}

/**
 * Use this function to get the export link a `tab` shows, when it is the timeline tab (`timelineTabId`) or a tab it
 * opened. A share link the user opens elsewhere is left alone.
 */
export function exportTabUrl(
  tab: Pick<chrome.tabs.Tab, "id" | "openerTabId" | "pendingUrl" | "url">,
  timelineTabId: number,
): string | undefined {
  const url = tab.pendingUrl ?? tab.url;
  if (tab.id === undefined || !isShareTimelineUrl(url)) return undefined;
  return tab.id === timelineTabId || tab.openerTabId === timelineTabId ? url : undefined;
}

/** Use this function to wait for Libby's export link: from the page script, or from a tab the export opens. */
async function findShareUrl(
  timelineTabId: number,
  exportTabs: Set<number>,
  sync: boolean,
): Promise<string | undefined> {
  let found!: (url: string | undefined) => void;
  const shareUrl = new Promise<string | undefined>((resolve) => {
    found = resolve;
  });
  const watchTab = (tab: chrome.tabs.Tab) => {
    const url = exportTabUrl(tab, timelineTabId);
    if (!url || tab.id === undefined) return;
    if (tab.id !== timelineTabId) exportTabs.add(tab.id);
    found(url);
  };
  const onUpdated = (_tabId: number, _change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => watchTab(tab);
  const timeout = setTimeout(() => found(undefined), CAPTURE_TIMEOUT_MS);
  chrome.tabs.onCreated.addListener(watchTab);
  chrome.tabs.onUpdated.addListener(onUpdated);
  try {
    chrome.scripting
      .executeScript({ target: { tabId: timelineTabId }, func: exportTimelineFromPage, args: [15_000, sync] })
      .then(([injection]) => {
        if (isShareTimelineUrl(injection?.result)) found(injection.result);
      })
      // A missing control ends the capture early instead of waiting for the timeout.
      .catch(() => found(undefined));
    return await shareUrl;
  } finally {
    clearTimeout(timeout);
    chrome.tabs.onCreated.removeListener(watchTab);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  }
}

let capturing: Promise<void> | undefined;

/** Use this function to export one filtered Timeline page at `url` in a background tab and save its entries. */
async function exportTimelinePage(url: string, sync: boolean): Promise<void> {
  const exportTabs = new Set<number>();
  let timelineTabId: number | undefined;
  try {
    timelineTabId = (await chrome.tabs.create({ url, active: false })).id;
    if (timelineTabId === undefined) return;
    const shareUrl = await findShareUrl(timelineTabId, exportTabs, sync);
    if (!shareUrl) return;
    const response = await fetch(shareUrl);
    if (!response.ok) return;
    const entries = timelineFromResponse(await response.json());
    const stored = (await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY];
    await chrome.storage.local.set({ [TIMELINE_KEY]: mergeTimeline(stored, entries) });
  } catch {
    // Without a saved timeline the Shelf reports Returned as unavailable.
  } finally {
    for (const id of [timelineTabId, ...exportTabs]) {
      if (id !== undefined) await chrome.tabs.remove(id).catch(() => undefined);
    }
  }
}

/**
 * Use this function to export Libby's timeline with the signed-in session: for each filtered Timeline page from
 * `timelineUrls(since)` (loans and returns, for the years since `since`) it opens the page in a background tab, runs
 * Actions → Export Timeline → Data (json), merges the JSON export into the saved timeline, then closes the tabs it
 * opened. The first page syncs the timeline first. Pages are exported one at a time, so only one Libby tab is added.
 * Concurrent calls share one capture; never rejects.
 */
export function captureTimeline(since?: number): Promise<void> {
  capturing ??= (async () => {
    try {
      for (const [index, url] of timelineUrls(since).entries()) await exportTimelinePage(url, index === 0);
    } finally {
      capturing = undefined;
    }
  })();
  return capturing;
}

/** Use this function to get the saved timeline, capturing it first on first run and again when it is stale. */
export async function timelineForShelf(now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await savedTimeline();
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  // A saved timeline only needs the activity since its last update; merging keeps the older entries.
  await captureTimeline(saved?.updatedAt);
  return (await savedTimeline()) ?? saved;
}
