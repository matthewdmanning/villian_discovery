// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "../../ui/node_modules/react/index.js";
import { createRoot } from "../../ui/node_modules/react-dom/client.js";
import { REVIEW_SAVE_DELAY_MS, StoreProvider, useStore } from "../../ui/src/app/store.tsx";
import { demoApi } from "../../ui/src/demo/demo-api.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const PAGE = "42";
const saved = {
  libbyId: PAGE,
  rating: 4.25,
  didNotFinish: false,
  emoji: "😍",
  highlights: ["Writing"],
  audience: ["Mystery"],
  text: "First draft",
};
let root;
let container;

/** Use this component to exercise the review I/O through StoreProvider. Inputs: none; dependencies: `useStore`. */
function ReviewControls() {
  const { reviewDrafts, reviewReady, reviewError, setReviewDraft, flushReviews } = useStore();
  return createElement(
    "div",
    {},
    createElement("p", { role: "status" }, reviewReady ? "Ready" : "Loading"),
    createElement("p", { role: "alert" }, reviewError),
    createElement("output", {}, reviewDrafts[PAGE]?.text ?? ""),
    createElement("button", { onClick: () => setReviewDraft(PAGE, { text: "Revised" }) }, "Edit"),
    createElement("button", { onClick: () => void flushReviews().catch(() => {}) }, "Flush"),
  );
}

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("review I/O in the UI store", () => {
  it("loads saved answers, writes an edit, and restores it after remount", async () => {
    const files = { [PAGE]: saved };
    const reviews = {
      read: vi.fn(async () => structuredClone(files)),
      write: vi.fn(async (draft) => {
        files[draft.libbyId] = structuredClone(draft);
      }),
    };
    const api = { ...demoApi, reviews };
    await act(async () => root.render(createElement(StoreProvider, { api }, createElement(ReviewControls))));
    expect(container.querySelector("output").textContent).toBe("First draft");
    vi.useFakeTimers();
    await act(async () => container.querySelector("button").click());
    await act(async () => container.querySelector("button").click());
    expect(reviews.write).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(REVIEW_SAVE_DELAY_MS));
    vi.useRealTimers();
    expect(reviews.write).toHaveBeenCalledTimes(1);
    expect(reviews.write).toHaveBeenCalledWith({ ...saved, text: "Revised" });
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(StoreProvider, { api }, createElement(ReviewControls))));
    expect(container.querySelector("output").textContent).toBe("Revised");
    expect(container.querySelector('[role="status"]').textContent).toBe("Ready");
  });

  it("shows a failed save instead of claiming the review is stored", async () => {
    const api = {
      ...demoApi,
      reviews: {
        read: async () => ({}),
        write: async () => {
          throw new Error("Disk full");
        },
      },
    };
    await act(async () => root.render(createElement(StoreProvider, { api }, createElement(ReviewControls))));
    await act(async () => container.querySelector("button").click());
    await act(async () => container.querySelectorAll("button")[1].click());
    expect(container.querySelector('[role="alert"]').textContent).toContain("Disk full");
  });
});

describe("review draft saving", () => {
  it("saves a pending edit when the store unmounts", async () => {
    const reviews = { read: async () => ({}), write: vi.fn(async () => {}) };
    const api = { ...demoApi, reviews };
    await act(async () => root.render(createElement(StoreProvider, { api }, createElement(ReviewControls))));
    await act(async () => container.querySelector("button").click());
    await act(async () => root.unmount());
    root = createRoot(container);
    expect(reviews.write).toHaveBeenCalledWith(expect.objectContaining({ text: "Revised" }));
  });
});
