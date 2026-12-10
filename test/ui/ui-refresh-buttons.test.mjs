// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYNC_FALLBACKS } from "../../src/sync/sync-config.ts";
import { act, createElement } from "../../ui/node_modules/react/index.js";
import { createRoot } from "../../ui/node_modules/react-dom/client.js";
import { StoreProvider, useStore } from "../../ui/src/app/store.tsx";
import { demoApi } from "../../ui/src/demo/demo-api.ts";
import { Shelf } from "../../ui/src/features/shelf/Shelf.tsx";
import { LibraryCards as Cards } from "../../ui/src/features/sync/LibraryCards.tsx";
import { SyncScreen } from "../../ui/src/features/sync/Sync.tsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Repeated external reads are throttled by the server and extension caches; the screens never make users wait.
const card = { cardId: "1", cardName: "Main", advantageKey: "lib" };
const shelf = {
  checkedOut: { status: "available", items: [] },
  holds: { status: "available", items: [] },
  returned: { status: "unavailable", reason: "Not connected" },
};

let root;
let container;
let store;
function StoreProbe() {
  store = useStore();
  return null;
}
const flush = () => act(async () => {});
const click = (el) => act(async () => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const button = (label) => [...container.querySelectorAll("button")].find((el) => el.textContent.trim() === label);
function deferred() {
  let resolve;
  const promise = new Promise((yes) => (resolve = yes));
  return { promise, resolve };
}

async function mount(screen, api = {}) {
  const fake = {
    ...demoApi,
    cards: vi.fn(async () => [card]),
    shelfSection: vi.fn(async (section) => shelf[section]),
    getSyncSettings: vi.fn(async () => ({ ...SYNC_FALLBACKS })),
    // The demo plan has every field the Sync screen renders.
    previewSync: vi.fn((options) => demoApi.previewSync(options)),
    ...api,
  };
  await act(async () => {
    root.render(createElement(StoreProvider, { api: fake }, createElement(screen), createElement(StoreProbe)));
  });
  await flush();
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

const plain = (el) => ({
  disabled: el.disabled,
  title: el.getAttribute("title"),
  describedBy: el.getAttribute("aria-describedby"),
});

describe("shelf loading", () => {
  it("asks for details of only the returned titles on screen", async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({ id: `${index}`, title: `Book ${index}` }));
    const shelfTitles = vi.fn(async (ids) =>
      Object.fromEntries(ids.map((id) => [id, { mediaType: "audiobook", narrators: ["Actual Voice"] }])),
    );
    await mount(Shelf, { shelfSection: async () => ({ status: "available", items }), shelfTitles });

    await click(button("Returned"));
    await flush();

    expect(shelfTitles.mock.calls).toEqual([[items.slice(0, 20).map((item) => item.id)]]);
    expect(container.textContent).toContain("Narrated by Actual Voice");
  });

  it("shows a tab's earlier rows while it loads again", async () => {
    const reload = deferred();
    const loan = { status: "available", items: [{ id: "loan", title: "Kept Loan" }] };
    const shelfSection = vi
      .fn()
      .mockResolvedValueOnce(loan)
      .mockResolvedValueOnce({ status: "available", items: [] })
      .mockReturnValueOnce(reload.promise);
    await mount(Shelf, { shelfSection });

    await click(button("Holds"));
    await click(button("Checked out"));

    expect(container.textContent).toContain("Kept Loan");
    expect(container.textContent).toContain("Refreshing shelf…");
  });
});

