import { errorMessage } from "../shared/util.js";
import type { LibbyClient } from "./libby-client.js";
import { timelineFromResponse } from "./libby-timeline.js";

/** A returned title as its source lists it, before the Shelf adds format and narrator. */
export interface ReturnedRow {
  id: string;
  title: string;
  author?: string;
}

export type ReturnedRows = { status: "available"; rows: ReturnedRow[] } | { status: "unavailable"; reason: string };

/** The Libby requests returned titles are read from. */
export type ReturnedClient = Pick<LibbyClient, "timelineLoans">;

/**
 * Use this function to read returned titles from Libby's loan timeline: entries that record a return, one per
 * title, newest first. Current loans are still included; the Shelf leaves those out.
 */
export async function readReturnedRows(client: ReturnedClient): Promise<ReturnedRows> {
  let timeline: ReturnType<typeof timelineFromResponse>;
  try {
    timeline = timelineFromResponse(await client.timelineLoans());
  } catch (error) {
    return { status: "unavailable", reason: `Could not read Libby's loan timeline: ${errorMessage(error)}` };
  }
  const rows = new Map<string, ReturnedRow>();
  for (const { title, author, activity } of timeline.toSorted((left, right) => right.timestamp - left.timestamp)) {
    // The timeline records every activity; only returns belong on this tab.
    if (activity && !/return/i.test(activity)) continue;
    if (!rows.has(title.titleId))
      rows.set(title.titleId, { id: title.titleId, title: title.text, ...(author ? { author } : {}) });
  }
  return { status: "available", rows: [...rows.values()] };
}
