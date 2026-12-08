import type { Page, Response } from "playwright-core";
import { type BrowserSession, openSite } from "../discovery/browser.js";
import { type TimelineEntry, timelineUrls } from "./libby-timeline.js";
import { MAX_TIMELINE_CHARS, mayHoldTimeline, readTimelineStorage, timelineFromTexts } from "./timeline-page.js";
import type { TimelineBrowserSource } from "./timeline-store.js";

// Libby's timeline has no API (GET sentry.libbyapp.com/timeline/... answers 404 unrecognized_route). The data is
// read from the signed-in libbyapp.com page in the shared browser session, which is assumed to stay open and signed
// in. The Timeline page's route fields (year, activity, library) narrow a refresh to the years since the last one.

/** How long one timeline page may take to load and go quiet. */
const LOAD_TIMEOUT_MS = 20_000;

/** Use this function to identify a `candidate` tab on libbyapp.com from its page URL. */
function isLibbyPage(candidate: Page): boolean {
  try {
    return new URL(candidate.url()).hostname === "libbyapp.com";
  } catch {
    return false;
  }
}

/** Use this function to keep only `response`s from Libby's own hosts that declare JSON. */
function isLibbyJson(response: Response): boolean {
  let host: string;
  try {
    host = new URL(response.url()).hostname;
  } catch {
    return false;
  }
  if (host !== "libbyapp.com" && !host.endsWith(".libbyapp.com") && !host.endsWith(".overdrive.com")) return false;
  const type = response.headers()["content-type"] ?? "";
  return type.toLowerCase().includes("json");
}

/**
 * Use this function to read the timeline through `open`, the shared browser session. It loads each filtered Timeline
 * page from `timelineUrls` in the open Libby tab (or opens one), keeps timeline-shaped JSON the page receives, then
 * reads the page's storage. The tab is returned to the page the user was on.
 */
export function createTimelineBrowserSource(open: () => Promise<BrowserSession>): TimelineBrowserSource {
  return {
    async capture(since?: number): Promise<readonly TimelineEntry[]> {
      let stage = "opening the browser session";
      let page: Page | undefined;
      let originalUrl: string | undefined;
      let detach: (() => void) | undefined;

      try {
        const browser = await open();
        const existing = browser.context.pages().find(isLibbyPage);
        const urls = timelineUrls(since);
        if (existing) {
          page = existing;
          originalUrl = existing.url();
        } else {
          stage = "opening Libby";
          page = await openSite(browser, urls[0] as string);
        }

        let received = 0;
        const bodies: Promise<string | undefined>[] = [];
        const onResponse = (response: Response) => {
          if (!isLibbyJson(response)) return;
          bodies.push(
            response.text().then(
              (text) => {
                if (!mayHoldTimeline(text) || received + text.length > MAX_TIMELINE_CHARS) return undefined;
                received += text.length;
                return text;
              },
              () => undefined,
            ),
          );
        };
        browser.context.on("response", onResponse);
        detach = () => browser.context.off("response", onResponse);

        const loaded = page;
        const entries: TimelineEntry[] = [];
        for (const url of urls) {
          stage = "loading Libby's timeline";
          // A full load makes the page request its data again; a page that never goes quiet is read as it stands.
          await loaded.goto(url, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS }).catch(() => undefined);
          await loaded.waitForLoadState("networkidle", { timeout: LOAD_TIMEOUT_MS }).catch(() => undefined);

          stage = "reading Libby's timeline";
          const texts = (await Promise.all(bodies.splice(0))).filter((text): text is string => !!text);
          texts.push(...(await loaded.evaluate(readTimelineStorage, MAX_TIMELINE_CHARS)));
          entries.push(...timelineFromTexts(texts));
        }
        // A first read that finds nothing means the data was not found; a refresh may have no new activity.
        if (!entries.length && since === undefined) throw new Error("No timeline data found.");
        return entries;
      } catch {
        // Raw Playwright errors can echo page URLs; report only the failing stage.
        throw new Error(`Could not read Libby's timeline from the browser while ${stage}.`);
      } finally {
        detach?.();
        if (page && originalUrl && page.url() !== originalUrl) {
          await page.goto(originalUrl, { waitUntil: "domcontentloaded" }).catch(() => undefined);
        }
      }
    },
  };
}
