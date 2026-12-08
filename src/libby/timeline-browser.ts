import { readFile } from "node:fs/promises";
import type { Download, Page, Response } from "playwright-core";
import { type BrowserSession, openSite } from "../discovery/browser.js";
import type { HttpOptions } from "../shared/http.js";
import { sameLibbyAccount } from "./libby-account.js";
import { LibbyClient } from "./libby-client.js";
import { identityFromLibbyStorage, LIBBY_IDENTITY_KEY } from "./libby-storage.js";
import { isShareTimelineUrl, type TimelineEntry, timelineFromResponse, timelineUrls } from "./libby-timeline.js";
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

  // Arm all three ways Chromium/Libby can deliver the JSON export before clicking "Data (json)". Each listens to this
  // Libby page only, and settles only on a validated export, so another tab can neither win nor be closed.
  // 1. A network response on share.libbyapp.com made by this page
  // 2. A popup this page opens on share.libbyapp.com
  // 3. A file download this page starts from share.libbyapp.com
  report("waiting for the timeline export");
  const waiters: Promise<ExportSignal>[] = [
    page
      .waitForEvent("response", { timeout: EXPORT_TIMEOUT_MS, predicate: isShareJsonResponse })
      .then((response): ExportSignal => ({ kind: "response", response })),
    page.waitForEvent("popup", { timeout: EXPORT_TIMEOUT_MS }).then(async (popup): Promise<ExportSignal> => {
      await popup.waitForLoadState("domcontentloaded", { timeout: EXPORT_TIMEOUT_MS }).catch(() => undefined);
      if (!isShareTimelineUrl(popup.url())) throw new Error("The popup is not a Libby export.");
      // Only a validated export tab is ours to close.
      opened.push(popup);
      return { kind: "popup", page: popup };
    }),
    page.waitForEvent("download", { timeout: EXPORT_TIMEOUT_MS }).then((download): ExportSignal => {
      if (!isShareTimelineUrl(download.url())) throw new Error("The download is not a Libby export.");
      return { kind: "download", download };
    }),
  ];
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
    payload = await fetchShareJson(signal.page.url(), fetchImpl);
  } else {
    const filePath = await signal.download.path();
    payload = filePath
      ? (JSON.parse(await readFile(filePath, "utf8")) as unknown)
      : await fetchShareJson(signal.download.url(), fetchImpl);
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

/** Checks that the Libby page a capture uses is signed in to the expected account; throws when it is not. */
export type LibbyAccountCheck = (page: Page) => Promise<void>;

/**
 * Use this function to check a capture page against the account of `identityToken`, the token this tool saved.
 * The browser keeps its own identity token, so the two tokens' accounts are compared by their library cards
 * (`sameLibbyAccount`); a browser signed in to another account would otherwise write that account's history here.
 */
export function createLibbyAccountCheck(identityToken: string, http: HttpOptions): LibbyAccountCheck {
  return async (page) => {
    const browserToken = identityFromLibbyStorage(
      await page.evaluate((key) => localStorage.getItem(key), LIBBY_IDENTITY_KEY),
    );
    if (!browserToken) throw new Error("The browser is not signed in to Libby.");
    const [expected, browser] = await Promise.all([
      new LibbyClient({ ...http, identityToken }).sync(),
      new LibbyClient({ ...http, identityToken: browserToken }).sync(),
    ]);
    if (!sameLibbyAccount(expected, browser)) throw new Error("The browser is signed in to another Libby account.");
  };
}

/**
 * Use this function to export the timeline through `open`, the shared browser session, and optional `fetchImpl`.
 * With `checkAccount`, it first checks that the page is signed in to the expected account. It syncs once, then
 * exports each filtered Timeline page from `timelineUrls(since)` (loans and returns, for the
 * years since `since`) and returns their entries combined. The open Libby tab is returned to the user's page.
 */
export function createTimelineBrowserSource(
  open: () => Promise<BrowserSession>,
  options: { checkAccount?: LibbyAccountCheck; fetchImpl?: typeof fetch } = {},
): TimelineBrowserSource {
  const { checkAccount, fetchImpl = fetch } = options;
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
            // Check before any export, so another account's history is never returned for this one.
            stage = "checking the Libby account";
            await checkAccount?.(page);
            stage = "syncing Libby's timeline";
            await syncTimeline(page);
          }
          entries.push(...(await exportPage(page, fetchImpl, report, opened)));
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
