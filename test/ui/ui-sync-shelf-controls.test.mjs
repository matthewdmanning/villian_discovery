// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYNC_FALLBACKS } from "../../src/sync/sync-config.ts";
import { act, createElement } from "../../ui/node_modules/react/index.js";
import { createRoot } from "../../ui/node_modules/react-dom/client.js";
import { StoreProvider, useStore } from "../../ui/src/app/store.tsx";
import { demoApi } from "../../ui/src/demo/demo-api.ts";
import { Reviews } from "../../ui/src/features/reviews/Reviews.tsx";
import { fableBookFor } from "../../ui/src/features/sync/PastCheckouts.tsx";
import { loanTimeLeft, SyncScreen } from "../../ui/src/features/sync/Sync.tsx";
import { copyAndOpen } from "../../ui/src/shared/SyncReview.tsx";
import { screens } from "../../ui/src/shared/spec.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const DUNE_PAGE = "https://fable.co/book/dune-dune-1-by-frank-herbert-0441172717";
let root;
let container;

const flush = () => act(async () => {});
const settle = async () => {
  for (let i = 0; i < 20 && !container.querySelector('[role="tabpanel"][aria-label="Shelf"]'); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  // Short steps let React flush between loads that start one after another, like cards and then past checkouts.
  for (let i = 0; i < 12; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
};
const click = (el) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const button = (label) => [...container.querySelectorAll("button")].find((el) => el.textContent.trim() === label);
const line = (title) =>
  [...container.querySelectorAll('section[aria-label="Checked out"] li')].find((el) =>
    el.querySelector(".font-display")?.textContent.startsWith(title),
  );
function type(textarea, value) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

async function mount(props = {}, api = {}) {
  const fake = { ...demoApi, getSyncSettings: vi.fn(async () => ({ ...SYNC_FALLBACKS })), ...api };
  await act(async () => {
    root.render(createElement(StoreProvider, { api: fake }, createElement(SyncScreen, props)));
  });
  await settle();
  return fake;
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

describe("Sync screen layout", () => {
  it("comes first in the navigation as Sync, with its title for screen readers only", async () => {
    expect(screens[0]).toMatchObject({ id: "sync", title: "Sync" });
    await mount();
    const header = container.querySelector("#sync-title").closest("header");
    expect(header.className).toContain("sr-only");
    expect(container.querySelector('[role="tablist"]').className).toContain("tabs-lg");
    expect(button("Gather data")).toBeTruthy();
    expect(button("Preview changes")).toBeUndefined();
  });

  it("shows the enabled screens in the navigation", () => {
    expect(screens.map((s) => s.id)).toEqual(["sync", "reviews", "shelf", "awards", "search", "player"]);
  });

  it("keeps library cards in the Settings tab", async () => {
    await mount();
    expect(container.textContent).not.toContain("Library cards");
    await click([...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent === "Settings"));
    for (let i = 0; i < 10 && !container.querySelector('input[aria-label="Use Main"]'); i++) await flush();
    const panel = container.querySelector('[role="tabpanel"][aria-label="Settings"]');
    expect(panel.textContent).toContain("Your sync settings");
    expect(panel.textContent).toContain("Library cards");
    expect(panel.querySelector('input[aria-label="Use Main"]')).not.toBeNull();
  });

  it("shows author, narrator and days left under the title, and links both apps", async () => {
    await mount({ openLoan: vi.fn(async () => {}) });
    const dune = line("Dune");
    expect(dune.textContent).toContain("Frank Herbert · Narrated by Scott Brick · 9 days left");
    const fable = [...dune.querySelectorAll("a")].find((a) => a.textContent.startsWith("Open in Fable"));
    expect(fable.getAttribute("href")).toBe(DUNE_PAGE);
    expect(fable.getAttribute("target")).toBe("_blank");
  });

  it("says by the progress change when Fable progress cannot be written", async () => {
    const previewSync = vi.fn(async (options) => {
      const plan = await demoApi.previewSync(options);
      return {
        ...plan,
        operations: plan.operations.map((operation) =>
          operation.field === "readingProgress" ? { ...operation, blocked: "Fable progress is read-only" } : operation,
        ),
      };
    });
    await mount({}, { previewSync });
    const dune = line("Dune");
    expect(dune.textContent).toMatch(/\+80%\s*Blocked: Fable progress is read-only/);
    expect([...dune.querySelectorAll("details li")].some((li) => /progress/i.test(li.textContent))).toBe(false);
  });

  it("marks unsynced books in yellow without a badge, and drops the change once synced", async () => {
    await mount();
    expect(container.textContent).not.toContain("Needs sync");
    const dune = line("Dune");
    expect(dune.className).toContain("bg-warning/10");
    expect(dune.textContent).toContain("(needs sync)");
    expect(dune.textContent).toMatch(/\+80%/);
    // Progress shows on the line only, never in the pulldown.
    expect([...dune.querySelectorAll("details li")].some((li) => /progress/i.test(li.textContent))).toBe(false);

    for (const box of container.querySelectorAll('input[type="checkbox"]'))
      if (!box.checked && !box.disabled) await click(box);
    await click(button("Apply demo changes"));
    await settle();
    const synced = line("Dune");
    expect(synced.textContent).not.toMatch(/\+80%/);
    expect(synced.textContent).toContain("100%");
  });
});

describe("Fable review", () => {
  it("skips extension review answers and exits without posting", async () => {
    const postReview = vi.fn();
    function ReviewHarness() {
      const { screen } = useStore();
      return screen === "reviews"
        ? createElement(Reviews, { showStepNavigation: false, postReview })
        : createElement(SyncScreen);
    }
    await act(async () => root.render(createElement(StoreProvider, { api: demoApi }, createElement(ReviewHarness))));
    await settle();
    await click([...line("Dune").querySelectorAll("button")].find((el) => el.textContent === "Review Dune"));
    expect(button("Skip")).toBeUndefined();
    await click(container.querySelector('input[name="rating"][value="3.25"]'));
    await click(button("Next"));
    await click(container.querySelector('input[name="emoji"]'));
    await click(button("Skip"));
    await click(button("Back"));
    expect(container.querySelector('input[name="emoji"]').checked).toBe(false);
    for (let i = 0; i < 8; i++) await click(button("Skip"));
    expect(container.textContent).toContain("Choose a book");
    expect(postReview).not.toHaveBeenCalled();
  });
  it("keeps extension review choices across the new pages", async () => {
    function ReviewHarness() {
      const { screen } = useStore();
      return screen === "reviews" ? createElement(Reviews, { showStepNavigation: false }) : createElement(SyncScreen);
    }
    await act(async () => root.render(createElement(StoreProvider, { api: demoApi }, createElement(ReviewHarness))));
    await settle();
    await click([...line("Dune").querySelectorAll("button")].find((el) => el.textContent === "Review Dune"));
    await click(container.querySelector('input[name="rating"][value="3"]'));
    await click(button("Next"));
    await click(button("Next"));
    expect(container.textContent).toContain("How spicy was this book?");
    await click(container.querySelector('input[name="spice"][value="Medium"]'));
    for (const [heading, field] of [
      ["Characters", "characters"],
      ["Content", "content"],
      ["Plot", "plot"],
      ["Setting", "setting"],
      ["Writing Style", "writingStyle"],
    ]) {
      await click(button("Next"));
      expect(container.querySelector("h2").textContent).toBe(heading);
      const choices = container.querySelectorAll(`input[name="${field}"]`);
      await click(choices[0]);
      await click(choices[1]);
      expect(choices[0].checked && choices[1].checked).toBe(true);
      expect(choices[0].closest("label").querySelector('[aria-hidden="true"]')).toBeNull();
    }
    await click(button("Back"));
    await click(button("Next"));
    expect(container.querySelector('input[name="writingStyle"]').checked).toBe(true);
  });
  it("opens a book's review on the separate screen", async () => {
    await mount();
    expect(line("Dune").querySelector("textarea")).toBeNull();
    expect([...line("Dune").querySelectorAll("button")].some((el) => el.textContent === "Review Dune")).toBe(true);
  });

  it("keeps quarter-star and question choices while moving through the review", async () => {
    const postReview = vi.fn(async () => "pasted");
    function ReviewHarness() {
      const { screen } = useStore();
      return screen === "reviews" ? createElement(Reviews, { postReview }) : createElement(SyncScreen);
    }
    await act(async () => root.render(createElement(StoreProvider, { api: demoApi }, createElement(ReviewHarness))));
    await settle();
    await click([...line("Dune").querySelectorAll("button")].find((el) => el.textContent === "Review Dune"));
    expect(container.textContent).toContain("How would you rate it?");
    const rating = container.querySelector('input[name="rating"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(rating, "0");
      rating.dispatchEvent(new Event("input", { bubbles: true }));
      rating.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Next"));
    expect(container.textContent).toContain("Choose a star rating to continue.");
    expect(container.textContent).toContain("How would you rate it?");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(rating, "3.25");
      rating.dispatchEvent(new Event("input", { bubbles: true }));
      rating.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(container.querySelector('input[name="didNotFinish"]'));
    expect(container.textContent).toContain("3.25 of 5 stars");
    expect(container.querySelector('input[name="didNotFinish"]').checked).toBe(true);
    await click(button("Next"));
    expect(container.querySelectorAll('input[name="emoji"]')).toHaveLength(24);
    await click(container.querySelector('input[value="😍"]'));
    expect(container.querySelector('input[value="😍"]').checked).toBe(true);
    await click(button("Next"));
    await click(container.querySelector('input[value="Characters"]'));
    await click(container.querySelector('input[value="Writing"]'));
    expect(container.querySelector('input[value="Characters"]').checked).toBe(true);
    expect(container.querySelector('input[value="Writing"]').checked).toBe(true);
    await click(button("Next"));
    await click(container.querySelector('input[value="Mystery"]'));
    await click(button("Next"));
    await act(async () => type(container.querySelector('textarea[name="review"]'), "  A desert epic.  "));
    await click(button("Back"));
    expect(container.querySelector('input[value="Mystery"]').checked).toBe(true);
    await click(button("Next"));
    expect(container.querySelector('textarea[name="review"]').value).toBe("  A desert epic.  ");
    await click(button("Open review in Fable"));
    expect(postReview).toHaveBeenCalledExactlyOnceWith(DUNE_PAGE, "A desert epic.");
  });

  it("outside the extension, copies the review and opens the page", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await expect(copyAndOpen(DUNE_PAGE, "Good")).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith("Good");
    expect(open).toHaveBeenCalledWith(DUNE_PAGE, "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  it("outside the extension, asks for a manual copy when the clipboard refuses", async () => {
    const writeText = vi.fn(async () => Promise.reject(new Error("Denied")));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await expect(copyAndOpen(DUNE_PAGE, "Good")).resolves.toBe("manual");
    expect(open).toHaveBeenCalledOnce();
    open.mockRestore();
  });

  it("uses the local extension bridge without opening a duplicate Fable tab", async () => {
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation((message) => {
      queueMicrotask(() =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source: window,
            origin: "http://127.0.0.1:8787",
            data: {
              source: "libby-shelf-extension",
              type: "fable-review-result",
              requestId: message.requestId,
              ok: true,
              result: "pasted",
            },
          }),
        ),
      );
    });

    await expect(copyAndOpen(DUNE_PAGE, "Good")).resolves.toBe("pasted");
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ source: "libby-shelf-ui", type: "fable-review", pageUrl: DUNE_PAGE, text: "Good" }),
      "http://127.0.0.1:8787",
    );
    expect(open).not.toHaveBeenCalled();
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
  });

  it("reports a copied review when the extension can only paste by hand", async () => {
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation((message) => {
      queueMicrotask(() =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source: window,
            origin: "http://127.0.0.1:8787",
            data: {
              source: "libby-shelf-extension",
              type: "fable-review-result",
              requestId: message.requestId,
              ok: true,
              result: "manual",
            },
          }),
        ),
      );
    });

    await expect(copyAndOpen(DUNE_PAGE, "Good")).resolves.toBe("copied");
    expect(open).not.toHaveBeenCalled();
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
  });

  it("falls back to opening Fable when the extension reports an error", async () => {
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation((message) => {
      queueMicrotask(() =>
        window.dispatchEvent(
          new MessageEvent("message", {
            source: window,
            origin: "http://127.0.0.1:8787",
            data: {
              source: "libby-shelf-extension",
              type: "fable-review-result",
              requestId: message.requestId,
              ok: false,
              error: "Bridge unavailable",
            },
          }),
        ),
      );
    });

    await expect(copyAndOpen(DUNE_PAGE, "Good")).resolves.toBe("copied");
    expect(open).toHaveBeenCalledWith(DUNE_PAGE, "_blank", "noopener,noreferrer");
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
  });

  it("waits for a slow extension handoff once the extension acknowledges the request", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const reply = (requestId, fields) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: window,
          origin: "http://127.0.0.1:8787",
          data: { source: "libby-shelf-extension", requestId, ...fields },
        }),
      );
    let requestId = "";
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation((message) => {
      requestId = message.requestId;
      queueMicrotask(() => reply(requestId, { type: "fable-review-received" }));
    });

    const pending = copyAndOpen(DUNE_PAGE, "Good");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(open).not.toHaveBeenCalled();
    reply(requestId, { type: "fable-review-result", ok: true, result: "pasted" });
    await expect(pending).resolves.toBe("pasted");
    expect(open).not.toHaveBeenCalled();
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("opens no second tab when the extension fails after taking the request", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const reply = (requestId, fields) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: window,
          origin: "http://127.0.0.1:8787",
          data: { source: "libby-shelf-extension", requestId, ...fields },
        }),
      );
    let requestId = "";
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation((message) => {
      requestId = message.requestId;
      queueMicrotask(() => reply(requestId, { type: "fable-review-received" }));
    });

    const pending = copyAndOpen(DUNE_PAGE, "Good");
    await vi.advanceTimersByTimeAsync(10_000);
    reply(requestId, { type: "fable-review-result", ok: false, error: "Fable did not load" });
    await expect(pending).resolves.toBe("copied");
    expect(open).not.toHaveBeenCalled();
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("falls back when the local extension does not answer", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { origin: "http://127.0.0.1:8787" });
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const postMessage = vi.spyOn(window, "postMessage").mockImplementation(() => {});

    const pending = copyAndOpen(DUNE_PAGE, "Good");
    await vi.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toBe("copied");
    expect(open).toHaveBeenCalledWith(DUNE_PAGE, "_blank", "noopener,noreferrer");
    postMessage.mockRestore();
    open.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});

