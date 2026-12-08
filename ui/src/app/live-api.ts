import type { LibraryApi } from "../shared/api.ts";

// The launcher restarts a stopped server within seconds; the page waits for it instead of failing.
const SERVER_RESTART_WAIT_MS = 60_000;

/**
 * Use this function to call the local live server at `baseUrl` (empty for the page's own server); a failed call
 * throws the server's error message. When the server does not answer, a call that is safe to repeat waits for the
 * restarted server and sends again. Borrow and apply calls are never sent twice.
 */
export async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  repeatable = true,
  baseUrl = "",
): Promise<T> {
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  let response: Response;
  for (const deadline = Date.now() + SERVER_RESTART_WAIT_MS; ; await new Promise((r) => setTimeout(r, 2_000))) {
    try {
      response = await fetch(`${baseUrl}/api/${path}`, init);
      break;
    } catch (error) {
      if (!repeatable || Date.now() > deadline) throw error;
    }
  }
  const result = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Request failed: ${path}`);
  return result;
}

/** Use this function to build the UI's API over the local live server at `baseUrl`; sync reads both apps and never writes. */
export function createLiveApi(baseUrl = ""): LibraryApi {
  const send = <T>(method: string, path: string, body?: unknown, repeatable = true) =>
    call<T>(method, path, body, repeatable, baseUrl);
  return {
    demo: false,
    reviews: {
      read: () => send("GET", "reviews"),
      // Saving one book's whole draft is safe to repeat after a server restart.
      write: (draft) => send<void>("PUT", "reviews", { draft }),
    },
    cards: () => send("GET", "cards"),
    shelf: () => send("GET", "shelf"),
    tags: () => send("GET", "tags"),
    lists: () => send("GET", "lists"),
    pastCheckouts: () => send("GET", "past-checkouts"),
    listAvailability: (titleId) => send("POST", "lists/availability", { titleId }),
    lookupIsbn: (isbn) => send("POST", "isbn", { isbn }),
    search: (book, config) => send("POST", "search", { book, config }),
    run: (books, config) => send("POST", "run", { books, config }, false),
    previewSync: (options) => send("POST", "sync/preview", options ?? {}),
    applySync: (planId, approvals) => send("POST", "sync/apply", { planId, approvals }, false),
    getSyncSettings: () => send("GET", "sync/settings"),
    saveSyncSettings: (input) => send("PUT", "sync/settings", input),
  };
}

/** The UI's API over the page's own local live server (`npm run live`). */
export const liveApi = createLiveApi();