describe("refresh buttons", () => {
  it("shows verified format and narrator on every shelf tab while keeping rows without metadata", async () => {
    const rows = {
      checkedOut: {
        status: "available",
        items: [{ id: "loan", title: "Loan", mediaType: "audiobook", narrators: ["Loan Voice"] }],
      },
      holds: {
        status: "available",
        items: [{ id: "hold", title: "Hold", mediaType: "audiobook", narrators: ["Hold Voice"] }],
      },
      returned: {
        status: "available",
        items: [
          { id: "audio", title: "Audio", mediaType: "audiobook", narrators: ["Actual Voice"] },
          { id: "unknown", title: "Unknown" },
        ],
      },
    };
    await mount(Shelf, { shelfSection: async (section) => rows[section] });
    expect(container.textContent).toContain("LoanNarrated by Loan VoiceAudiobook");
    await click(button("Holds"));
    expect(container.textContent).toContain("HoldNarrated by Hold VoiceAudiobook");
    await click(button("Returned"));
    expect(container.textContent).toContain("AudioNarrated by Actual VoiceAudiobook");
    expect(container.textContent).toContain("Unknown");
  });

  it("pages shelf rows without losing order and resets on tab or refresh", async () => {
    const items = Array.from({ length: 21 }, (_, index) => ({ id: `book-${index + 1}`, title: `Book ${index + 1}` }));
    const rows = {
      checkedOut: { status: "available", items },
      holds: { status: "available", items: [{ id: "hold", title: "Hold" }] },
    };
    const api = await mount(Shelf, { shelfSection: vi.fn(async (section) => rows[section]) });
    expect(container.textContent).toContain("Page 1 of 2");
    expect(container.textContent).toContain("Book 1");
    expect(container.textContent).not.toContain("Book 21");
    expect(button("Previous").disabled).toBe(true);

    await click(button("Next"));
    expect(container.textContent).toContain("Page 2 of 2");
    expect(container.textContent).toContain("Book 21");
    expect(container.textContent).not.toContain("Book 1");
    expect(button("Next").disabled).toBe(true);

    await click(button("Holds"));
    await click(button("Checked out"));
    expect(container.textContent).toContain("Page 1 of 2");
    expect(container.textContent).toContain("Book 1");

    await click(button("Next"));
    await click(button("Refresh"));
    await flush();
    expect(api.shelfSection.mock.calls).toEqual([["checkedOut"], ["holds"], ["checkedOut"], ["checkedOut"]]);
    expect(container.textContent).toContain("Page 1 of 2");
    expect(container.textContent).toContain("Book 1");
  });

  it("loads shelf sections on demand and ignores stale responses", async () => {
    const checkedOut = deferred();
    const holds = deferred();
    const returnedRetry = deferred();
    let returnedCalls = 0;
    const api = await mount(Shelf, {
      shelfSection: vi.fn((section) => {
        if (section === "checkedOut") return checkedOut.promise;
        if (section === "holds") return holds.promise;
        returnedCalls += 1;
        return returnedCalls === 1 ? Promise.reject(new Error("timeline down")) : returnedRetry.promise;
      }),
    });
    expect(api.shelfSection).toHaveBeenCalledWith("checkedOut");
    expect(container.querySelector('[role="status"]').textContent).toBe("Loading shelf…");

    await click(button("Holds"));
    expect(api.shelfSection).toHaveBeenCalledWith("holds");
    await act(async () => checkedOut.resolve({ status: "available", items: [{ id: "loan", title: "Loan" }] }));
    expect(container.querySelector('[role="status"]').textContent).toBe("Loading shelf…");
    await act(async () => holds.resolve({ status: "available", items: [{ id: "hold", title: "Hold" }] }));
    expect(container.textContent).toContain("Hold");
    expect(container.textContent).not.toContain("Loan");

    await click(button("Returned"));
    await flush();
    expect(container.textContent).toContain("Could not load shelf: timeline down");
    await click(button("Retry"));
    expect(api.shelfSection).toHaveBeenCalledWith("returned");
    await act(async () =>
      returnedRetry.resolve({ status: "available", items: [{ id: "returned", title: "Returned" }] }),
    );
    expect(container.textContent).toContain("Returned");

    await click(button("Refresh"));
    await flush();
    expect(returnedCalls).toBe(3);
  });

  it("lets Refresh cards ask again as soon as a load finishes", async () => {
    const api = await mount(Cards);
    expect(plain(button("Refresh cards"))).toEqual({ disabled: false, title: null, describedBy: null });
    await click(button("Refresh cards"));
    await click(button("Refresh cards"));
    expect(api.cards).toHaveBeenCalledTimes(3);
  });

  it("retries a failed card load right away", async () => {
    const api = await mount(Cards, {
      cards: vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue([card]),
    });
    expect(container.textContent).toContain("Could not load cards: down");
    await click(button("Retry"));
    expect(api.cards).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("Could not load cards");
  });

  it("reloads cards after an observed account change", async () => {
    const api = await mount(Cards);
    await act(async () => store.forceRefreshCards());
    expect(api.cards).toHaveBeenCalledTimes(2);
  });

  it("disables the shelf's Refresh only while the shelf loads", async () => {
    const next = deferred();
    const shelfSection = vi.fn().mockResolvedValueOnce(shelf.checkedOut).mockReturnValueOnce(next.promise);
    await mount(Shelf, { shelfSection });
    expect(plain(button("Refresh"))).toEqual({ disabled: false, title: null, describedBy: null });
    await click(button("Refresh"));
    expect(shelfSection.mock.calls).toEqual([["checkedOut"], ["checkedOut"]]);
    expect(container.querySelector('[role="status"]').textContent).toBe("Refreshing shelf…");
    await act(async () => next.resolve(shelf.checkedOut));
    expect(button("Refresh").disabled).toBe(false);
  });

  it("lets Sync run again as soon as a preview finishes", async () => {
    const api = await mount(SyncScreen);
    expect(api.previewSync).toHaveBeenCalledTimes(1);
    expect(plain(button("Gather data"))).toEqual({ disabled: false, title: null, describedBy: null });
    await click(button("Gather data"));
    expect(api.previewSync).toHaveBeenCalledTimes(2);
  });
});
