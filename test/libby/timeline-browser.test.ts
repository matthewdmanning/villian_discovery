import { describe, expect, it, vi } from "vitest";
import { createTimelineBrowserSource, TIMELINE_URLS } from "../../src/libby/timeline-browser.js";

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
        url === TIMELINE_URLS[0]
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

    expect(entries.map((item) => item.title.titleId)).toEqual(["3"]);
    // Found on the first route, so the second is not loaded.
    expect(page.goto).not.toHaveBeenCalledWith(TIMELINE_URLS[1], expect.anything());
  });

  it("tries the second timeline route when the first holds no timeline", async () => {
    const { page, source } = fakeSession({
      startUrl: "https://libbyapp.com/",
      served: (url) =>
        url === TIMELINE_URLS[1] ? [response("https://libbyapp.com/timeline", timelineJson(entry("4", 40)))] : [],
    });

    const entries = await source.capture();

    expect(entries.map((item) => item.title.titleId)).toEqual(["4"]);
    expect(page.goto).toHaveBeenCalledWith(TIMELINE_URLS[1], expect.objectContaining({ waitUntil: "load" }));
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
