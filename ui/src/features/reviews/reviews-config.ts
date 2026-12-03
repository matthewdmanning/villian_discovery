import type { REVIEW_LIST_FIELDS } from "../../../../src/reviews/review-io.ts";
import type { ReviewDraft } from "../../app/store.tsx";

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
  | { step: string; title: string; field: "emoji" | "spice"; kind: "single" }
  | { step: string; title: string; field: ListField; kind: "multi" }
  | { step: string; title: string; field: "text" };
type ListField = "highlights" | "audience" | (typeof REVIEW_LIST_FIELDS)[number];

const RATING: ReviewStep = { step: "Rating", title: "How would you rate it?", field: "rating" };
const REACTION: ReviewStep = { step: "Reaction", title: "How did it make you feel?", field: "emoji", kind: "single" };
const WRITTEN: ReviewStep = { step: "Written review", title: "Write your review", field: "text" };
const multi = (step: string, field: ListField, title = step): ReviewStep => ({ step, title, field, kind: "multi" });

/** Web app flow. */
export const STEPS: readonly ReviewStep[] = [
  RATING,
  REACTION,
  multi("Highlights", "highlights", "What stood out?"),
  multi("Recommend", "audience", "Who might enjoy it?"),
  WRITTEN,
];
/** Extension flow; it mirrors the questions Fable asks on its own site. */
export const EXTENSION_STEPS: readonly ReviewStep[] = [
  RATING,
  REACTION,
  { step: "Spice", title: "How spicy was this book?", field: "spice", kind: "single" },
  multi("Characters", "characters"),
  multi("Content", "content"),
  multi("Plot", "plot"),
  multi("Setting", "setting"),
  multi("Writing Style", "writingStyle"),
  WRITTEN,
];
export const SPICE = [
  ["🧊", "No spice"],
  ["🌶️", "Mild"],
  ["🌶️🌶️", "Medium"],
  ["🌶️🌶️🌶️", "Hot"],
  ["🌶️🌶️🌶️🌶️", "Very hot"],
] as const;
export const CATEGORIES = {
  Characters: ["Well-developed", "Relatable", "Complex", "Memorable", "Diverse", "Unlikable"],
  Content: ["Emotional", "Funny", "Dark", "Thought-provoking", "Violent", "Heartwarming"],
  Plot: ["Fast-paced", "Slow-paced", "Unpredictable", "Predictable", "Twists", "Character-driven"],
  Setting: ["Immersive", "Atmospheric", "Detailed", "Imaginary", "Historical", "Contemporary"],
  "Writing Style": ["Lyrical", "Easy to read", "Descriptive", "Engaging", "Complex", "Humorous"],
} as const;
export const EMPTY: Omit<ReviewDraft, "libbyId"> = { didNotFinish: false, highlights: [], audience: [], text: "" };
