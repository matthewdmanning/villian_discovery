import { readFile } from "node:fs/promises";
import type { Download, Page, Response } from "playwright-core";
import { type BrowserSession, openSite } from "../discovery/browser.js";
import { type TimelineEntry, timelineFromResponse } from "./libby-timeline.js";
import type { TimelineBrowserSource } from "./timeline-store.js";

// Public sources in libby-timeline-github.md cite two browser routes:
// - LibbyBookBackup navigates to /shelf/timeline/all,loans,all
// - Personal Timeline uses /timeline/activities
// Try both in order so a route change on libbyapp.com does not immediately fail.
const TIMELINE_URLS = [
  "https://libbyapp.com/shelf/timeline/all,loans,all",
  "https://libbyapp.com/timeline/activities",
] as const;

// Exported so unit tests verify the regex directly.
// FIX: Previous code used double backslashes (/^Data(?:\\s*\\(json\\))?$/i) inside a regex literal,
// which matched literal backslashes instead of whitespace/parentheses and could never match "Data (json)".
export const DATA_EXPORT_LABEL = /^Data(?:\s*\(json\))?$/i;

const ACTIONS_WAIT_MS = 8_000;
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
 * Use this function to export a timeline through `open`, the shared browser session, and optional `fetchImpl`;
 * depends on `openSite`, `fetchShareJson`, and `timelineFromResponse`.
 */
export function createTimelineBrowserSource(
  open: () => Promise<BrowserSession>,
  fetchImpl: typeof fetch = fetch,
): TimelineBrowserSource {
  return {
    async capture(): Promise<readonly TimelineEntry[]> {
      let stage = "opening the browser session";
      let page: Page | undefined;
      let popup: Page | undefined;
      let originalUrl: string | undefined;

      try {
        // Libby timeline has no documented API; reuse an open libbyapp.com tab when present,
        // or open one via openSite (which avoids creating a second Libby tab).
        const browser = await open();
        const existing = browser.context.pages().find(isLibbyPage);
        if (existing) {
          page = existing;
          originalUrl = existing.url();
        } else {
          stage = "opening Libby";
          page = await openSite(browser, TIMELINE_URLS[0]);
        }

        // Navigate to the timeline route and wait for the SPA's "Actions" button to appear.
        stage = "opening Libby's timeline";
        const actions = page.getByText("Actions", { exact: true }).first();
        let actionsReady = false;
        for (const timelineUrl of TIMELINE_URLS) {
          await page.goto(timelineUrl, { waitUntil: "domcontentloaded" });
          try {
            if (typeof actions.waitFor === "function") {
              await actions.waitFor({ state: "visible", timeout: ACTIONS_WAIT_MS });
            }
            actionsReady = true;
            break;
          } catch {
            // Try the next known timeline route if this one did not render Actions.
          }
        }
        if (!actionsReady) throw new Error("Actions control not found.");

        stage = "opening Timeline Actions";
        await actions.click();

        stage = "selecting Export Timeline";
        await page.getByText("Export Timeline", { exact: true }).first().click();

        // Arm all three ways Chromium/Libby can deliver the JSON export before clicking "Data (json)":
        // 1. An in-context network response on share.libbyapp.com
        // 2. A new tab / popup navigating to share.libbyapp.com
        // 3. A file download triggered by Content-Disposition
        stage = "waiting for the timeline export";
        const waiters: Promise<ExportSignal>[] = [
          browser.context
            .waitForEvent("response", { timeout: EXPORT_TIMEOUT_MS, predicate: isShareJsonResponse })
            .then((response): ExportSignal => ({ kind: "response", response })),
          browser.context
            .waitForEvent("page", { timeout: EXPORT_TIMEOUT_MS })
            .then((opened): ExportSignal => ({ kind: "popup", page: opened })),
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

        stage = "selecting Data (json)";
        await page.getByText(DATA_EXPORT_LABEL).first().click();

        stage = "waiting for the timeline export";
        const signal = await Promise.any(waiters);

        stage = "reading the timeline export";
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
          popup = signal.page;
          if (typeof popup.waitForLoadState === "function") {
            await popup.waitForLoadState("domcontentloaded", { timeout: EXPORT_TIMEOUT_MS }).catch(() => undefined);
          }
          const shareUrl = popup.url();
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

        stage = "parsing the timeline export";
        return timelineFromResponse(payload);
      } catch {
        // Never include the share URL or raw Playwright error text (which may echo a URL):
        // report only the failing stage so issues are diagnosable without leaking history access.
        throw new Error(`Could not export Libby's timeline from the browser while ${stage}.`);
      } finally {
        // Close any share.libbyapp.com popup tab opened by the export so refreshes do not leak tabs.
        if (popup) await popup.close().catch(() => undefined);
        // Restore an already-open Libby tab to the page the user was on before capture.
        if (page && originalUrl && page.url() !== originalUrl) {
          await page.goto(originalUrl, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        }
      }
    },
  };
}
