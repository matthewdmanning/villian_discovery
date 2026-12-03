// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "../ui/node_modules/react/index.js";
import { createRoot } from "../ui/node_modules/react-dom/client.js";
import { demoApi } from "../ui/src/lib/api.ts";
import { StoreProvider, useStore } from "../ui/src/lib/store.tsx";
import { Reviews } from "../ui/src/screens/Reviews.tsx";
import { SyncScreen } from "../ui/src/screens/Sync.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;

const click = (el) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const button = (label) => [...container.querySelectorAll("button")].find((el) => el.textContent.trim() === label);
const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const until = async (done) => {
  for (let i = 0; i < 40 && !done(); i++) await tick();
};
function setValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
function typeReview(text) {
  const area = container.querySelector('textarea[name="review"]');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(area, text);
  return act(async () => area.dispatchEvent(new Event("input", { bubbles: true })));
}
const saved = (libbyId, extra = {}) => ({
  libbyId,
  title: "Piranesi",
  didNotFinish: false,
  highlights: [],
  audience: [],
  text: "",
  ...extra,
});
const reviewApi = (drafts = {}, write = vi.fn(async () => {})) => ({
  ...demoApi,
  reviews: { read: vi.fn(async () => structuredClone(drafts)), write },
});

/** Show Sync until a book is chosen, then the Reviews screen, as the app does. */
function Harness({ postReview, showStepNavigation = true }) {
  const { screen } = useStore();
  return screen === "reviews" ? createElement(Reviews, { postReview, showStepNavigation }) : createElement(SyncScreen);
}
const mount = async (api, props = {}) => {
  await act(async () => root.render(createElement(StoreProvider, { api }, createElement(Harness, props))));
};
/** Open Reviews directly, the way the extension's panel and a reload do. */
const mountReviews = async (api, props = {}) => {
  await act(async () => root.render(createElement(StoreProvider, { api }, createElement(Reviews, props))));
  await until(() => !container.querySelector('[role="status"]')?.textContent.includes("Loading"));
};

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

describe("reviews without gathered data", () => {
  it("lists a saved draft by its stored title and opens it", async () => {
    await mountReviews(reviewApi({ 77: saved("77") }));
    expect(button("Piranesi")).toBeTruthy();
    await click(button("Piranesi"));
    expect(container.textContent).toContain("How would you rate it?");
  });

  it("saves a Libby-only book's review and says there is no Fable page", async () => {
    const write = vi.fn(async () => {});
    const postReview = vi.fn(async () => "pasted");
    await mountReviews(reviewApi({ 77: saved("77") }, write), { postReview });
    await click(button("Piranesi"));
    await act(async () => setValue(container.querySelector('input[name="rating"]'), "4"));
    for (let i = 0; i < 4; i++) await click(button("Next"));
    await typeReview("A house of statues.");
    expect(button("Save review")).toBeTruthy();
    expect(button("Open review in Fable")).toBeUndefined();
    await click(button("Save review"));
    expect(container.textContent).toContain("no Fable page");
    expect(postReview).not.toHaveBeenCalled();
    expect(write).toHaveBeenLastCalledWith(
      expect.objectContaining({ libbyId: "77", rating: 4, text: "A house of statues.", title: "Piranesi" }),
    );
    expect(write.mock.lastCall[0].pageUrl).toBeUndefined();
  });

  it("offers Open review in Fable once the draft has a page", async () => {
    await mountReviews(reviewApi({ 77: saved("77", { pageUrl: "https://fable.co/book/piranesi" }) }));
    await click(button("Piranesi"));
    await act(async () => setValue(container.querySelector('input[name="rating"]'), "4"));
    for (let i = 0; i < 4; i++) await click(button("Next"));
    expect(button("Open review in Fable")).toBeTruthy();
  });
});

describe("review flow from Sync", () => {
  it("offers a Review button for a book that has no Fable page", async () => {
    const previewSync = vi.fn(async (options) => {
      const plan = await demoApi.previewSync(options);
      return { ...plan, groups: plan.groups.map((group) => ({ ...group, fable: [] })) };
    });
    await mount({ ...reviewApi(), previewSync });
    await until(() => [...container.querySelectorAll("button")].some((el) => el.textContent === "Review Dune"));
    expect(button("Review Dune")).toBeTruthy();
  });
});

