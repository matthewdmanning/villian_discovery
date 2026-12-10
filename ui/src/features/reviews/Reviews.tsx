import { useEffect, useRef, useState } from "react";
import { type ReviewDraft, useStore } from "../../app/store.tsx";
import { Stars } from "../../shared/SyncBook.tsx";
import { copyAndOpen, type PostReview } from "../../shared/SyncReview.tsx";
import { Panel, Screen } from "../../shared/ui.tsx";
import { draftFor, effectiveRating, jumpTo, reviewChoices, submitOutcome, toggleChoice } from "./review-flow.ts";
import { AUDIENCE, EMOJIS, HIGHLIGHTS, type ReviewStep, STEPS } from "./reviews-config.ts";
import { useReviewSubmit } from "./use-review-submit.ts";

/** Compose a review for a matched Fable book. */
export function Reviews({ postReview = copyAndOpen }: { postReview?: PostReview } = {}) {
  const {
    syncResult,
    reviewBook,
    setReviewBook,
    reviewDrafts,
    setReviewDraft,
    reviewReady,
    reviewError,
    flushReviews,
  } = useStore();
  const [step, setStep] = useState(0);
  const steps = STEPS;
  const currentStep = steps[step];
  const field = currentStep?.field;
  const [message, setMessage] = useState("");
  const { busy, send } = useReviewSubmit({ flushReviews, postReview, setMessage });
  const heading = useRef<HTMLHeadingElement>(null);
  const books = reviewChoices(syncResult, reviewDrafts);
  const selected = books.find((book) => book.libbyId === reviewBook);
  const draft = draftFor(selected, reviewDrafts);
  const selectedPage = selected?.libbyId;
  const focusKey = selectedPage ? `${selectedPage}:${step}` : undefined;
  useEffect(() => {
    if (focusKey) heading.current?.focus();
  }, [focusKey]);
  const change = (patch: Partial<ReviewDraft>) => {
    if (selected)
      setReviewDraft(selected.libbyId, { title: selected.title, pageUrl: selected.pageUrl ?? draft.pageUrl, ...patch });
  };
  const toggle = (listField: Extract<ReviewStep, { kind: "multi" }>["field"], value: string) => {
    change(toggleChoice(draft, listField, value));
  };
  const choose = (libbyId: string) => {
    setReviewBook(libbyId);
    setStep(0);
    setMessage("");
  };

  return (
    <Screen id="reviews">
      {reviewError && (
        <p role="alert" className="alert alert-error">
          {reviewError}
        </p>
      )}
      {!reviewReady ? (
        <p role="status">Loading saved reviews…</p>
      ) : !selected ? (
        <Panel title="Choose a book">
          {books.length ? (
            <ul className="space-y-2">
              {books.map((book) => (
                <li key={book.libbyId}>
                  <button
                    type="button"
                    className="btn btn-outline w-full justify-start text-left"
                    onClick={() => choose(book.libbyId)}
                  >
                    {book.title}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Gather your library data to find books with Fable pages to review.</p>
          )}
        </Panel>
      ) : (
        <Panel className="max-w-2xl mx-auto">
          <button
            type="button"
            className="btn btn-ghost btn-sm mb-4"
            onClick={() => {
              setReviewBook(undefined);
              setMessage("");
            }}
          >
            ← All books
          </button>
          <p className="font-display text-lg font-semibold">{selected.title}</p>
          <nav aria-label="Review progress" className="my-4">
            <ol className="flex flex-wrap gap-2">
              {steps.map(({ step: label }, index) => (
                <li key={label} aria-current={index === step ? "step" : undefined}>
                  <button
                    type="button"
                    className={`btn btn-sm ${index === step ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => {
                      const target = jumpTo(index, Boolean(effectiveRating(draft, selected)));
                      setStep(target.step);
                      setMessage(target.message);
                    }}
                  >
                    {index + 1}. {label}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const outcome = submitOutcome({
                step,
                stepCount: steps.length,
                hasRating: Boolean(effectiveRating(draft, selected)),
                text: draft.text,
              });
              if (outcome.kind === "message") {
                setMessage(outcome.message);
                return;
              }
              setMessage("");
              if (outcome.kind === "next") {
                setStep(step + 1);
                return;
              }
              await send(selected, draft);
            }}
          >
            <h2 ref={heading} tabIndex={-1} className="font-display text-2xl font-bold mb-4">
              {currentStep?.title}
            </h2>
            {field === "rating" && (
              <div className="space-y-6">
                <div>
                  <label htmlFor="review-rating" className="block font-semibold mb-2">
                    Rating: {effectiveRating(draft, selected)} of 5 stars
                  </label>
                  <div className="text-4xl mb-3">
                    <Stars value={effectiveRating(draft, selected)} />
                  </div>
                  <input
                    id="review-rating"
                    name="rating"
                    type="range"
                    min="0"
                    max="5"
                    step="0.25"
                    value={effectiveRating(draft, selected)}
                    className="range range-primary w-full"
                    onChange={(event) => change({ rating: Number(event.target.value) })}
                  />
                  <p className="text-sm opacity-75">Move in quarter-star steps.</p>
                </div>
                <label className="flex min-h-12 items-center gap-3">
                  <input
                    type="checkbox"
                    name="didNotFinish"
                    className="checkbox checkbox-primary"
                    checked={draft.didNotFinish}
                    onChange={(event) => change({ didNotFinish: event.target.checked })}
                  />
                  Did Not Finish
                </label>
              </div>
            )}
            {field === "emoji" && (
              <fieldset>
                <legend className="mb-3">Choose one emoji</legend>
                <div className="max-h-80 overflow-y-auto rounded-box border border-base-300 p-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {EMOJIS.map(([emoji, label]) => (
                    <label
                      key={emoji}
                      className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-box border p-2 text-center focus-within:outline-2 focus-within:outline-primary ${draft.emoji === emoji ? "border-primary bg-primary/10" : "border-base-300"}`}
                    >
                      <input
                        type="radio"
                        name="emoji"
                        value={emoji}
                        className="sr-only"
                        checked={draft.emoji === emoji}
                        onChange={() => change({ emoji })}
                      />
                      <span aria-hidden="true" className="text-4xl">
                        {emoji}
                      </span>
                      <span className="mt-1 text-xs">{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {(field === "highlights" || field === "audience") && (
              <fieldset>
                <legend className="mb-3">Pick any number, or skip this question.</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(field === "highlights" ? HIGHLIGHTS : AUDIENCE).map(([icon, label]) => {
                    return (
                      <label
                        key={label}
                        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-box border p-2 text-center focus-within:outline-2 focus-within:outline-primary ${(draft[field] ?? []).includes(label) ? "border-primary bg-primary/10" : "border-base-300"}`}
                      >
                        <input
                          type="checkbox"
                          name={field}
                          value={label}
                          className="sr-only"
                          checked={(draft[field] ?? []).includes(label)}
                          onChange={() => toggle(field, label)}
                        />
                        <span aria-hidden="true" className="text-3xl">
                          {icon}
                        </span>
                        <span className="mt-1 text-sm">{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {field === "text" && (
              <div>
                <label htmlFor="review-text" className="block font-semibold mb-2">
                  Your review
                </label>
                <textarea
                  id="review-text"
                  name="review"
                  rows={8}
                  className="textarea w-full text-base"
                  value={draft.text}
                  onChange={(event) => change({ text: event.target.value })}
                />
                <p className="mt-2 text-sm opacity-75">
                  Your rating and choices stay here. Only the written review is handed to Fable.
                </p>
              </div>
            )}
            <div className="flex justify-between gap-3 mt-6">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={step === 0 || busy}
                onClick={() => setStep(step - 1)}
              >
                Back
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {step === steps.length - 1
                  ? (selected.pageUrl ?? draft.pageUrl)
                    ? "Open review in Fable"
                    : "Save review"
                  : "Next"}
              </button>
            </div>
            <p role="status" className="mt-3 text-sm">
              {message}
            </p>
          </form>
        </Panel>
      )}
    </Screen>
  );
}
