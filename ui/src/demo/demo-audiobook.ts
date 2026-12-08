import type { Audiobook } from "../features/player/player.ts";

/** Demo title for the browser-only panel. No Libby audio is streamed. */
export const DEMO_AUDIOBOOK: Audiobook = {
  title: "The Lighthouse Ledger",
  author: "Demo Narration",
  duration: 4 * 3600 + 12 * 60,
  chapters: [
    { title: "Opening Credits", start: 0 },
    { title: "Chapter 1: The Keeper", start: 45 },
    { title: "Chapter 2: Fog Season", start: 38 * 60 },
    { title: "Chapter 3: The Ledger", start: 81 * 60 },
    { title: "Chapter 4: Low Tide", start: 2 * 3600 + 5 * 60 },
    { title: "Chapter 5: Signal Fires", start: 2 * 3600 + 58 * 60 },
    { title: "End Credits", start: 4 * 3600 + 10 * 60 },
  ],
};
