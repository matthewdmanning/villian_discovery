import { ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import { type AwardEntry, awardEntryKey } from "../../../../src/awards/award-source.ts";
import { AWARD_CATALOG, type CatalogAward } from "../../../../src/awards/catalog/catalog.ts";
import type { BookRequest } from "../../../../src/borrow/input.ts";
import { useStore } from "../../app/store.tsx";
import { Panel, Screen } from "../../shared/ui.tsx";
import { errorMessage } from "../../shared/use-resource.ts";
import { SearchBar } from "../search/SearchBar.tsx";
import { parseSearchQuery } from "../search/search-query.ts";
import { type AwardSelection, listLabel, matchesAwardSearch, selectedEntries, toggleStage } from "./award-filters.ts";

const PAGE_SIZE = 100;

type Loaded = Record<string, readonly AwardEntry[]>;

export function Awards() {
  const { api } = useStore();
  const id = useId();
  const [text, setText] = useState("");
  const [request, setRequest] = useState<BookRequest>();
  const [queryError, setQueryError] = useState<string>();
  const [selection, setSelection] = useState<AwardSelection>({});
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [loaded, setLoaded] = useState<Loaded>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState<string>();
  const [limit, setLimit] = useState(PAGE_SIZE);

  // Ask for one award at a time, only for awards the user ticked, and only once each.
  const next = AWARD_CATALOG.find((award) => selection[award.id] && !(award.id in loaded) && !(award.id in errors));
  useEffect(() => {
    if (!next || loading) return;
    setLoading(next.id);
    (async () => {
      const entries: AwardEntry[] = [];
      const problems: string[] = [];
      try {
        for (const { query } of next.sources) {
          const result = await api.searchAwards({ award: query });
          entries.push(...result.entries);
          problems.push(...result.failures.map(({ source, message }) => `${source}: ${message}`));
        }
      } catch (cause) {
        setErrors((value) => ({ ...value, [next.id]: errorMessage(cause) }));
      } finally {
        // Keep what loaded before a failure; ticking the award again clears the error and asks again.
        setLoaded((value) => ({ ...value, [next.id]: entries }));
        setFailures((value) => ({ ...value, [next.id]: problems }));
        setLoading(undefined);
      }
    })();
  }, [api, next, loading]);

  const entries = useMemo(() => selectedEntries(AWARD_CATALOG, loaded, selection), [loaded, selection]);
  const visible = useMemo(() => entries.filter((entry) => matchesAwardSearch(entry, request)), [entries, request]);
  const selectedCount = Object.keys(selection).length;
  const name = (awardId: string) => AWARD_CATALOG.find((award) => award.id === awardId)?.name ?? awardId;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setQueryError(undefined);
    try {
      setRequest(parseSearchQuery(text));
      setLimit(PAGE_SIZE);
    } catch (cause) {
      setQueryError(errorMessage(cause));
    }
  }

  function change(awardId: string, stage: Parameters<typeof toggleStage>[2]) {
    if (awardId in errors) {
      setErrors(({ [awardId]: _, ...rest }) => rest);
      setLoaded(({ [awardId]: _, ...rest }) => rest);
    }
    setSelection((value) => toggleStage(value, awardId, stage));
    setLimit(PAGE_SIZE);
  }

  return (
    <Screen id="awards">
      <SearchBar
        value={text}
        onChange={(value) => {
          setText(value);
          setQueryError(undefined);
          if (!value.trim()) setRequest(undefined);
        }}
        onSubmit={submit}
        error={queryError}
      />
      {request?.author && <p className="text-sm text-warning">Award data has no authors, so author: is ignored.</p>}

      <Panel>
        <details>
          <summary className="disclosure-trigger flex min-h-11 cursor-pointer items-center gap-2 font-display text-lg font-semibold">
            <ChevronDown aria-hidden="true" className="size-5" /> Awards ({AWARD_CATALOG.length})
          </summary>
          <ul className="divide-y divide-base-300">
            {AWARD_CATALOG.map((award, index) => (
              <AwardRow
                key={award.id}
                award={award}
                boxId={`${id}-${index}`}
                stages={selection[award.id] ?? []}
                expanded={open.has(award.id)}
                onExpand={() =>
                  setOpen((value) => {
                    const copy = new Set(value);
                    if (!copy.delete(award.id)) copy.add(award.id);
                    return copy;
                  })
                }
                onToggle={(stage) => change(award.id, stage)}
              />
            ))}
          </ul>
          {selectedCount > 0 && (
            <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setSelection({})}>
              Clear selection
            </button>
          )}
        </details>
      </Panel>

      {loading && <p role="status">Loading {name(loading)}…</p>}
      {Object.entries(errors).map(([awardId, message]) => (
        <p role="alert" key={awardId} className="text-error">
          {name(awardId)}: {message}
        </p>
      ))}
      {Object.entries(failures).flatMap(([awardId, messages]) =>
        selection[awardId]
          ? messages.map((message) => (
              <p role="status" key={`${awardId}-${message}`} className="text-warning">
                {name(awardId)}, {message}
              </p>
            ))
          : [],
      )}

      {selectedCount === 0 ? (
        <p>Choose an award to see its books.</p>
      ) : (
        <Panel title="Results">
          <p role="status" className="mb-3 text-sm">
            {visible.length} {visible.length === 1 ? "result" : "results"}
          </p>
          {visible.length === 0 ? (
            <p>
              {loading || next
                ? "Loading results…"
                : entries.length
                  ? "No books match this search."
                  : "No award results found."}
            </p>
          ) : (
            <>
              <ul className="divide-y-2 divide-base-200">
                {visible.slice(0, limit).map((entry) => (
                  <li key={awardEntryKey(entry)} className="flex gap-3 py-3">
                    <Trophy aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <p className="font-semibold">{entry.title ?? `Work ${entry.workId}`}</p>
                      <p className="text-sm">
                        {entry.award.name}
                        {entry.year ? ` · ${entry.year}` : ""}
                        {entry.category ? ` · ${entry.category}` : ""}
                      </p>
                      <p className="text-sm opacity-70">
                        {entry.stages.length ? entry.stages.map(({ label }) => label).join(", ") : "Listed"} ·{" "}
                        {entry.source}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              {visible.length > limit && (
                <button
                  type="button"
                  className="btn btn-outline mt-4"
                  onClick={() => setLimit((value) => value + PAGE_SIZE)}
                >
                  Show more
                </button>
              )}
            </>
          )}
        </Panel>
      )}
    </Screen>
  );
}

/** One award: its winners checkbox, and, when the award has other lists, an arrow to the left that shows them. */
function AwardRow({
  award,
  boxId,
  stages,
  expanded,
  onExpand,
  onToggle,
}: {
  award: CatalogAward;
  boxId: string;
  stages: readonly string[];
  expanded: boolean;
  onExpand: () => void;
  onToggle: (stage: "winner" | CatalogAward["lists"][number]) => void;
}) {
  const hasLists = award.lists.length > 0;
  return (
    <li className="py-1">
      <div className="flex items-center gap-1">
        {hasLists ? (
          <button
            type="button"
            className="btn btn-ghost btn-square min-h-11 min-w-11"
            aria-label={`${expanded ? "Hide" : "Show"} lists for ${award.name}`}
            aria-expanded={expanded}
            aria-controls={`${boxId}-lists`}
            onClick={onExpand}
          >
            {expanded ? (
              <ChevronDown aria-hidden="true" className="size-5" />
            ) : (
              <ChevronRight aria-hidden="true" className="size-5" />
            )}
          </button>
        ) : (
          <span aria-hidden="true" className="min-w-11" />
        )}
        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input
            name="awards"
            type="checkbox"
            className="checkbox checkbox-primary"
            checked={stages.includes("winner")}
            onChange={() => onToggle("winner")}
          />
          <span className="break-words">{award.name}</span>
          <span className="text-sm opacity-65">{award.type}</span>
        </label>
      </div>
      {hasLists && (
        <fieldset id={`${boxId}-lists`} hidden={!expanded} className="ps-14">
          <legend className="sr-only">Lists for {award.name}</legend>
          {award.lists.map((list) => (
            <label key={list} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                name={`${award.id}-lists`}
                type="checkbox"
                className="checkbox checkbox-primary"
                checked={stages.includes(list)}
                onChange={() => onToggle(list)}
              />
              {listLabel[list]}
            </label>
          ))}
        </fieldset>
      )}
    </li>
  );
}
