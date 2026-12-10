/** The local server that owns provider credentials, routes, and the request gateway. */
export const LOCAL_SERVER_URL = "http://127.0.0.1:8787";
/** The `/api/status` marker that proves the process on the port is libby-shelf. */
export const LOCAL_SERVER_APP = "libby-shelf";

export const REVIEW_MAX_REQUEST_ID_LENGTH = 128;
export const REVIEW_MAX_PAGE_URL_LENGTH = 2_048;
export const REVIEW_MAX_TEXT_LENGTH = 20_000;

/** The fields every Fable review handoff carries between the UI page, the content script and the service worker. */
export interface FableReviewFields {
  requestId: string;
  pageUrl: string;
  text: string;
}

/** Use this function to bound a Fable review handoff before it is forwarded or acted on. */
export function hasFableReviewFields(value: Partial<FableReviewFields>): value is FableReviewFields {
  return (
    typeof value.requestId === "string" &&
    value.requestId.length > 0 &&
    value.requestId.length <= REVIEW_MAX_REQUEST_ID_LENGTH &&
    typeof value.pageUrl === "string" &&
    value.pageUrl.length > 0 &&
    value.pageUrl.length <= REVIEW_MAX_PAGE_URL_LENGTH &&
    typeof value.text === "string" &&
    value.text.trim().length > 0 &&
    value.text.length <= REVIEW_MAX_TEXT_LENGTH
  );
}

/** Use this function to recognize only an exact Fable book URL for the browser handoff. */
export function isFableBookPage(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.origin === "https://fable.co" && url.pathname.startsWith("/book/") && url.pathname.length > 6;
  } catch {
    return false;
  }
}
