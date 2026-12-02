import { useEffect, useRef, useState } from "react";
import { isReviewPageUrl } from "../../../src/review-io.ts";
import { Stars } from "../components/SyncBook.tsx";
import { copyAndOpen, type PostReview } from "../components/SyncReview.tsx";
import { Panel, Screen } from "../components/ui.tsx";
import { type ReviewDraft, useStore } from "../lib/store.tsx";
import { summarizeBooks } from "../lib/sync-books.ts";
import { AUDIENCE, CATEGORIES, EMOJIS, EMPTY, EXTENSION_STEPS, HIGHLIGHTS, SPICE, STEPS } from "./reviews-config.ts";

/** Compose a review for a matched Fable book. */
export function Reviews({
  postReview = copyAndOpen,
  showStepNavigation = true,
}: {
  postReview?: PostReview;
  showStepNavigation?: boolean;
} = {}) {
  const {
    syncResult,
    reviewPage,
    setReviewPage,
    reviewDrafts,
    setReviewDraft,
    reviewReady,
    reviewError,
    flushReviews,
  } = useStore();
  const [step, setStep] = useState(0);
  const steps = showStepNavigation ? STEPS : EXTENSION_STEPS;
  const currentStep = steps[step];
  const [busy, setBusy] = useState(false);
  const [hoverRating, setHoverRating] = useState<number>();
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const groups = new Map(syncResult?.plan.groups.map((group) => [group.groupId, group]));
  const books = summarizeBooks(syncResult?.rows ?? [])
    .map((book) => ({
      title: book.title,
      pageUrl: groups.get(book.groupId)?.fable.find((entry) => entry.pageUrl)?.pageUrl,
      rating: book.rating,
    }))
    .filter((book): book is { title: string; pageUrl: string; rating: number | undefined } =>
      Boolean(book.pageUrl && isReviewPageUrl(book.pageUrl)),
    );
  const selected = books.find((book) => book.pageUrl === reviewPage);
  const draft = selected ? (reviewDrafts[selected.pageUrl] ?? EMPTY) : EMPTY;
  const selectedPage = selected?.pageUrl;
  const focusKey = selectedPage ? `${selectedPage}:${step}` : undefined;
  useEffect(() => {
    if (focusKey) heading.current?.focus();
  }, [focusKey]);
  const change = (patch: Partial<ReviewDraft>) => {
    if (selected) setReviewDraft(selected.pageUrl, patch);
  };
  const toggle = (
    field: "highlights" | "audience" | "characters" | "content" | "plot" | "setting" | "writingStyle",
    value: string,
  ) => {
    const current = draft[field] ?? [];
    change({ [field]: current.includes(value) ? current.filter((item) => item !== value) : [...current, value] });
  };
  const choose = (pageUrl: string) => {
    setReviewPage(pageUrl);
    setStep(0);
    setMessage("");
  };
  const skip = () => {
    if (currentStep === "Reaction") change({ emoji: "" });
    else if (currentStep === "Spice") change({ spice: "" });
    else if (currentStep === "Characters") change({ characters: [] });
    else if (currentStep === "Content") change({ content: [] });
    else if (currentStep === "Plot") change({ plot: [] });
    else if (currentStep === "Setting") change({ setting: [] });
    else if (currentStep === "Writing Style") change({ writingStyle: [] });
    else if (currentStep === "Written review") {
      // Leave without posting; the written text stays saved.
      setReviewPage(undefined);
      setStep(0);
      return;
    }
    setMessage("");
    setStep(step + 1);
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
                <li key={book.pageUrl}>
                  <button
                    type="button"
                    className="btn btn-outline w-full justify-start text-left"
                    onClick={() => choose(book.pageUrl)}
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
              setReviewPage(undefined);
              setMessage("");
            }}
          >
            ← All books
          </button>
          <p className="font-display text-lg font-semibold">{selected.title}</p>
          {showStepNavigation && (
            <nav aria-label="Review progress" className="my-4">
              <ol className="flex flex-wrap gap-2">
                {steps.map((label, index) => (
                  <li key={label} aria-current={index === step ? "step" : undefined}>
                    <button
                      type="button"
                      className={`btn btn-sm ${index === step ? "btn-primary" : "btn-ghost"}`}
                      onClick={() => {
                        if (index > 0 && !(draft.rating ?? selected.rating ?? 0)) {
                          setStep(0);
                          setMessage("Choose a star rating to continue.");
                          return;
                        }
                        setMessage("");
                        setStep(index);
                      }}
                    >
                      {index + 1}. {label}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (step === 0 && !(draft.rating ?? selected.rating ?? 0)) {
                setMessage("Choose a star rating to continue.");
                return;
              }
              setMessage("");
              if (step < steps.length - 1) {
                setStep(step + 1);
                return;
              }
              if (!draft.text.trim()) {
                setMessage("Write a review before opening Fable.");
                return;
              }
              setBusy(true);
              setMessage("");
              try {
                await flushReviews();
              } catch (error) {
                setMessage(`Could not save review: ${error instanceof Error ? error.message : String(error)}`);
                setBusy(false);
                return;
              }
              try {
                const result = await postReview(selected.pageUrl, draft.text.trim());
                setMessage(
                  {
                    pasted: "Pasted into Fable's review box. Check it, then post it on Fable.",
                    copied: "Copied. Paste it into Fable's review box.",
                    manual: "Could not copy. Copy your review by hand, then paste it into Fable's review box.",
                  }[result],
                );
              } catch (error) {
                setMessage(`Could not open Fable: ${error instanceof Error ? error.message : String(error)}`);
              } finally {
                setBusy(false);
              }
            }}
          >
            <h2 ref={heading} tabIndex={-1} className="font-display text-2xl font-bold mb-4">
              {currentStep === "Rating"
                ? "How would you rate it?"
                : currentStep === "Reaction"
                  ? "How did it make you feel?"
                  : currentStep === "Spice"
                    ? "How spicy was this book?"
                    : currentStep === "Highlights"
                      ? "What stood out?"
                      : currentStep === "Recommend"
                        ? "Who might enjoy it?"
                        : currentStep === "Written review"
                          ? "Write your review"
                          : currentStep}
            </h2>
            {currentStep === "Rating" && (
              <div className="space-y-6">
                {showStepNavigation ? (
                  <div>
                    <label htmlFor="review-rating" className="block font-semibold mb-2">
                      Rating: {draft.rating ?? selected.rating ?? 0} of 5 stars
                    </label>
                    <div className="text-4xl mb-3">
                      <Stars value={draft.rating ?? selected.rating ?? 0} />
                    </div>
                    <input
                      id="review-rating"
                      name="rating"
                      type="range"
                      min="0"
                      max="5"
                      step="0.25"
                      value={draft.rating ?? selected.rating ?? 0}
                      className="range range-primary w-full"
                      onChange={(event) => change({ rating: Number(event.target.value) })}
                    />
                    <p className="text-sm opacity-75">Move in quarter-star steps.</p>
                  </div>
                ) : (
                  <fieldset>
                    <legend className="font-semibold mb-2">Choose a rating</legend>
                    <div className="relative inline-block text-4xl">
                      <Stars value={hoverRating ?? draft.rating ?? selected.rating ?? 0} />
                      <span className="absolute inset-0 flex">
                        {Array.from({ length: 20 }, (_, index) => {
                          const value = (index + 1) / 4;
                          return (
                            <label
                              key={value}
                              className="h-full flex-1 cursor-pointer focus-within:outline-2 focus-within:outline-primary"
                              onMouseEnter={() => setHoverRating(value)}
                              onMouseLeave={() => setHoverRating(undefined)}
                            >
                              <input
                                type="radio"
                                name="rating"
                                value={value}
                                aria-label={`${value} of 5 stars`}
                                checked={draft.rating === value}
                                onChange={() => change({ rating: value })}
                                className="sr-only"
                              />
                            </label>
                          );
                        })}
                      </span>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 bottom-0 rounded bg-base-100 px-1 text-xs font-bold"
                      >
                        {hoverRating ?? draft.rating ?? selected.rating ?? 0}
                      </span>
                    </div>
                    <p className="text-sm opacity-75">Choose in quarter-star steps.</p>
                  </fieldset>
                )}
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
            {currentStep === "Reaction" && (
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
            {currentStep === "Spice" && (
              <fieldset>
                <legend className="mb-3">Choose one, or skip this question.</legend>
                <div className="grid grid-cols-2 gap-2">
                  {SPICE.map(([emoji, label]) => (
                    <label
                      key={label}
                      className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-box border p-2 text-center focus-within:outline-2 focus-within:outline-primary ${draft.spice === label ? "border-primary bg-primary/10" : "border-base-300"}`}
                    >
                      <input
                        type="radio"
                        name="spice"
                        value={label}
                        className="sr-only"
                        checked={draft.spice === label}
                        onChange={() => change({ spice: label })}
                      />
                      <span aria-hidden="true" className="text-3xl">
                        {emoji}
                      </span>
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {currentStep &&
              currentStep in CATEGORIES &&
              (() => {
                const category = currentStep as keyof typeof CATEGORIES;
                const field = (
                  {
                    Characters: "characters",
                    Content: "content",
                    Plot: "plot",
                    Setting: "setting",
                    "Writing Style": "writingStyle",
                  } as const
                )[category];
                return (
                  <fieldset>
                    <legend className="mb-3">Pick any number, or skip this question.</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {CATEGORIES[category].map((label) => (
                        <label
                          key={label}
                          className={`flex min-h-12 cursor-pointer items-center justify-center rounded-box border p-2 text-center focus-within:outline-2 focus-within:outline-primary ${(draft[field] ?? []).includes(label) ? "border-primary bg-primary/10" : "border-base-300"}`}
                        >
                          <input
                            type="checkbox"
                            name={field}
                            value={label}
                            className="sr-only"
                            checked={(draft[field] ?? []).includes(label)}
                            onChange={() => toggle(field, label)}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })()}
            {(currentStep === "Highlights" || currentStep === "Recommend") && (
              <fieldset>
                <legend className="mb-3">Pick any number, or skip this question.</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(currentStep === "Highlights" ? HIGHLIGHTS : AUDIENCE).map(([icon, label]) => {
                    const field = currentStep === "Highlights" ? "highlights" : "audience";
                    return (
                      <label
                        key={label}
                        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-box border p-2 text-center focus-within:outline-2 focus-within:outline-primary ${draft[field].includes(label) ? "border-primary bg-primary/10" : "border-base-300"}`}
                      >
                        <input
                          type="checkbox"
                          name={field}
                          value={label}
                          className="sr-only"
                          checked={draft[field].includes(label)}
                          onChange={() => toggle(field, label)}
                        />
                        {showStepNavigation && (
                          <span aria-hidden="true" className="text-3xl">
                            {icon}
                          </span>
                        )}
                        <span className="mt-1 text-sm">{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {currentStep === "Written review" && (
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
              {!showStepNavigation && currentStep !== "Rating" && (
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={skip}>
                  Skip
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {step === steps.length - 1 ? "Open review in Fable" : "Next"}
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
