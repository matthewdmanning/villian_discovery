import { readSavedTimeline, type SavedTimeline } from "../../src/libby/libby-timeline.ts";
import { TIMELINE_ATTEMPT_KEY, TIMELINE_KEY, TIMELINE_URL } from "./timeline-messages.ts";

/** A saved timeline older than this is refreshed the next time the Shelf is read. */
export const TIMELINE_STALE_MS = 60 * 60 * 1_000;
const CAPTURE_TIMEOUT_MS = 20_000;
const SETTLE_MS = 2_000;

/** Use this function to read the timeline saved on this device, or undefined when none was captured yet. */
export async function savedTimeline(): Promise<SavedTimeline | undefined> {
  return readSavedTimeline((await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY]);
}

/**
 * Use this function to make Libby deliver its timeline: it loads the timeline page in a background tab, which uses
 * the signed-in session, waits for the capture script to save what the page receives, then closes the tab.
 * Resolves when the data stops changing or after `CAPTURE_TIMEOUT_MS`; never rejects.
 */
export async function captureTimeline(): Promise<void> {
  let tabId: number | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let done!: () => void;
  const finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local" || !changes[TIMELINE_KEY]) return;
    // Pages deliver data in several responses, so wait for a quiet moment before closing the tab.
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
    // The Shelf falls back to Libby's own request when no timeline was saved.
  } finally {
    clearTimeout(timeout);
    clearTimeout(settle);
    chrome.storage.onChanged.removeListener(onChanged);
    if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => undefined);
  }
}

/**
 * Use this function to get the saved timeline, capturing it first on first run and again when it is stale. A capture
 * is tried at most once per `TIMELINE_STALE_MS`, so a capture that saves nothing does not hold up every Shelf read.
 */
export async function timelineForShelf(now = Date.now()): Promise<SavedTimeline | undefined> {
  const saved = await savedTimeline();
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  const lastAttempt = (await chrome.storage.local.get(TIMELINE_ATTEMPT_KEY))[TIMELINE_ATTEMPT_KEY];
  if (typeof lastAttempt === "number" && now - lastAttempt < TIMELINE_STALE_MS) return saved;
  await chrome.storage.local.set({ [TIMELINE_ATTEMPT_KEY]: now });
  await captureTimeline();
  return (await savedTimeline()) ?? saved;
}
