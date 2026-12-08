import { createLiveApi } from "../../ui/src/app/live-api.ts";
import type { LibraryApi } from "../../ui/src/shared/api.ts";

/** The local server's default address (`npm run live`); the manifest grants host permission for it. */
export const LOCAL_SERVER_URL = "http://127.0.0.1:8787";
const STATUS_TIMEOUT_MS = 1_500;

/**
 * Use this function to share sync data with the web app: when the local server answers and trusts this
 * extension, the extension uses the server's API; otherwise it uses `fallback`, its own storage.
 */
export async function chooseLibraryApi(fallback: LibraryApi, fetchImpl: typeof fetch = fetch): Promise<LibraryApi> {
  try {
    const response = await fetchImpl(`${LOCAL_SERVER_URL}/api/status`, {
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    });
    const status: unknown = response.ok ? await response.json() : undefined;
    const isServer = typeof (status as { connected?: unknown } | undefined)?.connected === "boolean";
    return isServer ? createLiveApi(LOCAL_SERVER_URL) : fallback;
  } catch {
    return fallback;
  }
}
