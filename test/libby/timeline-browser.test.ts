import { describe, expect, it, vi } from "vitest";
import { timelineUrls } from "../../src/libby/libby-timeline.js";
import {
  createTimelineBrowserSource,
  DATA_EXPORT_LABEL,
  SYNC_TIMELINE_LABEL,
} from "../../src/libby/timeline-browser.js";

const [LOANS_URL, RETURNS_URL] = timelineUrls() as [string, string];
const LABELS = ["Actions", "Sync timeline", "Export Timeline", "Data (json)"];

const entry = (titleId: string, timestamp: number, activity = "Returned") => ({
  title: { titleId, text: `Title ${titleId}` },
  timestamp,
  activity,
});

/** Use this function to find which real label a `getByText` matcher selects. */
function labelFor(matcher: string | RegExp): string {
  const label = LABELS.find((text) => (typeof matcher === "string" ? matcher === text : matcher.test(text)));
  if (!label) throw new Error(`No Libby control matches ${matcher}`);
  return label;
}

/**
 * A fake signed-in session. Each export answers with a share.libbyapp.com response holding `exported(url)` for the
 * Timeline page the tab is on. `missing` labels never appear.
 */
function fakeSession(options: {
  startUrl: string;
  exported?: (url: string) => ReturnType<typeof entry>[];
  missing?: string[];
  exportOk?: boolean;
}) {
  let url = options.startUrl;
  const clicks: string[] = [];
  const page = {
    url: () => url,
    goto: vi.fn(async (next: string) => {
      url = next;
    }),
    waitForLoadState: vi.fn(async () => undefined),
    keyboard: { press: vi.fn(async () => undefined) },
    getByText: (matcher: string | RegExp) => {
      const label = labelFor(matcher);
      const absent = options.missing?.includes(label);
      return {
        first: () => ({
          waitFor: async () => {
            if (absent) throw new Error(`${label} not visible`);
          },
          click: async () => {
            if (absent) throw new Error(`${label} not found`);
            clicks.push(label);
          },
        }),
      };
    },
  };
  const context = {
    pages: () => [page],
    waitForEvent: vi.fn(async (event: string, options_?: { predicate?: (value: unknown) => boolean }) => {
      if (event !== "response") return new Promise<never>(() => {});
      const exportedFrom = url;
      const response = {
        url: () => "https://share.libbyapp.com/data/do-not-leak/libbytimeline-all-loans.json",
        headers: () => ({ "content-type": "application/json" }),
        ok: () => options.exportOk ?? true,
        json: async () => ({ version: 1, timeline: options.exported?.(exportedFrom) ?? [] }),
      };
      expect(options_?.predicate?.(response)).toBe(true);
      return response;
    }),
  };
  const source = createTimelineBrowserSource(async () => ({ context, page }) as never);
  return { page, clicks, source };
}

describe("browser timeline export", () => {
  it("matches the observed Data export and sync labels", () => {
    expect(DATA_EXPORT_LABEL.test("Data")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Data (JSON)")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Spreadsheet")).toBe(false);
    expect(SYNC_TIMELINE_LABEL.test("Sync timeline")).toBe(true);
    expect(SYNC_TIMELINE_LABEL.test("Export Timeline")).toBe(false);
  });

  it("syncs once, exports loans and returns, then restores the user's tab", async () => {
    const { page, clicks, source } = fakeSession({
      startUrl: "https://libbyapp.com/shelf",
      exported: (url) => (url === LOANS_URL ? [entry("1", 10, "Borrowed")] : [entry("2", 20)]),
    });

    const entries = await source.capture();

    expect(entries.map((item) => [item.title.titleId, item.activity])).toEqual([
      ["1", "Borrowed"],
      ["2", "Returned"],
    ]);
    expect(page.goto.mock.calls.map(([url]) => url)).toEqual([LOANS_URL, RETURNS_URL, "https://libbyapp.com/shelf"]);
    expect(clicks).toEqual([
      "Actions",
      "Sync timeline",
      ...["Actions", "Export Timeline", "Data (json)"],
      ...["Actions", "Export Timeline", "Data (json)"],
    ]);
  });

  it("exports only the years since the previous update on a refresh", async () => {
    const since = Date.UTC(2025, 5, 1);
    const { page, source } = fakeSession({ startUrl: "https://libbyapp.com/", exported: () => [entry("3", 30)] });

    await source.capture(since);

    const exported = page.goto.mock.calls.map(([url]) => url).slice(0, -1);
    expect(exported).toEqual(timelineUrls(since));
    expect(exported.every((url) => !url.includes("/all,"))).toBe(true);
  });

  it("exports without syncing when Libby shows no sync control", async () => {
    const { page, clicks, source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      exported: () => [entry("4", 40)],
      missing: ["Sync timeline"],
    });

    expect(await source.capture()).toHaveLength(2);
    expect(page.keyboard.press).toHaveBeenCalledWith("Escape");
    expect(clicks.filter((label) => label === "Data (json)")).toHaveLength(2);
  });

  it("captures a popup share URL via HTTP GET and closes the popup", async () => {
    const closePopup = vi.fn(async () => {});
    const page = {
      url: () => "about:blank",
      goto: vi.fn(async () => {}),
      keyboard: { press: async () => {} },
      getByText: () => ({ first: () => ({ click: async () => {}, waitFor: async () => {} }) }),
    };
    const popup = {
      url: () => "https://share.libbyapp.com/data/secret-token/libbytimeline.json",
      waitForLoadState: async () => {},
      close: closePopup,
    };
    const context = {
      pages: () => [page],
      waitForEvent: vi.fn(async (event: string) => (event === "page" ? popup : new Promise<never>(() => {}))),
    };
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ timeline: [entry("42", 20)] }) }));

    const source = createTimelineBrowserSource(async () => ({ context, page }) as never, fetchImpl as never);

    expect(await source.capture()).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledWith("https://share.libbyapp.com/data/secret-token/libbytimeline.json");
    expect(closePopup).toHaveBeenCalledTimes(2);
  });

  it("reports the failing stage without exposing the share URL", async () => {
    const { source } = fakeSession({ startUrl: "https://libbyapp.com/shelf", exportOk: false });

    const error = await source.capture().then(
      () => undefined,
      (caught: unknown) => caught as Error,
    );

    expect(error?.message).toBe(
      "Could not export Libby's timeline from the browser while reading the timeline export.",
    );
    expect(error?.message).not.toContain("do-not-leak");
  });

  it("reports a missing Actions control on the Timeline page", async () => {
    const { source } = fakeSession({ startUrl: "https://libbyapp.com/", missing: ["Actions"] });

    await expect(source.capture()).rejects.toThrow("while opening Libby's timeline");
  });
});
