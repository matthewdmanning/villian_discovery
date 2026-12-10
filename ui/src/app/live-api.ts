import type { ApiContract, ApiRoute } from "../../../src/shared/api-routes.ts";
import type { LibraryApi } from "../shared/api.ts";

// The launcher restarts a stopped server within seconds; the page waits for it instead of failing.
const SERVER_RESTART_WAIT_MS = 60_000;

/**
 * Use this function to call the local live server; a failed call throws the server's error message. When the
 * server does not answer, a call that is safe to repeat waits for the restarted server and sends again. Borrow
 * and apply calls are never sent twice.
 */
export async function call<Route extends ApiRoute>(
  route: Route,
  body?: ApiContract[Route]["input"],
  repeatable = true,
): Promise<ApiContract[Route]["output"]> {
  const [method, url] = route.split(" ") as [string, string];
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  let response: Response;
  for (const deadline = Date.now() + SERVER_RESTART_WAIT_MS; ; await new Promise((r) => setTimeout(r, 2_000))) {
    try {
      response = await fetch(url, init);
      break;
    } catch (error) {
      if (!repeatable || Date.now() > deadline) throw error;
    }
  }
  const result = (await response.json()) as ApiContract[Route]["output"] & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Request failed: ${url}`);
  return result;
}

/** The UI's API over the local live server (`npm run live`); sync reads both apps and never writes. */
export const liveApi: LibraryApi = {
  demo: false,
  reviews: {
    read: () => call("GET /api/reviews"),
    // Saving one book's whole draft is safe to repeat after a server restart.
    write: async (draft) => {
      await call("PUT /api/reviews", { draft });
    },
  },
  cards: () => call("GET /api/cards"),
  shelfSection: (section) => call(`GET /api/shelf/${section}`),
  shelfTitles: (ids) => call("POST /api/shelf/titles", { ids }),
  tags: () => call("GET /api/tags"),
  lists: () => call("GET /api/lists"),
  pastCheckouts: () => call("GET /api/past-checkouts"),
  listAvailability: (titleId) => call("POST /api/lists/availability", { titleId }),
  lookupIsbn: (isbn) => call("POST /api/isbn", { isbn }),
  resolveIsbn: (isbn) => call("POST /api/isbn/resolve", { isbn }),
  search: (book, config) => call("POST /api/search", { book, config }),
  searchAwards: (query) => call("POST /api/awards/search", { query }),
  run: (books, config) => call("POST /api/run", { books, config }, false),
  previewSync: (options) => call("POST /api/sync/preview", options ?? {}),
  applySync: (planId, approvals) => call("POST /api/sync/apply", { planId, approvals }, false),
  getSyncSettings: () => call("GET /api/sync/settings"),
  saveSyncSettings: (input) => call("PUT /api/sync/settings", input),
};

export { liveApi as api };
