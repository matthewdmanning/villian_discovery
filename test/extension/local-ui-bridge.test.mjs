// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const LOCAL_UI_ORIGIN = "http://127.0.0.1:8787";
const sendMessage = vi.fn(async () => ({ ok: true, result: "pasted" }));
const postMessage = vi.fn();

vi.stubGlobal("location", { origin: LOCAL_UI_ORIGIN, pathname: "/" });
vi.stubGlobal("chrome", { runtime: { sendMessage } });
Object.defineProperty(window, "postMessage", { value: postMessage, configurable: true });

await import("../../extension/src/local-ui-bridge.iife.ts");

afterEach(() => {
  sendMessage.mockClear();
  postMessage.mockClear();
});

describe("local UI Fable bridge", () => {
  it("forwards an exact-origin request and returns the matching result", async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: LOCAL_UI_ORIGIN,
        data: {
          source: "libby-shelf-ui",
          type: "fable-review",
          requestId: "request-1",
          pageUrl: "https://fable.co/book/dune",
          text: "Good",
        },
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(sendMessage).toHaveBeenCalledWith({
      type: "fable-review",
      requestId: "request-1",
      pageUrl: "https://fable.co/book/dune",
      text: "Good",
    });
    expect(postMessage).toHaveBeenCalledWith(
      {
        source: "libby-shelf-extension",
        type: "fable-review-result",
        requestId: "request-1",
        ok: true,
        result: "pasted",
      },
      LOCAL_UI_ORIGIN,
    );
  });

  it("ignores other origins, other windows, and malformed requests", async () => {
    const data = {
      source: "libby-shelf-ui",
      type: "fable-review",
      requestId: "request-2",
      pageUrl: "https://fable.co/book/dune",
      text: "Good",
    };
    window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://evil.example", data }));
    window.dispatchEvent(new MessageEvent("message", { source: document, origin: LOCAL_UI_ORIGIN, data }));
    window.dispatchEvent(
      new MessageEvent("message", { source: window, origin: LOCAL_UI_ORIGIN, data: { ...data, text: "" } }),
    );
    await Promise.resolve();

    expect(sendMessage).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
  });
});
