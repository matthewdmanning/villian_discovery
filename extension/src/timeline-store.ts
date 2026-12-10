import { sameLibbyAccount } from "../../src/libby/libby-account.ts";
import {
  isShareTimelineUrl,
  mergeTimeline,
  readSavedTimeline,
  type SavedTimeline,
  type TimelineEntry,
  timelineFromResponse,
  timelineUrls,
} from "../../src/libby/libby-timeline.ts";
import type { LibbyCard, SyncResponse } from "../../src/shared/types.ts";
import { libbyClientFor, readTabIdentity } from "./libby-session.ts";

/** The `chrome.storage.local` key earlier versions used for one timeline shared by every identity; it is discarded. */
export const LEGACY_TIMELINE_KEY = "libbyTimeline";

/** The Libby identity whose timeline is read, captured and saved. */
export interface TimelineAccount {
  /** SHA-256 of the identity token, so the saved timeline is kept per identity without storing the token. */
  scope: string;
  /** The identity's library cards, to check the account of the Libby tab a capture uses. */
  cards: LibbyCard[];
}

/** Use this function to describe the identity `identityToken`, whose `chip/sync` state is `state`. */
export async function timelineAccount(
  identityToken: string,
  state: Pick<SyncResponse, "cards">,
): Promise<TimelineAccount> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identityToken));
  const scope = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { scope, cards: state.cards ?? [] };
}

/** Use this function to name the `chrome.storage.local` key of the timeline saved for `scope`. */
export const timelineKey = (scope: string) => `libbyTimeline:${scope}`;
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
  // Libby prefixes some labels with status text ("Shelf synchronization: Complete. Actions"), and the Shelf behind
  // the Timeline has its own Actions control, so take the last visible control whose label ends with the name.
  const findControl = (pattern: RegExp) =>
    [...document.querySelectorAll<HTMLElement>("button, a, [role='button'], [role='menuitem']")]
      .filter((element) => element.getClientRects().length > 0 && pattern.test(labelOf(element)))
      .at(-1);
  const waitForControl = (pattern: RegExp, timeoutMs = waitMs) =>
    new Promise<HTMLElement>((resolve, reject) => {
      // Record the step on the shared DOM, so a failure report can name the control that was missing.
      document.documentElement.dataset.libbyShelfStep = String(pattern);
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
    (await waitForControl(/(?:^|\.\s*)actions$/i)).click();
    try {
      (await waitForControl(/(?:^|\.\s*)sync timeline$/i, 3_000)).click();
      // Libby re-renders the Actions control after a sync; give it a moment before reopening the menu.
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    } catch {
      // No sync control: the Actions menu is still open, and Export Timeline is in it.
    }
  }
  // Clicking Actions while its menu is open would close it, so open the menu only when Export Timeline is not shown.
  if (!findControl(/(?:^|\.\s*)export timeline$/i)) (await waitForControl(/(?:^|\.\s*)actions$/i)).click();
  (await waitForControl(/(?:^|\.\s*)export timeline$/i)).click();
  const data = await waitForControl(/(?:^|\.\s*)data(?:\s*\(?json\)?)?$/i);
  const href = data.closest("a")?.href;
  if (href && new URL(href).hostname === "share.libbyapp.com") return href;
  data.click();
  // Tells the caller that every control was found, so a missing export is Libby's delivery, not a missing button.
  return "clicked";
}

/** Runs inside the Libby tab when the export controls are missing: returns the page address and visible control labels, for the failure message. Self-contained. */
export function describeLibbyPage(): string {
  const labels = [...document.querySelectorAll<HTMLElement>("button, a, [role='button'], [role='menuitem']")]
    .map((element) => (element.getAttribute("aria-label") || element.textContent || "").replace(/\s+/g, " ").trim())
    // Only labels near the export flow fit in the report.
    .filter((label) => /data|json|export|csv|spreadsheet|share|copy|download|link|timeline/i.test(label))
    .slice(0, 40);
  const step = document.documentElement.dataset.libbyShelfStep ?? "none";
  return `last step ${step}; ${location.href} shows: ${labels.join(" | ") || "no controls"}`;
}

