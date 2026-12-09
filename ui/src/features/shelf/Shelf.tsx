import { BookOpen, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";
import { useStore } from "../../app/store.tsx";
import type { ShelfData, ShelfEntry, ShelfTab } from "../../shared/api.ts";
import { FormatIcon } from "../../shared/FormatIcon.tsx";
import { Empty, Panel, RefreshButton, Screen } from "../../shared/ui.tsx";
import { useResource } from "../../shared/use-resource.ts";

const TABS = [
  ["checkedOut", "Checked out"],
  ["holds", "Holds"],
  ["returned", "Returned"],
] as const satisfies ReadonlyArray<[keyof ShelfData, string]>;
const PAGE_SIZE = 20;
type ShelfKey = (typeof TABS)[number][0];
type ShelfResult = { section: ShelfKey; tab: ShelfTab } | { section: null; data: ShelfData };

function ShelfRows({ items, kind }: { items: ShelfEntry[]; kind: "checkedOut" | "holds" | "returned" }) {
  if (!items.length)
    return (
      <Empty
        icon={<BookOpen className="size-7" />}
        title={kind === "holds" ? "No holds" : kind === "returned" ? "No returned titles" : "Nothing checked out"}
      />
    );
  return (
    <ul className="divide-y-2 divide-base-200">
      {items.map((item) => (
        <li
          key={`${item.cardId ?? "returned"}:${item.id}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4"
        >
          <div className="min-w-0">
            <p className="font-semibold">{item.title}</p>
            {item.author && <p className="text-sm opacity-70">{item.author}</p>}
            {item.narrators?.length ? (
              <p className="text-sm opacity-70">Narrated by {item.narrators.join(", ")}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-3 text-sm opacity-70">
            {(item.cardName ?? item.cardId) && <span>{item.cardName ?? item.cardId}</span>}
            {item.mediaType && (
              <span>
                <FormatIcon type={item.mediaType} />
              </span>
            )}
            {item.holdListPosition !== undefined && <span>#{item.holdListPosition} in line</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function TabContent({
  tab,
  kind,
  page,
  setPage,
}: {
  tab: ShelfTab;
  kind: "checkedOut" | "holds" | "returned";
  page: number;
  setPage: (page: number) => void;
}) {
  if (tab.status === "unavailable") {
    return (
      <div role="status" className="rounded-box border-2 border-dashed border-base-300 px-6 py-10 text-center">
        <p className="font-display text-lg font-semibold">
          {kind === "returned" ? "Returned titles are unavailable" : "Shelf data is unavailable"}
        </p>
        <p className="mt-2 text-sm opacity-70">{tab.reason}</p>
      </div>
    );
  }
  if (!tab.items.length) return <ShelfRows items={tab.items} kind={kind} />;

  const pageCount = Math.ceil(tab.items.length / PAGE_SIZE);
  const currentPage = Math.min(page, pageCount - 1);
  const pageItems = tab.items.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  return (
    <>
      <ShelfRows items={pageItems} kind={kind} />
      <nav aria-label="Shelf pagination" className="mt-4 flex items-center justify-center gap-3">
        <button
          type="button"
          className="btn btn-sm btn-outline"
          aria-label="Previous page"
          disabled={currentPage === 0}
          onClick={() => setPage(currentPage - 1)}
        >
          Previous
        </button>
        <span aria-live="polite">
          Page {currentPage + 1} of {pageCount}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-outline"
          aria-label="Next page"
          disabled={currentPage === pageCount - 1}
          onClick={() => setPage(currentPage + 1)}
        >
          Next
        </button>
      </nav>
    </>
  );
}

/** Show Libby's current loans and holds, and returned titles from its loan timeline. */
export function Shelf() {
  const { api } = useStore();
  const [active, setActive] = useState<ShelfKey>("checkedOut");
  const shelfSection = api.shelfSection;
  const sectionKey = shelfSection ? active : null;
  const load = useCallback(async (): Promise<ShelfResult> => {
    return shelfSection && sectionKey
      ? { section: sectionKey, tab: await shelfSection.call(api, sectionKey) }
      : { section: null, data: await api.shelf() };
  }, [api, sectionKey, shelfSection]);
  const { data, error, loading, reload } = useResource(load);
  const [page, setPage] = useState(0);
  const refresh = () => {
    setPage(0);
    reload();
  };
  const tab = data?.section === null ? data.data[active] : data?.section === active ? data.tab : undefined;

  return (
    <Screen id="shelf">
      <Panel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Shelf sections" className="tabs tabs-box w-fit max-w-full overflow-x-auto">
            {TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active === key}
                className={`tab whitespace-nowrap ${active === key ? "tab-active" : ""}`}
                onClick={() => {
                  setActive(key);
                  setPage(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <RefreshButton busy={loading} onClick={refresh}>
            <RefreshCw className="size-4" /> Refresh
          </RefreshButton>
        </div>
        {loading && <p role="status">Loading shelf…</p>}
        {!loading && error && (
          <div className="space-y-3" role="alert">
            <p>Could not load shelf: {error}</p>
            <RefreshButton className="btn btn-primary" onClick={refresh}>
              <RefreshCw className="size-4" /> Retry
            </RefreshButton>
          </div>
        )}
        {!loading && !error && tab && <TabContent tab={tab} kind={active} page={page} setPage={setPage} />}
      </Panel>
    </Screen>
  );
}
