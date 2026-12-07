import { describe, expect, it, vi } from "vitest";
import { createTimelineBrowserSource, DATA_EXPORT_LABEL } from "../../src/libby/timeline-browser.js";

function matches(matcher: string | RegExp, text: string): boolean {
  return typeof matcher === "string" ? matcher === text : matcher.test(text);
}

describe("browser timeline export", () => {
  it("matches all observed Data export button labels", () => {
    expect(DATA_EXPORT_LABEL.test("Data")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Data (json)")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Data (JSON)")).toBe(true);
    expect(DATA_EXPORT_LABEL.test("Spreadsheet")).toBe(false);
  });

  it("uses the open Libby tab, matches Data (json), parses loans and restores the tab", async () => {
    let url = "https://libbyapp.com/shelf";
    const click = vi.fn(async () => {});
    const page = {
      url: () => url,
      goto: vi.fn(async (next: string) => {
        url = next;
      }),
      getByText: vi.fn((matcher: string | RegExp) => {
        // Assert the real button labels actually match the locator passed by timeline-browser.ts.
        const matched = ["Actions", "Export Timeline", "Data (json)"].some((label) => matches(matcher, label));
        expect(matched).toBe(true);
        return { first: () => ({ click, waitFor: async () => {} }) };
      }),
    };
    const response = {
      url: () => "https://share.libbyapp.com/data/example/timeline.json",
      ok: () => true,
      json: async () => ({
        timeline: [{ title: { titleId: "1", text: "Example magazine" }, timestamp: 10, activity: "Borrowed" }],
      }),
    };
    const context = {
      pages: () => [page],
      waitForEvent: vi.fn(async (event: string, options?: { predicate?: (v: typeof response) => boolean }) => {
        if (event === "response") {
          expect(options?.predicate?.(response)).toBe(true);
          return response;
        }
        return new Promise<never>(() => {});
      }),
    };
    const source = createTimelineBrowserSource(async () => ({ context, page }) as never);
    expect(await source.capture()).toEqual([
      { title: { titleId: "1", text: "Example magazine" }, timestamp: 10, activity: "Borrowed" },
    ]);
    expect(click).toHaveBeenCalledTimes(3);
    expect(page.goto).toHaveBeenLastCalledWith("https://libbyapp.com/shelf", { waitUntil: "domcontentloaded" });
  });

  it("opens Libby when no Libby tab is open and captures a popup share URL via HTTP GET", async () => {
    let url = "about:blank";
    const closePopup = vi.fn(async () => {});
    const page = {
      url: () => url,
      goto: vi.fn(async (next: string) => {
        url = next;
      }),
      getByText: () => ({ first: () => ({ click: async () => {}, waitFor: async () => {} }) }),
    };
    const popup = {
      url: () => "https://share.libbyapp.com/data/secret-token/libbytimeline.json",
      waitForLoadState: async () => {},
      close: closePopup,
    };
    const context = {
      pages: () => [page],
      waitForEvent: vi.fn(async (event: string) => {
        if (event === "page") return popup;
        return new Promise<never>(() => {});
      }),
    };
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        timeline: [{ title: { titleId: "42", text: "Piranesi" }, timestamp: 20, activity: "Returned" }],
      }),
    }));

    const source = createTimelineBrowserSource(async () => ({ context, page }) as never, fetchImpl as never);
    expect(await source.capture()).toEqual([
      { title: { titleId: "42", text: "Piranesi" }, timestamp: 20, activity: "Returned" },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith("https://share.libbyapp.com/data/secret-token/libbytimeline.json");
    expect(closePopup).toHaveBeenCalledOnce();
  });

  it("reports the failing stage without exposing the share URL", async () => {
    const secretUrl = "https://share.libbyapp.com/data/do-not-leak/timeline.json";
    const page = {
      url: () => "https://libbyapp.com/shelf",
      goto: vi.fn(async () => {}),
      getByText: () => ({ first: () => ({ click: async () => {}, waitFor: async () => {} }) }),
    };
    const context = {
      pages: () => [page],
      waitForEvent: async (event: string) =>
        event === "response" ? { url: () => secretUrl, ok: () => false } : new Promise<never>(() => {}),
    };
    let caught: unknown;
    try {
      await createTimelineBrowserSource(async () => ({ context, page }) as never).capture();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain("while reading the timeline export");
    expect((caught as Error).message).not.toContain("do-not-leak");
  });
});