/** Use this function to read the timeline saved for `scope`, or undefined when none was captured yet. */
export async function savedTimeline(scope: string): Promise<SavedTimeline | undefined> {
  const key = timelineKey(scope);
  return readSavedTimeline((await chrome.storage.local.get(key))[key]);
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

/** Use this function to wait until tab `tabId` has finished loading a libbyapp.com page, so an injected script is not discarded by the navigation. */
function libbyPageLoaded(tabId: number, timeoutMs = CAPTURE_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const isLoaded = (tab: chrome.tabs.Tab) =>
      tab.status === "complete" && new URL(tab.url ?? "about:blank").hostname === "libbyapp.com";
    const finish = (loaded: boolean) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(loaded);
    };
    const onUpdated = (id: number, _change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (id === tabId && isLoaded(tab)) finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    // The tab can finish loading before the listener is added.
    chrome.tabs.get(tabId).then(
      (tab) => isLoaded(tab) && finish(true),
      () => finish(false),
    );
  });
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
  // Libby usually delivers the export as a request or download from share.libbyapp.com, not as a link or tab.
  const onRequest = (details: chrome.webRequest.OnBeforeRequestDetails): undefined => {
    if (details.tabId === timelineTabId && details.method === "GET" && isShareTimelineUrl(details.url))
      found(details.url);
  };
  const timeout = setTimeout(() => found(undefined), CAPTURE_TIMEOUT_MS);
  chrome.tabs.onCreated.addListener(watchTab);
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.webRequest.onBeforeRequest.addListener(onRequest, { urls: ["https://share.libbyapp.com/*"] });
  try {
    chrome.scripting
      .executeScript({ target: { tabId: timelineTabId }, func: exportTimelineFromPage, args: [15_000, sync] })
      .then(([injection]) => {
        if (isShareTimelineUrl(injection?.result)) found(injection.result);
        else if (injection?.result !== "clicked") {
          // Chrome reports an error thrown in the page as an empty result.
          void chrome.scripting
            .executeScript({ target: { tabId: timelineTabId }, func: describeLibbyPage })
            .then(([page]) => String(page?.result ?? "an unreadable page"))
            .catch(() => "an unreadable page")
            .then((page) => {
              captureProblem = `Export controls not found; ${page}`;
              found(undefined);
            });
        }
      })
      // A missing control ends the capture early instead of waiting for the timeout.
      .catch((error: unknown) => {
        captureProblem = `Timeline page script failed: ${String(error)}`;
        found(undefined);
      });
    return await shareUrl;
  } finally {
    clearTimeout(timeout);
    chrome.tabs.onCreated.removeListener(watchTab);
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.webRequest.onBeforeRequest.removeListener(onRequest);
  }
}

const capturing = new Map<string, Promise<void>>();
let captureProblem = "";

/** Use this function to read which step of the last timeline capture failed, for the extension's failure message. */
export const timelineProblem = () => captureProblem;

/** Use this function to check that the Libby tab `tabId` is signed in to `account`, by comparing library cards. */
async function tabHasAccount(tabId: number, account: TimelineAccount): Promise<boolean> {
  const token = await readTabIdentity(tabId);
  return !!token && sameLibbyAccount(account, await libbyClientFor(token).sync());
}

/**
 * Use this function to export one filtered Timeline page at `url` in a background tab. Returns its entries, or
 * undefined when the export failed or the tab is signed in to another account than `account`.
 */
