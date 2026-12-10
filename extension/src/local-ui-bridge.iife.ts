import { hasFableReviewFields, LOCAL_SERVER_URL as LOCAL_UI_ORIGIN } from "./local-protocol.ts";

const UI_SOURCE = "libby-shelf-ui";
const EXTENSION_SOURCE = "libby-shelf-extension";
const REQUEST_TYPE = "fable-review";
const RESPONSE_TYPE = "fable-review-result";
const ACK_TYPE = "fable-review-received";

interface FableReviewRequest {
  source: typeof UI_SOURCE;
  type: typeof REQUEST_TYPE;
  requestId: string;
  pageUrl: string;
  text: string;
}

interface FableReviewResponse {
  source: typeof EXTENSION_SOURCE;
  type: typeof RESPONSE_TYPE;
  requestId: string;
  ok: boolean;
  result?: "pasted" | "copied" | "manual";
  error?: string;
}

/** Use this function to accept only messages from the exact local UI page, never an API response or another origin. */
function isLocalUiPage(): boolean {
  return location.origin === LOCAL_UI_ORIGIN && !location.pathname.startsWith("/api/");
}

/** Use this function to validate the narrow Fable handoff message before forwarding it to the service worker. */
function isFableReviewRequest(value: unknown): value is FableReviewRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const request = value as Partial<FableReviewRequest>;
  return request.source === UI_SOURCE && request.type === REQUEST_TYPE && hasFableReviewFields(request);
}

/** Use this function to return the service worker result to the matching local UI request. */
function postResult(response: FableReviewResponse): void {
  window.postMessage(response, LOCAL_UI_ORIGIN);
}

/** Use this function to tell the UI at once that the extension is present, so the UI waits for the slow Fable handoff instead of opening a second tab. */
function postReceived(requestId: string): void {
  window.postMessage({ source: EXTENSION_SOURCE, type: ACK_TYPE, requestId }, LOCAL_UI_ORIGIN);
}

/** Use this function to forward one validated local UI review request and preserve the UI fallback on failure. */
async function forwardFableReview(request: FableReviewRequest): Promise<void> {
  try {
    const result = (await chrome.runtime.sendMessage({
      type: REQUEST_TYPE,
      requestId: request.requestId,
      pageUrl: request.pageUrl,
      text: request.text,
    })) as { ok?: unknown; result?: unknown; error?: unknown } | undefined;
    if (result?.ok !== true || !["pasted", "copied", "manual"].includes(String(result.result))) {
      throw new Error(typeof result?.error === "string" ? result.error : "The extension could not open Fable.");
    }
    postResult({
      source: EXTENSION_SOURCE,
      type: RESPONSE_TYPE,
      requestId: request.requestId,
      ok: true,
      result: result.result as NonNullable<FableReviewResponse["result"]>,
    });
  } catch (error) {
    postResult({
      source: EXTENSION_SOURCE,
      type: RESPONSE_TYPE,
      requestId: request.requestId,
      ok: false,
      error: error instanceof Error ? error.message : "The extension could not open Fable.",
    });
  }
}

if (isLocalUiPage()) {
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== LOCAL_UI_ORIGIN || !isFableReviewRequest(event.data)) return;
    postReceived(event.data.requestId);
    void forwardFableReview(event.data);
  });
}
