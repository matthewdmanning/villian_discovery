// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMessage = vi.fn(async () => undefined);
vi.stubGlobal("chrome", { runtime: { sendMessage } });

const { TIMELINE_MESSAGE_TYPE, TIMELINE_POST_SOURCE } = await import("../../extension/src/timeline-messages.ts");
await import("../../extension/src/timeline-relay.ts");

const entry = (titleId) => ({ title: { text: `Title ${titleId}`, titleId }, timestamp: 1, activity: "Returned" });
const sentIds = () => sendMessage.mock.calls.flatMap(([message]) => message.entries.map((item) => item.title.titleId));

beforeEach(() => {
  vi.useFakeTimers();
  sendMessage.mockClear();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("timeline relay", () => {
  it("forwards timeline entries the capture script posts from the page", () => {
    const text = JSON.stringify({ timeline: [entry("1")] });
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: location.origin,
        data: { source: TIMELINE_POST_SOURCE, text },
      }),
    );

    expect(sendMessage).toHaveBeenCalledWith({ type: TIMELINE_MESSAGE_TYPE, entries: [entry("1")] });
  });

  it("ignores posts with another source or text that is not a timeline", () => {
    const post = (data) =>
      window.dispatchEvent(new MessageEvent("message", { source: window, origin: location.origin, data }));
    post({ source: "other", text: JSON.stringify([entry("1")]) });
    post({ source: TIMELINE_POST_SOURCE, text: "not json" });
    post({ source: TIMELINE_POST_SOURCE, text: JSON.stringify({ loans: [] }) });

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("reads the timeline from the page's storage after the page loads", async () => {
    localStorage.setItem("timeline", JSON.stringify([entry("2"), entry("3")]));

    window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sendMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);

    expect(sentIds()).toEqual(["2", "3"]);
  });
});
