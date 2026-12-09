// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { act, createElement } from "../../ui/node_modules/react/index.js";
import { createRoot } from "../../ui/node_modules/react-dom/client.js";
import { renderToStaticMarkup } from "../../ui/node_modules/react-dom/server.node.js";
import { LibraryRows } from "../../ui/src/features/search/ListResult.tsx";
import { CatalogOptions } from "../../ui/src/features/search/Search.tsx";
import { FormatIcon } from "../../ui/src/shared/FormatIcon.tsx";
import { formatIcon, formatLabel } from "../../ui/src/shared/format.ts";
import { BookLine } from "../../ui/src/shared/SyncBook.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
});

it("renders format icons with readable names and handles case and print", () => {
  for (const [type, label] of [
    ["EBOOK", "Ebook"],
    ["audiobook", "Audiobook"],
    ["magazine", "Magazine"],
  ]) {
    const html = renderToStaticMarkup(createElement(FormatIcon, { type }));
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain("<svg");
    expect(formatLabel(type)).toBe(label);
  }
  expect(formatIcon("print")).toBe("Physical book");
});

it("shows one book detail and toggles the remainder through its associated control", async () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const book = { title: "Example", status: "unopened", rows: [] };
  await act(async () =>
    root.render(
      createElement(BookLine, {
        book,
        open: true,
        details: [createElement("li", { key: "a" }, "Conflict"), createElement("li", { key: "b" }, "Notes")],
      }),
    ),
  );
  const button = container.querySelector("button");
  expect(container.textContent).toContain("Conflict");
  expect(container.textContent).not.toContain("Notes");
  expect(button.getAttribute("aria-controls")).toBe(container.querySelector("ul").id);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  await act(async () => button.click());
  expect(container.textContent).toContain("Notes");
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(button.textContent).toContain("Fewer details");
  await act(async () => button.click());
  expect(container.textContent).not.toContain("Notes");
});

it("previews an available library ahead of one that owns no copies", () => {
  const rows = [
    { card: { cardId: "1", advantageKey: "empty" }, status: "not-offered" },
    {
      card: { cardId: "2", advantageKey: "available" },
      status: "ok",
      media: { id: "x", title: "Book", ownedCopies: 1, availableCopies: 1, isAvailable: true },
    },
  ];
  const html = renderToStaticMarkup(createElement(LibraryRows, { rows, titleId: "x", demo: false }));
  expect(html).toContain("Borrow at available in Libby");
  expect(html).not.toContain("owns no copies");
});

it("shows one catalog option until its associated control expands", async () => {
  const container = document.createElement("div");
  root = createRoot(container);
  const matches = ["First", "Second"].map((name, index) => ({
    card: { cardId: String(index), advantageKey: name },
    media: { id: String(index), title: "Book", type: { id: "ebook" }, isAvailable: true },
  }));
  await act(async () => root.render(createElement(CatalogOptions, { matches })));
  expect(container.textContent).toContain("First");
  expect(container.textContent).not.toContain("Second");
  const button = [...container.querySelectorAll("button")].find((element) =>
    element.textContent.includes("More options"),
  );
  expect(button.getAttribute("aria-expanded")).toBe("false");
  await act(async () => button.click());
  expect(container.textContent).toContain("Second");
  expect(button.getAttribute("aria-expanded")).toBe("true");
});
