import { readSavedTimeline, type SavedTimeline, timelineUrls } from "../../src/libby/libby-timeline.ts";
import { TIMELINE_KEY } from "./timeline-messages.ts";

/** A saved timeline older than this is refreshed the next time the Shelf is read. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;
/** How long one filtered Timeline page may take before the next one is loaded. */
const PAGE_TIMEOUT_MS = 15_000;
// Longer than the relay's storage-read delay, so a capture from responses does not close the tab before it.
const SETTLE_MS = 4_000;

/** Use this function to read the timeline saved on this device, or undefined when none was captured yet. */
export async function savedTimeline(): Promise<SavedTimeline | undefined> {
  return readSavedTimeline((await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY]);
}

let capturing: Promise<void> | undefined;

/**
 * Use this function to read Libby's timeline from the signed-in session: it loads each filtered Timeline page for the
 * activity since `since` (see `timelineUrls`) in one background tab, waits for the relay to save what the page
 * receives and stores, then closes the tab. Concurrent calls share one capture; never rejects.
 */
export function captureTimeline(since?: number): Promise<void> {
  capturing ??= readTimelinePages(timelineUrls(since)).finally(() => {
    capturing = undefined;
  });
  return capturing;
}

/** Use this function to wait until saved timeline data stops changing, or `PAGE_TIMEOUT_MS` passes without any. */
function waitForQuiet(): { quiet: Promise<void>; stop: () => void } {
  let settle: ReturnType<typeof setTimeout> | undefined;
  let done!: () => void;
  const quiet = new Promise<void>((resolve) => {
    done = resolve;
  });
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local" || !changes[TIMELINE_KEY]) return;
    // Data arrives in several responses and then from storage, so wait for a quiet moment.
    clearTimeout(settle);
    settle = setTimeout(done, SETTLE_MS);
  };
  const timeout = setTimeout(done, PAGE_TIMEOUT_MS);
  chrome.storage.onChanged.addListener(onChanged);
  const stop = () => {
    clearTimeout(timeout);
    clearTimeout(settle);
    chrome.storage.onChanged.removeListener(onChanged);
    done();
  };
  return { quiet, stop };
}

async function readTimelinePages(urls: readonly string[]): Promise<void> {
  let tabId: number | undefined;
  try {
    for (const url of urls) {
      const { quiet, stop } = waitForQuiet();
      try {
        if (tabId === undefined) tabId = (await chrome.tabs.create({ url, active: false })).id;
        else await chrome.tabs.update(tabId, { url });
        if (tabId === undefined) return;
        await quiet;
      } finally {
        stop();
      }
    }
  } catch {
    // Without a saved timeline the Shelf reports Returned as unavailable.
  } finally {
    if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => undefined);
  }
}

/** Use this function to get the saved timeline, capturing it first on first run and again when it is stale. */
export async function timelineForShelf(now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await savedTimeline();
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  // A saved timeline only needs the activity since its last update; merging keeps the older entries.
  await captureTimeline(saved?.updatedAt);
  return (await savedTimeline()) ?? saved;
}
