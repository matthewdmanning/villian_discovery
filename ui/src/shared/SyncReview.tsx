/** How a review reached Fable: typed into its review box, copied for the user to paste, or neither. */
export type ReviewDelivery = "pasted" | "copied" | "manual";
/** Open a Fable book page and hand it the review text. */
export type PostReview = (pageUrl: string, text: string) => Promise<ReviewDelivery>;

const LOCAL_UI_ORIGIN = "http://127.0.0.1:8787";
/** How long to wait for the extension to say it received the request; no answer means no extension. */
const FABLE_BRIDGE_ACK_TIMEOUT_MS = 500;
/** How long the extension may take to load Fable and fill its review box: its 20 s page load, its 8 s box search, and a margin. */
const FABLE_BRIDGE_RESULT_TIMEOUT_MS = 35_000;

/** Use this function outside the extension: copy the review and ask the local extension bridge to open Fable. */
export async function copyAndOpen(pageUrl: string, text: string): Promise<ReviewDelivery> {
  const copied =
    typeof navigator !== "undefined" && navigator.clipboard
      ? await navigator.clipboard.writeText(text).then(
          () => true,
          () => false,
        )
      : false;

  const currentOrigin = typeof location === "undefined" ? "" : location.origin;
  let localUi = false;
  try {
    const parsedOrigin = new URL(currentOrigin);
    localUi = parsedOrigin.origin === LOCAL_UI_ORIGIN;
  } catch {
    localUi = false;
  }

  if (localUi) {
    const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    let acknowledged = false;
    const delivery = await new Promise<ReviewDelivery | undefined>((resolve) => {
      let settled = false;
      let timeoutId: number | undefined;
      const finish = (value: ReviewDelivery | undefined) => {
        if (settled) return;
        settled = true;
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        window.removeEventListener("message", onMessage);
        resolve(value);
      };
      const onMessage = (event: MessageEvent) => {
        if (event.source !== window || event.origin !== LOCAL_UI_ORIGIN) return;
        const data = event.data as Record<string, unknown> | null;
        if (data?.source !== "libby-shelf-extension" || data?.requestId !== requestId) return;
        if (data.type === "fable-review-received") {
          // The extension is there and working, so wait for its result instead of opening a second tab.
          acknowledged = true;
          if (timeoutId !== undefined) window.clearTimeout(timeoutId);
          timeoutId = window.setTimeout(() => finish(undefined), FABLE_BRIDGE_RESULT_TIMEOUT_MS);
          return;
        }
        if (data.type !== "fable-review-result") return;
        if (data.ok !== true) {
          finish(undefined);
          return;
        }
        const result = data.result;
        finish(result === "pasted" || result === "copied" || result === "manual" ? result : undefined);
      };
      window.addEventListener("message", onMessage);
      timeoutId = window.setTimeout(() => finish(undefined), FABLE_BRIDGE_ACK_TIMEOUT_MS);
      try {
        window.postMessage(
          { source: "libby-shelf-ui", type: "fable-review", requestId, pageUrl, text },
          LOCAL_UI_ORIGIN,
        );
      } catch {
        finish(undefined);
      }
    });
    // The extension cannot reach the clipboard from its service worker, so it reports "manual" for a review this page already copied.
    if (delivery) return delivery === "manual" && copied ? "copied" : delivery;
    // Once the extension took the request it may already show Fable, and the click is too old to open a tab:
    // the browser would block it. The review stays copied, and the page's Fable link opens the book.
    if (acknowledged) return copied ? "copied" : "manual";
  }

  window.open(pageUrl, "_blank", "noopener,noreferrer");
  return copied ? "copied" : "manual";
}
