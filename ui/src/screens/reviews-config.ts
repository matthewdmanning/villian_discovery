import type { ReviewDraft } from "../lib/store.tsx";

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
export const STEPS = ["Rating", "Reaction", "Highlights", "Recommend", "Written review"] as const;
export const EXTENSION_STEPS = [
  "Rating",
  "Reaction",
  "Spice",
  "Characters",
  "Content",
  "Plot",
  "Setting",
  "Writing Style",
  "Written review",
] as const;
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
export const EMPTY: ReviewDraft = { didNotFinish: false, highlights: [], audience: [], text: "" };
