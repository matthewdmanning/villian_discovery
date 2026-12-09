/** Plain-text lines for award entries. */

import type { AwardEntry } from "./award-source.js";

/** One line per entry, e.g. `Quill Award 2005 — Winner [General Fiction] librarything work 144`, then any title. */
export function formatAwardEntry(entry: AwardEntry): string {
  const year = entry.year === undefined ? "" : ` ${entry.year}`;
  const stages = entry.stages.length ? entry.stages.map(({ label }) => label).join(", ") : "Listed";
  const rank = entry.rank ? ` #${entry.rank}` : "";
  const category = entry.category ? ` [${entry.category}]` : "";
  const title = entry.title ? `: ${entry.title}` : "";
  return `${entry.award.name}${year} — ${stages}${rank}${category} ${entry.source} work ${entry.workId}${title}`;
}
