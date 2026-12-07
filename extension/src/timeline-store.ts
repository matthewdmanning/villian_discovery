import {
  mergeTimeline,
  readSavedTimeline,
  type SavedTimeline,
  timelineFromResponse,
} from "../../src/libby/libby-timeline.ts";

/** `chrome.storage.local` key of the saved timeline. */
export const TIMELINE_KEY = "libbyTimeline";
/** Libby's Timeline page, which has the Actions → Export Timeline control. */
export const TIMELINE_URL = "https://libbyapp.com/shelf/timeline/all,loans,all";
/** A saved timeline older than this is refreshed the next time the Shelf is read. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;
const CAPTURE_TIMEOUT_MS = 30_000;

/** Use this function to accept only Libby's export host; the share URL grants access to the history. */
export function isShareTimelineUrl(raw: string | undefined): raw is string {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && url.hostname === "share.libbyapp.com";
  } catch {
    return false;
  }
}

/**
 * Runs inside Libby's Timeline tab through `chrome.scripting.executeScript`, so it must stay self-contained.
 * Clicks Actions → Export Timeline → Data (json), matching visible text or ARIA labels because Libby's class
 * names change between releases. Returns the export link when the Data control is a link; otherwise it clicks
 * it and the caller catches the tab it opens.
 */
export async function exportTimelineFromPage(waitMs = 15_000): Promise<string | undefined> {
  const labelOf = (element: Element) =>
    (element.getAttribute("aria-label") || element.textContent || "").replace(/\s+/g, " ").trim();
  const waitForControl = (pattern: RegExp) =>
    new Promise<HTMLElement>((resolve, reject) => {
      const start = Date.now();
      const check = () => {
        const control = [
          ...document.querySelectorAll<HTMLElement>("button, a, [role='button'], [role='menuitem']"),
        ].find((element) => pattern.test(labelOf(element)));
        if (control) return resolve(control);
        if (Date.now() - start > waitMs) return reject(new Error(`Libby control ${pattern} not found`));
        // Background tabs pause animation frames, so poll with a timer.
        setTimeout(check, 100);
      };
      check();
    });

  (await waitForControl(/^actions$/i)).click();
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

/** Use this function to wait for Libby's export link: from the page script, or from a tab the export opens. */
async function findShareUrl(timelineTabId: number, exportTabs: Set<number>): Promise<string | undefined> {
  let found!: (url: string | undefined) => void;
  const shareUrl = new Promise<string | undefined>((resolve) => {
    found = resolve;
  });
  const watchTab = (tab: chrome.tabs.Tab) => {
    const url = tab.pendingUrl ?? tab.url;
    if (tab.id === undefined || !isShareTimelineUrl(url)) return;
    if (tab.id !== timelineTabId) exportTabs.add(tab.id);
    found(url);
  };
  const onUpdated = (_tabId: number, _change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => watchTab(tab);
  const timeout = setTimeout(() => found(undefined), CAPTURE_TIMEOUT_MS);
  chrome.tabs.onCreated.addListener(watchTab);
  chrome.tabs.onUpdated.addListener(onUpdated);
  try {
    chrome.scripting
      .executeScript({ target: { tabId: timelineTabId }, func: exportTimelineFromPage })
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

/**
 * Use this function to export Libby's timeline: it opens the Timeline page in a background tab with the signed-in
 * session, runs Actions → Export Timeline → Data (json), reads the JSON export and merges it into the saved
 * timeline, then closes the tabs it opened. Concurrent calls share one capture; never rejects.
 */
export function captureTimeline(): Promise<void> {
  capturing ??= (async () => {
    const exportTabs = new Set<number>();
    let timelineTabId: number | undefined;
    try {
      timelineTabId = (await chrome.tabs.create({ url: TIMELINE_URL, active: false })).id;
      if (timelineTabId === undefined) return;
      const shareUrl = await findShareUrl(timelineTabId, exportTabs);
      if (!shareUrl) return;
      const response = await fetch(shareUrl);
      if (!response.ok) return;
      const entries = timelineFromResponse(await response.json());
      const stored = (await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY];
      await chrome.storage.local.set({ [TIMELINE_KEY]: mergeTimeline(stored, entries) });
    } catch {
      // The Shelf falls back to Libby's own request when no timeline was saved.
    } finally {
      for (const id of [timelineTabId, ...exportTabs]) {
        if (id !== undefined) await chrome.tabs.remove(id).catch(() => undefined);
      }
      capturing = undefined;
    }
  })();
  return capturing;
}

/** Use this function to get the saved timeline, capturing it first on first run and again when it is stale. */
export async function timelineForShelf(now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await savedTimeline();
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  await captureTimeline();
  return (await savedTimeline()) ?? saved;
}
