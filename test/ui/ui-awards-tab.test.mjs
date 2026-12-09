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

it("lists catalog awards, loads one ticked award at a time, and shows arrows only where lists exist", async () => {
  const book = (award, stage, title) => ({
    source: "wikidata",
    award: { id: award, name: award, aliases: [] },
    workId: title,
    title,
    stages: [{ stage, label: stage }],
    isbns: [],
  });
  const searchAwards = vi.fn(async () => ({
    entries: [book("Booker Prize", "winner", "Winner"), book("Booker Prize", "shortlist", "Finalist")],
    failures: [],
  }));
  await act(async () => {
    root.render(createElement(StoreProvider, { api: { ...demoApi, searchAwards } }, createElement(Awards)));
  });
  expect(searchAwards).not.toHaveBeenCalled();
  const details = container.querySelector("details");
  expect(
    container.querySelector("form").compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const button = (label) =>
    [...container.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label);
  expect(button("Show lists for Booker Prize")).toBeTruthy();
  expect(button("Show lists for Newbery Medal")).toBeUndefined();

  const box = (name) =>
    [...container.querySelectorAll('input[type="checkbox"]')].find((input) =>
      input.labels[0]?.textContent.includes(name),
    );
  await act(async () => box("Booker Prize").click());
  expect(searchAwards).toHaveBeenCalledTimes(1);
  expect(searchAwards).toHaveBeenCalledWith({ award: "Booker Prize" });
  const results = () => container.querySelectorAll("ul li .font-semibold");
  expect([...results()].map((node) => node.textContent)).toEqual(["Winner"]);

  await act(async () => button("Show lists for Booker Prize").click());
  await act(async () => box("Short list").click());
  expect([...results()].map((node) => node.textContent)).toEqual(["Winner", "Finalist"]);
  expect(searchAwards).toHaveBeenCalledTimes(1);
});
