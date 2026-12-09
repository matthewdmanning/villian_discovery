import { ChevronDown, ChevronRight, Search, Trophy } from "lucide-react";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import type { AwardSocketResult, AwardStage } from "../../../../src/awards/award-source.ts";
import { awardEntryKey } from "../../../../src/awards/award-source.ts";
import { useStore } from "../../app/store.tsx";
import { Panel, Screen } from "../../shared/ui.tsx";
import { errorMessage } from "../../shared/use-resource.ts";
import { type AwardSelection, awardGroups, filterAwards, stages } from "./award-filters.ts";

const PAGE_SIZE = 100;
const stageName: Record<AwardStage, string> = {
  winner: "Winners",
  shortlist: "Shortlist",
  longlist: "Longlist",
  nominee: "Nominees",
  other: "Other",
};

export function Awards() {
  const { api } = useStore();
  const id = useId();
  const requestId = useRef(0);
  const [text, setText] = useState("");
  const [searched, setSearched] = useState("");
  const [data, setData] = useState<AwardSocketResult>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selection, setSelection] = useState<AwardSelection>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE_SIZE);
  const groups = useMemo(() => awardGroups(data?.entries ?? []), [data]);
  const visible = useMemo(() => filterAwards(data?.entries ?? [], selection), [data, selection]);

  async function search(event: FormEvent) {
    event.preventDefault();
    const award = text.trim();
    if (!award || loading) return;
    const current = ++requestId.current;
    setLoading(true);
    setError("");
    setData(undefined);
    setSearched(award);
    setSelection({});
    setExpanded(new Set());
    setLimit(PAGE_SIZE);
    try {
      const result = await api.searchAwards({ award });
      if (current === requestId.current) setData(result);
    } catch (cause) {
      if (current === requestId.current) setError(errorMessage(cause));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }

  function toggleAward(key: string) {
    setSelection((current) => {
      const next = { ...current };
      if (next[key]) delete next[key];
      else next[key] = { stages: [] };
      return next;
    });
    setLimit(PAGE_SIZE);
  }

  function toggleStage(key: string, stage: AwardStage) {
    setSelection((current) => {
      const selected = current[key]?.stages ?? [];
      return {
        ...current,
        [key]: {
          stages: selected.includes(stage) ? selected.filter((value) => value !== stage) : [...selected, stage],
        },
      };
    });
    setLimit(PAGE_SIZE);
  }

  return (
    <Screen id="awards">
      <form onSubmit={search} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor={`${id}-search`} className="sr-only">
          Search award names
        </label>
        <div className="input input-lg w-full grow border-2 border-pop shadow-pop-sm">
          <Search aria-hidden="true" className="size-5 opacity-60" />
          <input
            id={`${id}-search`}
            name="award"
            type="search"
            value={text}
            maxLength={160}
            placeholder="Booker Prize"
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-pop btn-lg" disabled={loading || !text.trim()}>
          Search awards
        </button>
      </form>
      <p className="text-sm text-base-content/75">Search by literary award name, then filter its books by stage.</p>

      {loading && <p role="status">Searching awards…</p>}
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {data?.failures.map(({ source, message }) => (
        <p role="status" key={source} className="text-warning">
          {source}: {message}
        </p>
      ))}
      {data && (
        <>
          <Panel>
            <details key={searched} open>
              <summary className="disclosure-trigger flex min-h-11 cursor-pointer items-center gap-2 font-display text-lg font-semibold">
                <ChevronDown aria-hidden="true" className="size-5" /> Awards ({groups.length})
              </summary>
              <div className="mt-3 space-y-2">
                {groups.map(([key, group], index) => {
                  const selected = selection[key];
                  const isOpen = expanded.has(key);
                  return (
                    <div key={key} className="rounded-field border border-base-300 px-3">
                      <div className="flex items-center gap-2">
                        <input
                          id={`${id}-award-${index}`}
                          name="awards"
                          type="checkbox"
                          className="checkbox checkbox-primary"
                          checked={Boolean(selected)}
                          onChange={() => toggleAward(key)}
                        />
                        <label
                          htmlFor={`${id}-award-${index}`}
                          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2"
                        >
                          <span className="break-words">{group.name}</span>
                          <span className="text-sm opacity-65">({group.entries.length})</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-ghost btn-square min-h-11 min-w-11"
                          aria-label={`${isOpen ? "Hide" : "Show"} stages for ${group.name}`}
                          aria-expanded={isOpen}
                          aria-controls={`${id}-stages-${index}`}
                          onClick={() =>
                            setExpanded((current) => {
                              const next = new Set(current);
                              if (next.has(key)) next.delete(key);
                              else next.add(key);
                              return next;
                            })
                          }
                        >
                          {isOpen ? (
                            <ChevronDown aria-hidden="true" className="size-5" />
                          ) : (
                            <ChevronRight aria-hidden="true" className="size-5" />
                          )}
                        </button>
                      </div>
                      <fieldset
                        id={`${id}-stages-${index}`}
                        hidden={!isOpen}
                        className="border-t border-base-300 py-2 ps-6"
                      >
                        <legend className="sr-only">Stages for {group.name}</legend>
                        <div className="grid gap-x-5 sm:grid-cols-2">
                          {stages.map((stage) => {
                            const count = group.entries.filter((entry) =>
                              entry.stages.some((value) => value.stage === stage),
                            ).length;
                            return (
                              <label key={stage} className="flex min-h-11 cursor-pointer items-center gap-3">
                                <input
                                  name={`${key}-stages`}
                                  type="checkbox"
                                  className="checkbox checkbox-primary"
                                  checked={Boolean(selected?.stages.includes(stage))}
                                  onChange={() => toggleStage(key, stage)}
                                />
                                {stageName[stage]} <span className="text-sm opacity-65">({count})</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    </div>
                  );
                })}
                {Object.keys(selection).length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setSelection({});
                      setLimit(PAGE_SIZE);
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </details>
          </Panel>
          <Panel title="Results">
            <p role="status" className="mb-3 text-sm">
              {visible.length} {visible.length === 1 ? "result" : "results"} for {searched}
            </p>
            {visible.length === 0 ? (
              <p>{data.entries.length ? "No books match these filters." : "No award results found."}</p>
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
        </>
      )}
      {!data && !loading && !error && <p>Enter an award name to find its books.</p>}
    </Screen>
  );
}
