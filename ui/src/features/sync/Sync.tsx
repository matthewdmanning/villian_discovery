import { Ban, Check, CircleCheck, CircleX, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";
import type { SyncField, SyncProvider } from "../../../../src/sync/sync.ts";
import { SYNC_FALLBACKS } from "../../../../src/sync/sync-config.ts";
import { syncDecisionKey } from "../../../../src/sync/sync-plan.ts";
import { useStore } from "../../app/store.tsx";
import { FormatIcon } from "../../shared/FormatIcon.tsx";
import { formatIcon } from "../../shared/format.ts";
import { BookLine, BookSections, ProgressValue, ReadingStatus, Stars } from "../../shared/SyncBook.tsx";
import { labelForAction } from "../../shared/spec.ts";
import { type BookSummary, hasValue, LINE_FIELDS } from "../../shared/sync-books.ts";
import { compact, Empty, Panel, RefreshButton, Screen } from "../../shared/ui.tsx";
import { useResource } from "../../shared/use-resource.ts";
import { LibraryCards } from "./LibraryCards.tsx";
import { PastCheckouts } from "./PastCheckouts.tsx";
import { APP_NAMES, AppValue, SyncChange } from "./SyncChange.tsx";
import { SyncSettingsPanel } from "./SyncSettings.tsx";
import {
  applyMatchChoice,
  buildShelf,
  matchHeading,
  matchPickerBookIds,
  matchPickerFor,
  shelfLineModel,
} from "./shelf-model.ts";
import { displaySyncValue as displayValue, formatEdition, SYNC_FIELD_LABELS as labels } from "./sync-format.ts";
import { useSync } from "./use-sync.ts";

const TABS = ["Shelf", "Library", "Settings"] as const;

export { toStatusKey } from "../../shared/sync-books.ts";
export { extractIsbn, hasExactIsbnMatch, loanTimeLeft } from "./sync-format.ts";
export { summarizeSyncResult } from "./sync-state.ts";

/** Use this screen to compare Libby and Fable through the store's API and retain the last successful reconciliation in the store. */
export function SyncScreen({
  openLoan,
  compactLayout = false,
}: {
  openLoan?: (url: string) => Promise<void>;
  compactLayout?: boolean;
} = {}) {
  const {
    api,
    syncResult,
    busy,
    gathering,
    error,
    review,
    settings,
    saved,
    saveSettings,
    sync,
    toggleReview,
    apply,
    remaining,
    visibleOperations,
    missingApproval,
    selectOperations,
    operations,
    outcomeOf,
    resultSummary,
    setError,
  } = useSync();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Shelf");
  const { cards, cardsLoading, go, setReviewBook } = useStore();
  const libbyConnected = Boolean(syncResult?.plan.schemas.libby.length);
  const comparedAt = syncResult?.comparedAt;
  // Past checkouts follow the Shelf: each successful comparison reloads them, and they belong to one Libby account.
  const libbyAccount = cards
    .map((card) => card.cardId)
    .sort()
    .join(",");
  const loadPastCheckouts = useCallback(
    async () =>
      libbyConnected && comparedAt && !cardsLoading
        ? { account: libbyAccount, value: await api.pastCheckouts() }
        : undefined,
    [api, libbyConnected, comparedAt, libbyAccount, cardsLoading],
  );
  const past = useResource(loadPastCheckouts, { keepStale: true });
  const pastCheckouts = past.data?.account === libbyAccount ? past.data.value : undefined;

  /** Use this function to show one app's side of a conflict; ordinary metadata sides are buttons that resolve the conflict with a new preview, while Libby-authoritative fields cannot be overridden. */
  function conflictSide(row: SyncField, provider: SyncProvider) {
    const field = row[provider];
    if (!field) return null;
    const value = <AppValue provider={provider} value={field.value} field={row.field} updatedAt={field.updatedAt} />;
    if (["readingProgress", "checkedOut", "finished", "readingStatus"].includes(row.field)) return value;
    return (
      <button
        type="button"
        className="cursor-pointer rounded-field px-1 underline decoration-dotted hover:bg-base-200 disabled:cursor-default"
        disabled={busy || !saved}
        aria-label={`Use ${APP_NAMES[provider]} ${labels[row.field] ?? row.field} for ${row.title}`}
        onClick={() =>
          sync({
            ...syncResult?.plan.options,
            resolutions: { ...syncResult?.plan.options.resolutions, [syncDecisionKey(row)]: provider },
          })
        }
      >
        {value}
      </button>
    );
  }

  /** Use this function to show one field in a book's pulldown: its current value, or both apps' values to choose from. */
  function fieldDetail(row: SyncField) {
    return (
      <li key={row.field} className="flex flex-wrap items-center gap-x-2 py-1.5">
        <span className="capitalize">{labels[row.field] ?? row.field}:</span>
        {row.conflict ? (
          <>
            {conflictSide(row, "libby")}
            <span className="opacity-60" title={row.conflict}>
              or
            </span>
            {conflictSide(row, "fable")}
          </>
        ) : (
          <span className="min-w-0 break-words">{displayValue(row.value, row.field)}</span>
        )}
      </li>
    );
  }

  /** Use this function to show "Review" in a line cell whose field has no current value; the reason shows on hover. */
  function lineCell(book: BookSummary, field: string) {
    const row = book.rows.find((candidate) => candidate.field === field && candidate.conflict);
    return (
      row && (
        <span className="text-sm opacity-60" title={row.conflict}>
          Review
        </span>
      )
    );
  }

  const { books, shelfBooks, pendingGroups, bookGroups, returnedBooks } = buildShelf(
    syncResult?.plan,
    syncResult?.rows ?? [],
    operations,
    outcomeOf,
  );
  const matchBookIds = syncResult ? matchPickerBookIds(syncResult.plan) : [];

  return (
    <Screen
      id="sync"
      hideTitle
      compactLayout={compactLayout}
      actions={
        tab === "Shelf" && (
          <div className={`flex flex-wrap ${compactLayout ? "gap-2" : "gap-3"}`}>
            <RefreshButton
              className={`btn btn-primary btn-pop ${compactLayout ? "btn-sm" : "btn-lg"}`}
              busy={busy}
              disabled={!saved}
              onClick={() => void sync()}
            >
              {busy ? (
                <span className="loading loading-spinner" />
              ) : (
                <RefreshCw className={compactLayout ? "size-4" : "size-5"} />
              )}
              {labelForAction("sync", "sync-preview", "Gather data")}
            </RefreshButton>
            <button
              type="button"
              className={`btn btn-secondary btn-pop ${compactLayout ? "btn-sm" : "btn-lg"}`}
              disabled={busy || !saved || !remaining.length || missingApproval}
              onClick={apply}
            >
              {api.demo ? "Apply demo changes" : "Apply selected changes"}
            </button>
          </div>
        )
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          className={`tabs tabs-box w-fit font-display font-semibold ${compactLayout ? "" : "tabs-lg"}`}
        >
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={`tab ${tab === name ? "tab-active" : ""}`}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ))}
        </div>
        {!compactLayout && tab !== "Settings" && (
          <p className="text-sm font-semibold">
            <span className="text-libby">Libby</span> · <span className="text-fable">Fable</span>
          </p>
        )}
      </div>
      {busy ? (
        <p role="status" className={`alert alert-info border-2 border-pop ${compactLayout ? "px-2 py-1 text-xs" : ""}`}>
          {gathering ? "Gathering data…" : "Working…"}
        </p>
      ) : error ? (
        <div
          role="alert"
          className={`alert alert-error border-2 border-pop ${compactLayout ? "px-2 py-1 text-xs" : ""}`}
        >
          <span>
            <strong>Fail</strong> — {error}
            {syncResult ? ". The previous comparison is shown below." : ""}
          </span>
        </div>
      ) : (
        resultSummary && (
          <p
            role={resultSummary.status === "Success" ? "status" : "alert"}
            className={`alert border-2 border-pop ${resultSummary.status === "Success" ? "alert-success" : "alert-error"} ${compactLayout ? "px-2 py-1 text-xs" : ""}`}
          >
            {resultSummary.status === "Success" ? (
              <CircleCheck className="size-5" aria-hidden="true" />
            ) : (
              <CircleX className="size-5" aria-hidden="true" />
            )}
            <span>
              <strong>{resultSummary.status}</strong> — {resultSummary.summary}
            </span>
          </p>
        )
      )}
      {tab === "Settings" ? (
        <div
          role="tabpanel"
          aria-label="Settings"
          className={compactLayout ? "space-y-2" : compact ? "space-y-4" : "space-y-6"}
        >
          <SyncSettingsPanel
            value={settings ?? SYNC_FALLBACKS}
            busy={busy || !saved}
            onChange={(value) => saveSettings(value)}
            onReset={() => saveSettings({})}
          />
          <LibraryCards />
        </div>
      ) : busy ? (
        <Empty icon={<RefreshCw className="size-7" />} title={gathering ? "Gathering data…" : "Working…"}>
          <p className="max-w-sm text-center text-sm opacity-70">
            Your previous comparison will return when this finishes.
          </p>
        </Empty>
      ) : syncResult && tab === "Library" ? (
        <div role="tabpanel" aria-label="Library" className="contents">
          <Panel title="Library">
            <BookSections
              books={books}
              render={(book) => {
                const details = book.rows.filter((row) =>
                  row.conflict
                    ? !["checkedOut", "finished"].includes(row.field)
                    : !LINE_FIELDS.has(row.field) && hasValue(row.value),
                );
                details.sort((a, b) => Number(Boolean(b.conflict)) - Number(Boolean(a.conflict)));
                return (
                  <BookLine
                    key={book.groupId}
                    book={book}
                    progressCell={lineCell(book, "readingProgress")}
                    ratingCell={lineCell(book, "rating")}
                    statusCell={lineCell(book, "readingStatus")}
                    details={details.length ? details.map(fieldDetail) : undefined}
                    open={details.some((row) => row.conflict)}
                  />
                );
              }}
            />
          </Panel>
        </div>
      ) : syncResult ? (
        <div role="tabpanel" aria-label="Shelf" className="contents">
          <p role="status" className="text-sm opacity-70">
            {new Set(syncResult.rows.map((row) => row.bookId)).size} books · {syncResult.rows.length} fields ·{" "}
            {syncResult.rows.filter((row) => row.conflict).length} need review
            <span className="mt-1 block">
              Last compared:{" "}
              <time dateTime={syncResult.comparedAt}>{new Date(syncResult.comparedAt).toLocaleString()}</time>
            </span>
            {(["libby", "fable"] as const)
              .filter((provider) => !syncResult.plan.schemas[provider].length)
              .map((provider) => (
                <span key={provider} className="mt-1 block">
                  {APP_NAMES[provider]} is not connected.
                </span>
              ))}
          </p>
          {matchBookIds.length > 0 && (
            <Panel title="Unsynced Checkouts">
              <div className="space-y-3">
                {matchBookIds.map((bookId) => {
                  const picker = matchPickerFor(syncResult.plan, bookId);
                  if (!picker) return null;
                  const { book } = picker;
                  if (picker.kind === "exact") {
                    return (
                      <div key={bookId} className="grid grid-cols-[auto_1fr] items-start gap-x-2 text-sm font-semibold">
                        <div className="pt-0.5 text-success">
                          <Check className="size-4" role="img" aria-label="Exact ISBN match" />
                        </div>
                        <div className="min-w-0">
                          <span>
                            {matchHeading({ ...book, format: undefined })}{" "}
                            {book.format && <FormatIcon type={book.format} />}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <label key={bookId} className="flex flex-col gap-2 text-sm font-semibold">
                      <span>
                        {matchHeading({ ...book, format: undefined })}{" "}
                        {book.format && <FormatIcon type={book.format} />}
                      </span>
                      <select
                        className="select w-full"
                        aria-label={`Match ${book.title}`}
                        value={picker.selected}
                        disabled={busy || !saved || !picker.hasChoice}
                        onChange={(event) =>
                          void sync(applyMatchChoice(syncResult.plan.options, bookId, event.target.value))
                        }
                      >
                        <option value="">
                          {picker.automaticAdd
                            ? "Use suggested edition"
                            : picker.hasChoice
                              ? "Leave unmatched"
                              : picker.noCatalogResult}
                        </option>
                        {picker.libraryCandidates.length > 0 && (
                          <optgroup label="Fable library">
                            {picker.libraryCandidates.map((candidate) => (
                              <option key={`library:${candidate.bookId}`} value={`library:${candidate.bookId}`}>
                                {candidate.format && candidate.format !== "print"
                                  ? `${formatIcon(candidate.format)} `
                                  : ""}
                                {formatEdition(candidate)}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {picker.catalogCandidates.length > 0 && (
                          <optgroup label="Fable catalog">
                            {picker.catalogCandidates.map((candidate) => (
                              <option key={`catalog:${candidate.id}`} value={`catalog:${candidate.id}`}>
                                {candidate.format && candidate.format !== "print"
                                  ? `${formatIcon(candidate.format)} `
                                  : ""}
                                {formatEdition(candidate)}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      {picker.hasChoice && picker.catalogLookupFailed && (
                        <span className="font-normal">{picker.noCatalogResult}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </Panel>
          )}
          {settings?.progress === "choose" && syncResult.plan.groups.some((group) => group.libby.length > 1) && (
            <Panel title="Choose progress editions">
              <div className="space-y-3">
                {syncResult.plan.groups
                  .filter((group) => group.libby.length > 1)
                  .map((group) => (
                    <label key={group.groupId} className="flex flex-col gap-2 text-sm font-semibold">
                      <span>Progress edition for {group.title}</span>
                      <select
                        aria-label={`Progress edition for ${group.title}`}
                        className="select w-full"
                        disabled={busy || !saved}
                        value={syncResult.plan.options.editions?.[group.groupId] ?? ""}
                        onChange={(event) =>
                          sync({
                            ...syncResult.plan.options,
                            editions: { ...syncResult.plan.options.editions, [group.groupId]: event.target.value },
                          })
                        }
                      >
                        <option value="">Choose an edition</option>
                        {group.libby.map((book, index) => (
                          <option key={book.bookId} value={book.bookId}>
                            Edition {index + 1}: {displayValue(book.fields.readingProgress?.value, "readingProgress")}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
              </div>
            </Panel>
          )}
          <Panel>
            {syncResult.plan.operations.some((operation) => operation.removal) && (
              <div className="alert alert-error mb-4">
                <strong>
                  REMOVALS: some changes clear fields or remove memberships. They are never applied without explicit
                  review.
                </strong>
              </div>
            )}
            {!shelfBooks.some((book) => book.checkedOut) && (
              <p>{syncResult.plan.schemas.libby.length ? "Nothing checked out" : "Connect Libby to see your Shelf."}</p>
            )}
            <BookSections
              books={shelfBooks}
              pending
              afterCheckedOut={
                libbyConnected && (
                  <PastCheckouts
                    data={pastCheckouts}
                    error={past.error}
                    loading={(past.loading || cardsLoading) && !pastCheckouts}
                    reload={past.reload}
                    checkedOut={
                      new Set(
                        syncResult.plan.snapshots.libby.flatMap((book) => (book.providerId ? [book.providerId] : [])),
                      )
                    }
                    fable={syncResult.plan.snapshots.fable}
                  />
                )
              }
              render={(book) => {
                const retained = returnedBooks.has(book.groupId);
                const group = bookGroups.get(book.groupId);
                const line = shelfLineModel(
                  book,
                  visibleOperations.filter((operation) => operation.groupId === book.groupId),
                  group,
                  outcomeOf,
                );
                const { selectable, detailOperations, conflictingFields, loan, fablePage } = line;
                // The progress row stays out of the pulldown, so its blocked reason or failure shows by the change.
                const progressNote = line.progressBlocked ? (
                  <span
                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-warning"
                    title={`Blocked: ${line.progressBlocked}`}
                  >
                    <Ban className="size-3.5 shrink-0" aria-hidden="true" />
                    Blocked<span className="sr-only">: {line.progressBlocked}</span>
                  </span>
                ) : line.progressFailure ? (
                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-error">
                    <CircleX className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="capitalize">{line.progressFailure}</span>
                  </span>
                ) : undefined;
                const ratingCell = line.rating ? (
                  <span className="inline-flex items-center gap-1 sm:text-lg">
                    {line.rating.before !== undefined && <Stars value={line.rating.before} />}
                    <span className="opacity-60 text-xs">→</span>
                    <Stars value={line.rating.after} />
                  </span>
                ) : undefined;
                const statusCell = line.status ? (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <ReadingStatus status={line.status.before} />
                    <span className="opacity-60 text-xs">→</span>
                    <ReadingStatus status={line.status.after} />
                  </span>
                ) : undefined;
                const progressCell =
                  line.progressCell !== undefined ? <ProgressValue value={line.progressCell} /> : undefined;
                const libbyId = line.libbyId;
                const reviewLink =
                  libbyId && !retained ? (
                    <span className="py-1.5">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => {
                          setReviewBook(libbyId);
                          go("reviews");
                        }}
                      >
                        Review {book.title}
                      </button>
                    </span>
                  ) : null;
                const links = (openLoan && loan) || fablePage;
                return (
                  <BookLine
                    key={book.groupId}
                    book={book}
                    byline={line.byline}
                    pending={retained || pendingGroups.has(book.groupId)}
                    action={
                      retained ? (
                        <p className="pb-2 text-sm opacity-70">
                          Last seen on your Shelf. Sync is unavailable after return.
                        </p>
                      ) : links || reviewLink ? (
                        <div className="flex flex-wrap items-center gap-x-3 pb-2 text-sm">
                          {reviewLink}
                          {openLoan && loan && (
                            <button
                              type="button"
                              className="link"
                              onClick={() => void openLoan(loan).catch((failure) => setError(String(failure)))}
                            >
                              Open in Libby<span className="sr-only">: {book.title}</span>
                            </button>
                          )}
                          {fablePage && (
                            <a className="link" href={fablePage} target="_blank" rel="noreferrer">
                              Open in Fable<span className="sr-only">: {book.title}</span>
                            </a>
                          )}
                        </div>
                      ) : undefined
                    }
                    progressCell={progressCell}
                    progressChange={line.progressChange}
                    progressNote={progressNote}
                    ratingCell={ratingCell}
                    statusCell={statusCell}
                    lead={
                      <>
                        {selectable.length > 0 && (
                          <input
                            type="checkbox"
                            className="checkbox checkbox-primary checkbox-sm"
                            aria-label={`Apply changes for ${book.title}`}
                            checked={
                              selectable.length > 0 &&
                              selectable.every((operation) => review.selected.includes(operation.id))
                            }
                            disabled={busy || !saved || !selectable.length}
                            onChange={(event) =>
                              selectOperations(
                                selectable.map((operation) => operation.id),
                                event.target.checked,
                              )
                            }
                          />
                        )}
                        {line.applied && (
                          <CircleCheck className="size-4 shrink-0 text-success" role="img" aria-label="Applied" />
                        )}
                      </>
                    }
                    details={
                      detailOperations.length || conflictingFields.length
                        ? [
                            ...detailOperations
                              .toSorted((a, b) => Number(Boolean(b.removal)) - Number(Boolean(a.removal)))
                              .map((operation) => (
                                <SyncChange
                                  key={operation.id}
                                  operation={operation}
                                  disabled={busy || !saved}
                                  selected={review.selected.includes(operation.id)}
                                  removalApproved={review.removals.includes(operation.id)}
                                  outcome={outcomeOf(operation.id)}
                                  onSelect={(value) => toggleReview("selected", operation.id, value)}
                                  onRemoval={(value) => toggleReview("removals", operation.id, value)}
                                />
                              )),
                            ...conflictingFields.map(fieldDetail),
                          ]
                        : undefined
                    }
                    open={detailOperations.some((operation) => operation.removal)}
                  />
                );
              }}
            />
          </Panel>
        </div>
      ) : (
        <Empty icon={<RefreshCw className="size-7" />} title="Compare your libraries">
          <p className="max-w-sm text-center text-sm opacity-70">
            See which source wins for each field before making any account changes.
          </p>
        </Empty>
      )}
    </Screen>
  );
}
