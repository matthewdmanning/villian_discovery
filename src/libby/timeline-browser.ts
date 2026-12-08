import { readFile } from "node:fs/promises";
import type { Download, Page, Response } from "playwright-core";
import { type BrowserSession, openSite } from "../discovery/browser.js";
import { type TimelineEntry, timelineFromResponse, timelineUrls } from "./libby-timeline.js";
import type { TimelineBrowserSource } from "./timeline-store.js";

// Libby's timeline has no API; it is exported from the Timeline page of the signed-in browser session, which is
// assumed to stay open (see docs/research/libby-timeline-github.md). The page's route fields filter the export by
// year, activity and library, so a refresh exports only the years since the previous update.

// Exported so unit tests verify the regex directly.
// FIX: Previous code used double backslashes (/^Data(?:\\s*\\(json\\))?$/i) inside a regex literal,
// which matched literal backslashes instead of whitespace/parentheses and could never match "Data (json)".
export const DATA_EXPORT_LABEL = /^Data(?:\s*\(json\))?$/i;

/** Matches the Actions menu item that syncs this device's timeline with the account (LibbyBookBackup clicks it). */
export const SYNC_TIMELINE_LABEL = /^sync timeline$/i;

const ACTIONS_WAIT_MS = 8_000;
const SYNC_WAIT_MS = 3_000;
const EXPORT_TIMEOUT_MS = 30_000;

/** Use this function to identify a `candidate` tab from Libby; depends on its page URL. */
function isLibbyPage(candidate: Page): boolean {
  try {
    return new URL(candidate.url()).hostname === "libbyapp.com";
  } catch {
    return false;
  }
}

/** Use this function to validate a `raw` export URL before fetching it; depends on `URL`. */
function isShareTimelineUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "share.libbyapp.com";
  } catch {
    return false;
  }
}

/** Use this function to recognize a `response` carrying shared JSON; depends on `isShareTimelineUrl`. */
function isShareJsonResponse(response: Response): boolean {
  if (!isShareTimelineUrl(response.url())) return false;
  try {
    const pathname = new URL(response.url()).pathname.toLowerCase();
    if (pathname.endsWith(".json")) return true;
  } catch {
    return false;
  }
  const contentType = typeof response.headers === "function" ? response.headers()["content-type"] : undefined;
  return typeof contentType === "string" && contentType.toLowerCase().includes("json");
}

/** Use this function to fetch a validated `shareUrl` with `fetchImpl`; never expose the URL in errors. */
async function fetchShareJson(shareUrl: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(shareUrl);
  if (!response.ok) throw new Error(`Libby timeline export returned HTTP ${response.status}.`);
  return response.json();
}

type ExportSignal =
  | { kind: "response"; response: Response }
  | { kind: "popup"; page: Page }
  | { kind: "download"; download: Download };

/**
 * Use this function to export one filtered Timeline page already open in `page`: Actions → Export Timeline →
 * Data (json), reading the JSON however Chromium delivers it. Returns the export's entries.
 */
async function exportPage(
  browser: BrowserSession,
  page: Page,
  fetchImpl: typeof fetch,
  report: (stage: string) => void,
  opened: Page[],
): Promise<TimelineEntry[]> {
  const actions = page.getByText("Actions", { exact: true }).first();
  report("opening Timeline Actions");
  await actions.click();

  report("selecting Export Timeline");
  await page.getByText("Export Timeline", { exact: true }).first().click();

  // Arm all three ways Chromium/Libby can deliver the JSON export before clicking "Data (json)":
  // 1. An in-context network response on share.libbyapp.com
  // 2. A new tab / popup navigating to share.libbyapp.com
  // 3. A file download triggered by Content-Disposition
  report("waiting for the timeline export");
  const waiters: Promise<ExportSignal>[] = [
    browser.context
      .waitForEvent("response", { timeout: EXPORT_TIMEOUT_MS, predicate: isShareJsonResponse })
      .then((response): ExportSignal => ({ kind: "response", response })),
    browser.context
      .waitForEvent("page", { timeout: EXPORT_TIMEOUT_MS })
      .then((popup): ExportSignal => ({ kind: "popup", page: popup })),
  ];
  if (typeof page.waitForEvent === "function") {
    waiters.push(
      page
        .waitForEvent("download", { timeout: EXPORT_TIMEOUT_MS })
        .then((download): ExportSignal => ({ kind: "download", download })),
    );
  }
  // Prevent unhandled rejections from the losing waiters once one branch wins.
  for (const waiter of waiters) void waiter.catch(() => undefined);

  report("selecting Data (json)");
  await page.getByText(DATA_EXPORT_LABEL).first().click();

  report("waiting for the timeline export");
  const signal = await Promise.any(waiters);

  report("reading the timeline export");
  let payload: unknown;
  if (signal.kind === "response") {
    if (!signal.response?.ok()) throw new Error("Export response was not OK.");
    try {
      payload = await signal.response.json();
    } catch {
      // Chromium discards response bodies on navigation downloads; fall back to a plain GET.
      payload = await fetchShareJson(signal.response.url(), fetchImpl);
    }
  } else if (signal.kind === "popup") {
    opened.push(signal.page);
    if (typeof signal.page.waitForLoadState === "function") {
      await signal.page.waitForLoadState("domcontentloaded", { timeout: EXPORT_TIMEOUT_MS }).catch(() => undefined);
    }
    const shareUrl = signal.page.url();
    if (!isShareTimelineUrl(shareUrl)) throw new Error("Export tab did not open a Libby share URL.");
    payload = await fetchShareJson(shareUrl, fetchImpl);
  } else {
    const filePath = await signal.download.path();
    if (filePath) {
      payload = JSON.parse(await readFile(filePath, "utf8")) as unknown;
    } else {
      const shareUrl = signal.download.url();
      if (!isShareTimelineUrl(shareUrl)) throw new Error("Export download did not use a Libby share URL.");
      payload = await fetchShareJson(shareUrl, fetchImpl);
    }
  }

  report("parsing the timeline export");
  return timelineFromResponse(payload);
}