describe("Past checkouts", () => {
  it("sits right below the checkouts, skips current loans and shows each book's Fable state", async () => {
    await mount();
    const sections = [...container.querySelectorAll("section[aria-label]")].map((el) => el.getAttribute("aria-label"));
    expect(sections.indexOf("Past checkouts")).toBe(sections.indexOf("Checked out") + 1);
    const list = container.querySelector('ul[aria-label="Past checkouts list"]');
    expect(list.className).toContain("max-h-[10.5rem]");
    expect(list.className).toContain("overflow-y-auto");
    const rows = [...list.querySelectorAll("li")];
    expect(rows.map((li) => li.querySelector(".font-display").textContent)).toEqual([
      "Piranesi",
      "Kindred",
      "The Left Hand of Darkness",
      "The Night Circus",
    ]);
    expect(rows[0].textContent).toContain("In Progress");
    expect(rows[0].querySelector("a").getAttribute("href")).toBe(
      "https://fable.co/book/piranesi-by-susanna-clarke-163557563X",
    );
    expect(rows[1].textContent).toContain("Not in Fable");
  });

  it("explains a missing Borrowed tag and retries a failed read", async () => {
    await mount({}, { pastCheckouts: vi.fn(async () => ({ status: "unavailable", reason: "No Borrowed tag." })) });
    expect(container.querySelector('section[aria-label="Past checkouts"]').textContent).toContain("No Borrowed tag.");

    await act(async () => root.unmount());
    root = createRoot(container);
    const pastCheckouts = vi
      .fn()
      .mockRejectedValueOnce(new Error("Libby is down"))
      .mockResolvedValue({ status: "available", source: "borrowed-tag", items: [] });
    await mount({}, { pastCheckouts });
    const section = container.querySelector('section[aria-label="Past checkouts"]');
    expect(section.textContent).toContain("Could not load past checkouts: Libby is down");
    await click([...section.querySelectorAll("button")].find((el) => el.textContent === "Retry"));
    await flush();
    expect(section.textContent).toContain("No past checkouts");
  });

  it("reloads when gathering data, so a new Borrowed title shows", async () => {
    const piranesi = { id: "1", title: "Piranesi", author: "Clarke, Susanna" };
    const kindred = { id: "2", title: "Kindred", author: "Butler, Octavia E." };
    const pastCheckouts = vi
      .fn()
      .mockResolvedValueOnce({ status: "available", source: "borrowed-tag", items: [piranesi] })
      .mockResolvedValue({ status: "available", source: "borrowed-tag", items: [kindred, piranesi] });
    await mount({}, { pastCheckouts });
    const titles = () =>
      [...container.querySelectorAll('ul[aria-label="Past checkouts list"] .font-display')].map((el) => el.textContent);
    expect(titles()).toEqual(["Piranesi"]);
    await click(button("Gather data"));
    await settle();
    expect(pastCheckouts).toHaveBeenCalledTimes(2);
    expect(titles()).toEqual(["Kindred", "Piranesi"]);
  });

  it("matches Libby's sort names to Fable authors", () => {
    const fable = [{ bookId: "fable:1", title: "Piranesi: A Novel", author: "Susanna Clarke", fields: {} }];
    expect(fableBookFor({ title: "Piranesi", author: "Clarke, Susanna" }, fable)).toBe(fable[0]);
    expect(fableBookFor({ title: "Piranesi", author: "Seghers, Pierre" }, fable)).toBeUndefined();
  });
});

describe("loanTimeLeft", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  it("counts whole days left, and says when a loan is due today", () => {
    expect(loanTimeLeft("2026-12-07T11:00:00Z", now)).toBe("9 days left");
    expect(loanTimeLeft("2026-11-29T11:00:00Z", now)).toBe("1 day left");
    expect(loanTimeLeft("2026-11-28T11:00:00Z", now)).toBe("Due today");
    expect(loanTimeLeft(undefined, now)).toBeUndefined();
    expect(loanTimeLeft("soon", now)).toBeUndefined();
  });
});
