import { describe, expect, it, vi } from "vitest";
import { timelineUrls } from "../../src/libby/libby-timeline.js";
import { createTimelineBrowserSource } from "../../src/libby/timeline-browser.js";

const [LOANS_URL, RETURNS_URL] = timelineUrls() as [string, string];

const entry = (titleId: string, timestamp: number) => ({
  title: { titleId, text: `Title ${titleId}` },
  timestamp,
  activity: "Returned",
});
const timelineJson = (...entries: ReturnType<typeof entry>[]) => JSON.stringify({ timeline: entries });

interface FakeResponse {
  url: () => string;
  headers: () => Record<string, string>;
  text: () => Promise<string>;
}
const response = (url: string, body: string, type = "application/json"): FakeResponse => ({
  url: () => url,
  headers: () => ({ "content-type": type }),
  text: async () => body,
});

/** A fake session: each `goto` emits the responses `served` gives for that URL; `stored` is the page's storage. */
function fakeSession(options: {
  startUrl: string;
  served?: (url: string) => FakeResponse[];
  stored?: (url: string) => string[];
  failGoto?: boolean;
}) {
  let url = options.startUrl;
  const listeners = new Set<(response: FakeResponse) => void>();
  const page = {
    url: () => url,
    goto: vi.fn(async (next: string) => {
      if (options.failGoto) throw new Error(`navigation to ${next} failed`);
      url = next;
      for (const served of options.served?.(next) ?? []) for (const listener of listeners) listener(served);
    }),
    waitForLoadState: vi.fn(async () => undefined),
    evaluate: vi.fn(async () => options.stored?.(url) ?? []),
  };
  const context = {
    pages: () => [page],
    on: vi.fn((_event: string, listener: (response: FakeResponse) => void) => listeners.add(listener)),
    off: vi.fn((_event: string, listener: (response: FakeResponse) => void) => listeners.delete(listener)),
  };
  const source = createTimelineBrowserSource(async () => ({ context, page }) as never);
  return { page, context, listeners, source };
}

describe("browser timeline source", () => {
  it("reads timeline JSON the page receives, then restores the user's tab", async () => {
    const { page, listeners, source } = fakeSession({
      startUrl: "https://libbyapp.com/shelf",
      served: (url) =>
        url === LOANS_URL
          ? [
              response("https://sentry.libbyapp.com/chip/sync", JSON.stringify({ loans: [] })),
              response("https://libbyapp.com/some/data", timelineJson(entry("1", 10), entry("2", 20))),
              // Not from Libby: ignored even though it is timeline-shaped.
              response("https://example.com/data", timelineJson(entry("9", 90))),
            ]
          : [],
    });

    const entries = await source.capture();

    expect(entries.map((item) => item.title.titleId)).toEqual(["1", "2"]);
    expect(page.goto).toHaveBeenLastCalledWith("https://libbyapp.com/shelf", { waitUntil: "domcontentloaded" });
    expect(listeners.size).toBe(0);
  });

  it("reads the timeline from the page's storage when no response carries it", async () => {
    const { page, source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      stored: () => [JSON.stringify({ unrelated: true }), JSON.stringify([entry("3", 30)])],
    });

    const entries = await source.capture();

    // Storage is read on both filtered pages; the repeat is removed when the entries are merged.
    expect(entries.map((item) => item.title.titleId)).toEqual(["3", "3"]);
    expect(page.goto).toHaveBeenCalledWith(RETURNS_URL, expect.anything());
  });

  it("reads loans and returns from their filtered pages on the first read", async () => {
    const { page, source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      served: (url) => [
        response("https://libbyapp.com/timeline", timelineJson(entry(url === LOANS_URL ? "4" : "5", 40))),
      ],
    });

    const entries = await source.capture();

    expect(entries.map((item) => item.title.titleId)).toEqual(["4", "5"]);
    expect(page.goto.mock.calls.map(([url]) => url)).toEqual([LOANS_URL, RETURNS_URL, "https://libbyapp.com/"]);
  });

  it("refreshes only the years since the previous update", async () => {
    const since = Date.now() - 1_000;
    const { page, source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      served: () => [response("https://libbyapp.com/timeline", timelineJson(entry("6", 60)))],
    });

    await source.capture(since);

    const loaded = page.goto.mock.calls.map(([url]) => url).slice(0, -1);
    expect(loaded).toEqual(timelineUrls(since));
    expect(loaded.every((url) => !url.includes("/all,"))).toBe(true);
  });

  it("treats a refresh with no new activity as empty, not as a failure", async () => {
    const { source } = fakeSession({ startUrl: "https://libbyapp.com/" });

    expect(await source.capture(Date.now() - 1_000)).toEqual([]);
  });

  it("ignores responses that do not declare JSON", async () => {
    const { source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      served: () => [response("https://libbyapp.com/page", timelineJson(entry("5", 50)), "text/html")],
    });

    await expect(source.capture()).rejects.toThrow("Could not read Libby's timeline from the browser");
  });

  it("reports the failing stage without page URLs or raw errors", async () => {
    const { source, listeners } = fakeSession({ startUrl: "https://libbyapp.com/shelf/secret-path" });

    const error = await source.capture().then(
      () => undefined,
      (caught: unknown) => caught as Error,
    );

    expect(error?.message).toBe("Could not read Libby's timeline from the browser while reading Libby's timeline.");
    expect(error?.message).not.toContain("secret-path");
    expect(listeners.size).toBe(0);
  });
});
