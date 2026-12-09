// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement } from "../../ui/node_modules/react/index.js";
import { createRoot } from "../../ui/node_modules/react-dom/client.js";
import { StoreProvider } from "../../ui/src/app/store.tsx";
import { demoApi } from "../../ui/src/demo/demo-api.ts";
import { Awards } from "../../ui/src/features/awards/Awards.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("searches the unified connector and filters by award and stage with separate expansion", async () => {
  const book = (award, stage, title) => ({
    source: "wikidata",
    award: { id: award, name: award, aliases: [] },
    workId: title,
    title,
    stages: [{ stage, label: stage }],
    isbns: [],
  });
  const searchAwards = vi.fn(async () => ({
    entries: [
      book("Booker Prize", "winner", "Winner"),
      book("Booker Prize", "shortlist", "Finalist"),
      book("Hugo Award", "nominee", "Nominee"),
    ],
    failures: [],
  }));
  await act(async () => {
    root.render(createElement(StoreProvider, { api: { ...demoApi, searchAwards } }, createElement(Awards)));
  });
  const input = container.querySelector('input[type="search"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Booker");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(searchAwards).toHaveBeenCalledWith({ award: "Booker" });
  const results = () => container.querySelectorAll("ul li");
  expect(results()).toHaveLength(3);

  const award = [...container.querySelectorAll('input[name="awards"]')].find((box) =>
    box.labels[0].textContent.includes("Booker"),
  );
  await act(async () => award.click());
  expect(results()).toHaveLength(2);
  const expand = [...container.querySelectorAll("button")].find(
    (button) => button.getAttribute("aria-label") === "Show stages for Booker Prize",
  );
  await act(async () => expand.click());
  expect(expand.getAttribute("aria-expanded")).toBe("true");
  const shortlist = [...container.querySelectorAll('input[type="checkbox"]')].find((box) =>
    box.labels[0]?.textContent.includes("Shortlist"),
  );
  await act(async () => shortlist.click());
  expect(results()).toHaveLength(1);
  expect(results()[0].textContent).toContain("Finalist");
  await act(async () =>
    [...container.querySelectorAll("button")].find((button) => button.textContent === "Clear filters").click(),
  );
  expect(results()).toHaveLength(3);
});
