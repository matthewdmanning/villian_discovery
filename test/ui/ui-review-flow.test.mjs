import { expect, it } from "vitest";
import {
  jumpTo,
  reviewChoices,
  skipPatch,
  submitOutcome,
  toggleChoice,
} from "../../ui/src/features/reviews/review-flow.ts";

const FABLE_PAGE = "https://fable.co/book/the-hobbit";
const row = (field, value) => ({ bookId: "libby:42", groupId: "g1", title: "The Hobbit", field, value });
const syncResult = {
  rows: [row("rating", 4.5), row("checkedOut", true)],
  plan: {
    groups: [
      {
        groupId: "g1",
        title: "The Hobbit",
        libby: [{ bookId: "libby:42" }],
        fable: [{ bookId: "fable:1", pageUrl: FABLE_PAGE }],
      },
    ],
  },
};
const draft = (patch) => ({ libbyId: "42", didNotFinish: false, text: "", ...patch });

it("lists matched books with their Fable page and library rating", () => {
  expect(reviewChoices(syncResult, {})).toEqual([
    { title: "The Hobbit", libbyId: "42", pageUrl: FABLE_PAGE, rating: 4.5 },
  ]);
});

it("keeps books with a saved draft listed after a reload, without duplicating matched ones", () => {
  const drafts = {
    42: draft({ text: "Loved it" }),
    77: draft({ libbyId: "77", title: "Dune", pageUrl: "https://fable.co/book/dune" }),
    88: draft({ libbyId: "88" }),
  };
  expect(reviewChoices(undefined, drafts)).toEqual([
    { title: "42", libbyId: "42", pageUrl: undefined, rating: undefined },
    { title: "Dune", libbyId: "77", pageUrl: "https://fable.co/book/dune", rating: undefined },
    { title: "88", libbyId: "88", pageUrl: undefined, rating: undefined },
  ]);
  expect(reviewChoices(syncResult, drafts).map((book) => book.libbyId)).toEqual(["42", "77", "88"]);
});

it("ignores Fable pages that cannot hold a review", () => {
  const result = {
    ...syncResult,
    plan: {
      groups: [{ ...syncResult.plan.groups[0], fable: [{ bookId: "fable:1", pageUrl: "https://fable.co/club/x" }] }],
    },
  };
  expect(reviewChoices(result, {})[0].pageUrl).toBeUndefined();
});

it("toggles a choice on and off", () => {
  const added = toggleChoice(draft({ highlights: ["Story"] }), "highlights", "Writing");
  expect(added).toEqual({ highlights: ["Story", "Writing"] });
  expect(toggleChoice(draft({ highlights: ["Story", "Writing"] }), "highlights", "Story")).toEqual({
    highlights: ["Writing"],
  });
  expect(toggleChoice(draft({}), "audience", "Romance")).toEqual({ audience: ["Romance"] });
});

it("clears a skipped question by its kind", () => {
  expect(skipPatch({ step: "Plot", title: "Plot", field: "plot", kind: "multi" })).toEqual({ plot: [] });
  expect(skipPatch({ step: "Spice", title: "Spice", field: "spice", kind: "single" })).toEqual({ spice: undefined });
});

it("sends the reader back to the rating when jumping ahead without one", () => {
  expect(jumpTo(3, false)).toEqual({ step: 0, message: "Choose a star rating to continue." });
  expect(jumpTo(3, true)).toEqual({ step: 3, message: "" });
  expect(jumpTo(0, false)).toEqual({ step: 0, message: "" });
});

it("walks the steps, then asks for text before sending", () => {
  const base = { stepCount: 5, hasRating: true, text: "Great" };
  expect(submitOutcome({ ...base, step: 0, hasRating: false })).toEqual({
    kind: "message",
    message: "Choose a star rating to continue.",
  });
  expect(submitOutcome({ ...base, step: 2 })).toEqual({ kind: "next" });
  expect(submitOutcome({ ...base, step: 4, text: "  \n" })).toEqual({
    kind: "message",
    message: "Write a review before opening Fable.",
  });
  expect(submitOutcome({ ...base, step: 4 })).toEqual({ kind: "send" });
});
