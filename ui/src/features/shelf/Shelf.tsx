import { BookOpen, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";
import { useStore } from "../../app/store.tsx";
import type { ShelfData, ShelfEntry, ShelfTab } from "../../shared/api.ts";
import { Empty, Panel, RefreshButton, Screen } from "../../shared/ui.tsx";
import { useResource } from "../../shared/use-resource.ts";

const TABS = [
  ["checkedOut", "Checked out"],
  ["holds", "Holds"],
  ["returned", "Returned"],
] as const satisfies ReadonlyArray<[keyof ShelfData, string]>;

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
            {item.mediaType && <span>{item.mediaType}</span>}
            {item.holdListPosition !== undefined && <span>#{item.holdListPosition} in line</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function TabContent({ tab, kind }: { tab: ShelfTab; kind: "checkedOut" | "holds" | "returned" }) {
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
  return <ShelfRows items={tab.items} kind={kind} />;
}

/** Show Libby's current loans and holds, and returned titles from Libby's Borrowed tag. */
export function Shelf() {
  const { api } = useStore();
  const [active, setActive] = useState<(typeof TABS)[number][0]>("checkedOut");
  const { data, error, loading, reload } = useResource(useCallback(() => api.shelf(), [api]));

  return (
    <Screen id="shelf">
      {loading && <p role="status">Loading shelf…</p>}
      {!loading && error && (
        <div className="space-y-3" role="alert">
          <p>Could not load shelf: {error}</p>
          <RefreshButton className="btn btn-primary" onClick={reload}>
            <RefreshCw className="size-4" /> Retry
          </RefreshButton>
        </div>
      )}
      {!loading && !error && data && (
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
                  onClick={() => setActive(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <RefreshButton onClick={reload}>
              <RefreshCw className="size-4" /> Refresh
            </RefreshButton>
          </div>
          <TabContent tab={data[active]} kind={active} />
        </Panel>
      )}
    </Screen>
  );
}
