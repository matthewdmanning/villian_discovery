// Opt-in checks of Libby's timeline export against the real, signed-in Libby site. Libby's pages and
// share.libbyapp.com have no authoritative documentation, so these replace fakes of them. See CONTRIBUTING.md.
// Assertions check shape only and print no titles, dates or share links.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openBrowserSession, openSite } from "../../src/discovery/browser.ts";
import { isShareTimelineUrl, timelineUrls } from "../../src/libby/libby-timeline.ts";
import { readReturnedRows } from "../../src/libby/shelf-returned.ts";
import { createTimelineBrowserSource } from "../../src/libby/timeline-browser.ts";
import { readTimelineFromShareUrl } from "../../src/libby/timeline-import.ts";

const LIVE_TIMEOUT_MS = 5 * 60_000;
const browserLive = process.env.LIBBY_LIVE_TIMELINE_TEST === "1";
const shareUrl = process.env.LIBBY_LIVE_TIMELINE_SHARE_URL;
// The title ID of a book this account has returned; the export must include it and the Shelf must list it.
const returnedTitleId = process.env.LIBBY_LIVE_TIMELINE_RETURNED_TITLE_ID;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** Use this function to check that `entries` hold the known returned title, and that the Shelf lists it. */
async function expectKnownReturn(entries) {
  expect(entries.some((entry) => entry.title.titleId === returnedTitleId && /return/i.test(entry.activity ?? ""))).toBe(
    true,
  );
  const read = await readReturnedRows({ timelineLoans: async () => ({ timeline: entries }) });
  expect(read.status).toBe("available");
  expect(read.rows.some((row) => row.id === returnedTitleId)).toBe(true);
}

/** Use this function to check that `entries` look like timeline entries without revealing them. */
function expectTimelineEntries(entries) {
  for (const entry of entries) {
    expect(typeof entry.title.titleId).toBe("string");
    expect(entry.title.text.length).toBeGreaterThan(0);
    expect(Number.isFinite(entry.timestamp)).toBe(true);
  }
}

describe.skipIf(!browserLive)("Libby timeline export in the signed-in browser", () => {
  let session;
  beforeAll(async () => {
    session = await openBrowserSession();
  }, LIVE_TIMEOUT_MS);
  afterAll(async () => {
    await session?.context.close();
  });

  it(
    "exports loans and returns, then refreshes only this year",
    async () => {
      const source = createTimelineBrowserSource(async () => session);

      const first = await source.capture();
      expect(first.length).toBeGreaterThan(0);
      expectTimelineEntries(first);
      expect(returnedTitleId, "Set LIBBY_LIVE_TIMELINE_RETURNED_TITLE_ID").toBeTruthy();
      await expectKnownReturn(first);

      const refresh = await source.capture(Date.now());
      expectTimelineEntries(refresh);
      // A refresh exports this year's pages only: every entry is from this year (a day's slack for time zones),
      // and the full export holds each of them.
      const yearStart = Date.UTC(new Date().getUTCFullYear(), 0, 1) - DAY_MS;
      expect(refresh.every((entry) => entry.timestamp >= yearStart)).toBe(true);
      const exported = new Set(first.map((entry) => `${entry.title.titleId}|${entry.timestamp}`));
      expect(refresh.every((entry) => exported.has(`${entry.title.titleId}|${entry.timestamp}`))).toBe(true);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "runs the extension's export script in Libby's Timeline page",
    async () => {
      const { exportTimelineFromPage } = await import("../../extension/src/timeline-store.ts");
      const [loansUrl] = timelineUrls();
      const page = await openSite(session, loansUrl);
      await page.goto(loansUrl, { waitUntil: "domcontentloaded" });
      await page.getByText("Actions", { exact: true }).first().waitFor({ state: "visible", timeout: 30_000 });

      // The script returns the export link, or clicks Data (json) and Libby opens a tab with it.
      const opened = session.context.waitForEvent("page", { timeout: 30_000 }).catch(() => undefined);
      const link = await page.evaluate(`(${exportTimelineFromPage.toString()})(15000, true)`);
      const popup = link ? undefined : await opened;
      await popup?.waitForLoadState("domcontentloaded").catch(() => undefined);

      expect(isShareTimelineUrl(link ?? popup?.url())).toBe(true);
      await popup?.close();
    },
    LIVE_TIMEOUT_MS,
  );
});

describe.skipIf(!shareUrl)("Libby timeline share link", () => {
  it("reads entries from a real export link", async () => {
    const entries = await readTimelineFromShareUrl(shareUrl);
    expect(entries.length).toBeGreaterThan(0);
    expectTimelineEntries(entries);
    if (returnedTitleId) await expectKnownReturn(entries);
  });
});