async function exportTimelinePage(
  url: string,
  sync: boolean,
  account: TimelineAccount,
): Promise<TimelineEntry[] | undefined> {
  const exportTabs = new Set<number>();
  let timelineTabId: number | undefined;
  try {
    timelineTabId = (await chrome.tabs.create({ url, active: false })).id;
    if (timelineTabId === undefined) {
      captureProblem = "Could not open the Libby Timeline tab";
      return undefined;
    }
    if (!(await libbyPageLoaded(timelineTabId))) {
      captureProblem = "Libby's Timeline page did not finish loading";
      return undefined;
    }
    const shareUrl = await findShareUrl(timelineTabId, exportTabs, sync);
    if (!shareUrl) {
      captureProblem ||= "Libby showed no timeline export link";
      return undefined;
    }
    // The tab uses the browser's own Libby sign-in, which may belong to another account than the selected identity.
    if (!(await tabHasAccount(timelineTabId, account))) {
      captureProblem = "The Timeline tab is signed in to another Libby account, or holds no sign-in";
      return undefined;
    }
    const response = await fetch(shareUrl);
    if (!response.ok) {
      captureProblem = `Libby's timeline export answered ${response.status}`;
      return undefined;
    }
    return timelineFromResponse(await response.json());
  } catch (error) {
    captureProblem = `Timeline export failed: ${String(error)}`;
    return undefined;
  } finally {
    for (const id of [timelineTabId, ...exportTabs]) {
      if (id !== undefined) await chrome.tabs.remove(id).catch(() => undefined);
    }
  }
}

/**
 * Use this function to fold one capture's per-page `results` (undefined for a failed page) into the `stored`
 * timeline at `now`. `capturedAt` advances to `started` only when every page succeeded, so a failed page is exported
 * again on the next refresh. Returns undefined when nothing was read and nothing should be written.
 */
export function finishCapture(
  stored: unknown,
  results: readonly (TimelineEntry[] | undefined)[],
  started: number,
  now = Date.now(),
): SavedTimeline | undefined {
  const complete = results.length > 0 && results.every((result) => result !== undefined);
  if (!complete && results.every((result) => !result?.length)) return undefined;
  return mergeTimeline(
    stored,
    results.flatMap((result) => result ?? []),
    now,
    complete ? started : undefined,
  );
}

/**
 * Use this function to export `account`'s timeline with the signed-in session: for each filtered Timeline page from
 * `timelineUrls(since)` (loans and returns, for the years since `since`) it opens the page in a background tab, runs
 * Actions → Export Timeline → Data (json), then closes the tabs it opened. The first page syncs the timeline first.
 * Pages are exported one at a time, so only one Libby tab is added. The results are saved together once all pages
 * finish (see `finishCapture`). Concurrent calls for one account share a capture; never rejects.
 */
export function captureTimeline(account: TimelineAccount, since?: number): Promise<void> {
  const running = capturing.get(account.scope);
  if (running) return running;
  const capture = (async () => {
    captureProblem = "";
    try {
      const started = Date.now();
      const results: (TimelineEntry[] | undefined)[] = [];
      for (const [index, url] of timelineUrls(since).entries()) {
        results.push(await exportTimelinePage(url, index === 0, account));
      }
      const key = timelineKey(account.scope);
      const next = finishCapture((await chrome.storage.local.get(key))[key], results, started);
      if (next) await chrome.storage.local.set({ [key]: next });
    } catch {
      // Without a saved timeline the Shelf reports Returned as unavailable.
    } finally {
      capturing.delete(account.scope);
    }
  })();
  capturing.set(account.scope, capture);
  return capture;
}

/**
 * Use this function to get `account`'s saved timeline, capturing it first on first run and again when it is stale.
 * The timeline earlier versions kept for every identity under one key is discarded.
 */
export async function timelineForShelf(account: TimelineAccount, now = Date.now()): Promise<SavedTimeline | undefined> {
  await chrome.storage.local.remove(LEGACY_TIMELINE_KEY);
  const saved = await savedTimeline(account.scope);
  if (saved && now - saved.updatedAt < TIMELINE_STALE_MS) return saved;
  // Export only the years since the last complete capture; merging keeps the older entries.
  await captureTimeline(account, saved?.capturedAt);
  return (await savedTimeline(account.scope)) ?? saved;
}