/**
 * Use this function to sync this device's timeline with the account before exporting. Libby keeps the timeline per
 * device, so an export without it can miss activity from other devices. A missing control is skipped.
 */
async function syncTimeline(page: Page): Promise<void> {
  try {
    await page.getByText("Actions", { exact: true }).first().click();
    const sync = page.getByText(SYNC_TIMELINE_LABEL).first();
    if (typeof sync.waitFor === "function") await sync.waitFor({ state: "visible", timeout: SYNC_WAIT_MS });
    await sync.click();
    // The Actions control is re-rendered after a sync; let the page settle before the export reopens it.
    if (typeof page.waitForLoadState === "function") {
      await page.waitForLoadState("networkidle", { timeout: SYNC_WAIT_MS }).catch(() => undefined);
    }
  } catch {
    // Close an open menu so the export starts from the page.
    await page.keyboard?.press("Escape").catch(() => undefined);
  }
}

/**
 * Use this function to export the timeline through `open`, the shared browser session, and optional `fetchImpl`.
 * It syncs once, then exports each filtered Timeline page from `timelineUrls(since)` (loans and returns, for the
 * years since `since`) and returns their entries combined. The open Libby tab is returned to the user's page.
 */
export function createTimelineBrowserSource(
  open: () => Promise<BrowserSession>,
  fetchImpl: typeof fetch = fetch,
): TimelineBrowserSource {
  return {
    async capture(since?: number): Promise<readonly TimelineEntry[]> {
      let stage = "opening the browser session";
      const report = (next: string) => {
        stage = next;
      };
      let page: Page | undefined;
      const opened: Page[] = [];
      let originalUrl: string | undefined;

      try {
        const browser = await open();
        const urls = timelineUrls(since);
        // Reuse an open libbyapp.com tab when present; openSite avoids creating a second Libby tab (a second device).
        const existing = browser.context.pages().find(isLibbyPage);
        if (existing) {
          page = existing;
          originalUrl = existing.url();
        } else {
          stage = "opening Libby";
          page = await openSite(browser, urls[0] as string);
        }

        const entries: TimelineEntry[] = [];
        for (const [index, url] of urls.entries()) {
          stage = "opening Libby's timeline";
          await page.goto(url, { waitUntil: "domcontentloaded" });
          const actions = page.getByText("Actions", { exact: true }).first();
          if (typeof actions.waitFor === "function") {
            await actions.waitFor({ state: "visible", timeout: ACTIONS_WAIT_MS });
          }
          if (index === 0) {
            stage = "syncing Libby's timeline";
            await syncTimeline(page);
          }
          entries.push(...(await exportPage(browser, page, fetchImpl, report, opened)));
          // Close any share.libbyapp.com tab the export opened so refreshes do not leak tabs.
          for (const popup of opened.splice(0)) await popup.close().catch(() => undefined);
        }
        return entries;
      } catch {
        // Never include the share URL or raw Playwright error text (which may echo a URL):
        // report only the failing stage so issues are diagnosable without leaking history access.
        throw new Error(`Could not export Libby's timeline from the browser while ${stage}.`);
      } finally {
        for (const popup of opened) await popup.close().catch(() => undefined);
        // Restore an already-open Libby tab to the page the user was on before capture.
        if (page && originalUrl && page.url() !== originalUrl) {
          await page.goto(originalUrl, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        }
      }
    },
  };
}
