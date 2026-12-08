import { isRecord } from "../shared/util.js";
import { type TimelineEntry, timelineFromResponse } from "./libby-timeline.js";

/**
 * Use this function to fetch a timeline from `rawUrl` with `fetchImpl`; depends on `timelineFromResponse`.
 * The share URL is treated as a secret and is never echoed in thrown errors.
 */
export async function readTimelineFromShareUrl(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TimelineEntry[]> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error("Enter a valid https://share.libbyapp.com/ timeline export URL.");
  }
  if (url.protocol !== "https:" || url.hostname !== "share.libbyapp.com") {
    throw new Error("Timeline export URL must use https://share.libbyapp.com/.");
  }

  let response: Response;
  try {
    response = await fetchImpl(url.toString());
  } catch {
    throw new Error("Could not fetch Libby's timeline export URL.");
  }
  if (!response.ok) {
    throw new Error(`Libby's timeline export returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Libby's timeline export was not valid JSON.");
  }
  return timelineFromResponse(payload);
}

/**
 * Use this function to parse a POST /api/timeline/import `input` with `fetchImpl`;
 * depends on `isRecord`, `readTimelineFromShareUrl`, and `timelineFromResponse`. Accepts either:
 * - `{ url: "https://share.libbyapp.com/..." }` (fetched via plain HTTP GET, no session required)
 * - `{ timeline: [...] }` (a previously downloaded Libby JSON export payload)
 */
export async function parseTimelineImportInput(
  input: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<TimelineEntry[]> {
  if (!isRecord(input)) {
    throw new Error("Provide a Libby timeline export URL ({ url }) or JSON export ({ timeline }).");
  }
  if (typeof input.url === "string" && input.url.trim()) {
    return readTimelineFromShareUrl(input.url, fetchImpl);
  }
  if (Array.isArray(input.timeline)) {
    return timelineFromResponse(input);
  }
  throw new Error("Provide a Libby timeline export URL ({ url }) or JSON export ({ timeline }).");
}
