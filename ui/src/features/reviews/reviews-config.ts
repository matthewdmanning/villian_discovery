export const EMOJIS = [
  ["😍", "Loved it"],
  ["🥰", "Heartwarming"],
  ["😂", "Funny"],
  ["😭", "Heartbreaking"],
  ["😮", "Surprising"],
  ["😱", "Shocking"],
  ["😌", "Comforting"],
  ["🤔", "Thoughtful"],
  ["🥹", "Moving"],
  ["😬", "Tense"],
  ["🤩", "Amazing"],
  ["😴", "Slow"],
  ["😤", "Frustrating"],
  ["😢", "Sad"],
  ["🥳", "Joyful"],
  ["😳", "Intense"],
  ["😐", "Mixed feelings"],
  ["🙃", "Quirky"],
  ["💔", "Devastating"],
  ["✨", "Magical"],
  ["🔥", "Exciting"],
  ["🫶", "Tender"],
  ["🧠", "Clever"],
  ["😕", "Confusing"],
] as const;
export const HIGHLIGHTS = [
  ["📖", "Story"],
  ["👥", "Characters"],
  ["✍️", "Writing"],
  ["🌍", "World"],
  ["⏱️", "Pacing"],
  ["🎭", "Emotion"],
  ["🎧", "Narration"],
  ["💡", "Ideas"],
] as const;
export const AUDIENCE = [
  ["🎢", "Twists"],
  ["💕", "Romance"],
  ["🔎", "Mystery"],
  ["🧙", "Fantasy"],
  ["🚀", "Science fiction"],
  ["🌱", "Growth"],
  ["🏛️", "History"],
  ["😄", "Humor"],
] as const;
/** One question in the review flow: what it asks, which draft field it fills, and how it is answered. */
export type ReviewStep =
  | { step: string; title: string; field: "rating" }
  | { step: string; title: string; field: "emoji"; kind: "single" }
  | { step: string; title: string; field: ListField; kind: "multi" }
  | { step: string; title: string; field: "text" };
type ListField = "highlights" | "audience";

const RATING: ReviewStep = { step: "Rating", title: "How would you rate it?", field: "rating" };
const REACTION: ReviewStep = { step: "Reaction", title: "How did it make you feel?", field: "emoji", kind: "single" };
const WRITTEN: ReviewStep = { step: "Written review", title: "Write your review", field: "text" };
const multi = (step: string, field: ListField, title = step): ReviewStep => ({ step, title, field, kind: "multi" });

/** The review questions, in order. */
export const STEPS: readonly ReviewStep[] = [
  RATING,
  REACTION,
  multi("Highlights", "highlights", "What stood out?"),
  multi("Recommend", "audience", "Who might enjoy it?"),
  WRITTEN,
];