describe("skipping and failed saves", () => {
  it("clears a skipped answer, moves to the next step and keeps the draft when leaving", async () => {
    const write = vi.fn(async () => {});
    await mountReviews(reviewApi({ 77: saved("77", { emoji: "😍" }) }, write), { showStepNavigation: false });
    await click(button("Piranesi"));
    await click(container.querySelector('input[value="3"]') ?? container.querySelectorAll('input[name="rating"]')[11]);
    await click(button("Next"));
    expect(container.querySelector('input[value="😍"]').checked).toBe(true);
    await click(button("Skip"));
    expect(container.textContent).toContain("How spicy was this book?");
    await act(async () => root.unmount());
    root = createRoot(container);
    expect(write).toHaveBeenLastCalledWith(expect.objectContaining({ libbyId: "77" }));
    expect(write.mock.lastCall[0].emoji).toBeUndefined();
  });

  it("does not open Fable when the draft could not be saved", async () => {
    const write = vi.fn(async () => {
      throw new Error("Disk full");
    });
    const postReview = vi.fn(async () => "pasted");
    await mountReviews(
      reviewApi({ 77: saved("77", { pageUrl: "https://fable.co/book/piranesi", rating: 4 }) }, write),
      { postReview },
    );
    await click(button("Piranesi"));
    for (let i = 0; i < 4; i++) await click(button("Next"));
    await typeReview("Worth it.");
    await click(button("Open review in Fable"));
    expect(container.textContent).toContain("Could not save review: Disk full");
    expect(postReview).not.toHaveBeenCalled();
  });

  it("shows each step's own heading from the step table", async () => {
    const { STEPS, EXTENSION_STEPS } = await import("../ui/src/screens/reviews-config.ts");
    expect(STEPS.map((s) => s.field)).toEqual(["rating", "emoji", "highlights", "audience", "text"]);
    expect(EXTENSION_STEPS.map((s) => s.field)).toEqual([
      "rating",
      "emoji",
      "spice",
      "characters",
      "content",
      "plot",
      "setting",
      "writingStyle",
      "text",
    ]);
    for (const step of [...STEPS, ...EXTENSION_STEPS]) expect(step.title).toBeTruthy();
  });
});

describe("review screen details", () => {
  const pageDraft = (extra = {}) => saved("77", { pageUrl: "https://fable.co/book/piranesi", rating: 4, ...extra });
  const toLastStep = async () => {
    await click(button("Piranesi"));
    for (let i = 0; i < 4; i++) await click(button("Next"));
  };

  it("unticks a choice that is clicked twice", async () => {
    await mountReviews(reviewApi({ 77: pageDraft() }));
    await click(button("Piranesi"));
    await click(button("Next"));
    await click(button("Next"));
    const box = container.querySelector('input[value="Writing"]');
    await click(box);
    expect(container.querySelector('input[value="Writing"]').checked).toBe(true);
    await click(container.querySelector('input[value="Writing"]'));
    expect(container.querySelector('input[value="Writing"]').checked).toBe(false);
  });

  it("returns to the book list", async () => {
    await mountReviews(reviewApi({ 77: pageDraft() }));
    await click(button("Piranesi"));
    await click(button("← All books"));
    expect(button("Piranesi")).toBeTruthy();
  });

  it("sends the reader back to Rating when a later step is chosen without one", async () => {
    await mountReviews(reviewApi({ 77: saved("77") }));
    await click(button("Piranesi"));
    await click(button("3. Highlights"));
    expect(container.textContent).toContain("Choose a star rating to continue.");
    expect(container.textContent).toContain("How would you rate it?");
  });

  it("asks for text before opening Fable", async () => {
    const postReview = vi.fn(async () => "pasted");
    await mountReviews(reviewApi({ 77: pageDraft() }), { postReview });
    await toLastStep();
    await click(button("Open review in Fable"));
    expect(container.textContent).toContain("Write a review before opening Fable.");
    expect(postReview).not.toHaveBeenCalled();
  });

  it("shows the reason when Fable cannot be opened", async () => {
    const postReview = vi.fn(async () => {
      throw new Error("No tab");
    });
    await mountReviews(reviewApi({ 77: pageDraft() }), { postReview });
    await toLastStep();
    await typeReview("Fine.");
    await click(button("Open review in Fable"));
    expect(container.textContent).toContain("Could not open Fable: No tab");
  });

  it("previews the star under the pointer in the extension rating", async () => {
    await mountReviews(reviewApi({ 77: pageDraft() }), { showStepNavigation: false });
    await click(button("Piranesi"));
    const label = container.querySelector('input[name="rating"]').closest("label");
    await act(async () => label.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    await act(async () => label.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    expect(container.querySelector('input[name="rating"]:checked').value).toBe("4");
  });

  it("leaves a book out of the list when it has no Libby id", async () => {
    const previewSync = vi.fn(async (options) => {
      const plan = await demoApi.previewSync(options);
      return {
        ...plan,
        groups: plan.groups.map((group) => ({
          ...group,
          libby: group.libby.map((book) => ({ ...book, bookId: "other:1" })),
        })),
      };
    });
    await mount({ ...reviewApi(), previewSync });
    await until(() => container.textContent.includes("Dune"));
    expect(container.textContent).toContain("Dune");
    expect([...container.querySelectorAll("button")].some((el) => el.textContent.startsWith("Review "))).toBe(false);
  });
});

describe("review loading and navigation", () => {
  it("shows why saved reviews could not be loaded and still lets the reader start", async () => {
    const api = {
      ...demoApi,
      reviews: {
        read: async () => {
          throw new Error("Unreadable");
        },
        write: async () => {},
      },
    };
    await mountReviews(api);
    expect(container.textContent).toContain("Could not load reviews: Unreadable");
    expect(container.textContent).toContain("Choose a book");
  });

  it("jumps to a chosen step once a rating exists", async () => {
    await mountReviews(reviewApi({ 77: saved("77", { rating: 4 }) }));
    await click(button("Piranesi"));
    await click(button("3. Highlights"));
    expect(container.textContent).toContain("What stood out?");
  });
});
