import { readSavedTimeline, type SavedTimeline } from "../../src/libby/libby-timeline.ts";
import { TIMELINE_KEY, TIMELINE_URL } from "./timeline-messages.ts";

/** A saved timeline older than this is refreshed the next time the Shelf is read. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;
const CAPTURE_TIMEOUT_MS = 20_000;
// Longer than the relay's storage-read delay, so a capture from responses does not close the tab before it.
const SETTLE_MS = 4_000;

/** Use this function to read the timeline saved on this device, or undefined when none was captured yet. */
export async function savedTimeline(): Promise<SavedTimeline | undefined> {
  return readSavedTimeline((await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY]);
}

let capturing: Promise<void> | undefined;

/**
 * Use this function to read Libby's timeline from the signed-in session: it loads the timeline page in a background
 * tab, waits for the relay to save what the page receives and stores, then closes the tab. Concurrent calls share one
 * capture. Resolves when the data stops changing or after `CAPTURE_TIMEOUT_MS`; never rejects.
 */
export function captureTimeline(): Promise<void> {
  capturing ??= openTimelineTab().finally(() => {
    capturing = undefined;
  });
  return capturing;
}

async function openTimelineTab(): Promise<void> {
  let tabId: number | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let done!: () => void;
  const finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local" || !changes[TIMELINE_KEY]) return;
    // Data arrives in several responses and then from storage, so wait for a quiet moment before closing the tab.
    clearTimeout(settle);
    settle = setTimeout(done, SETTLE_MS);
  };
  const timeout = setTimeout(done, CAPTURE_TIMEOUT_MS);
  try {
    chrome.storage.onChanged.addListener(onChanged);
    const tab = await chrome.tabs.create({ url: TIMELINE_URL, active: false });
    tabId = tab.id;
    await finished;
  } catch {
    // Without a saved timeline the Shelf reports Returned as unavailable.
  } finally {
    clearTimeout(timeout);
    clearTimeout(settle);
    chrome.storage.onChanged.removeListener(onChanged);
    if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => undefined);
  }
}

/** Use this function to get the saved timeline, capturing it first on first run and again when it is stale. */
export async function timelineForShelf(now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await savedTimeline();
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  await captureTimeline();
  return (await savedTimeline()) ?? saved;
}
