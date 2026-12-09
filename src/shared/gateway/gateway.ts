import { ProviderError } from "../errors.js";

/** What one host allows. A host with no policy is refused. */
export interface HostPolicy {
  host: string;
  /** Least time between the end of one request and the start of the next. Requests to a host run one at a time. */
  minGapMs: number;
  /** How long a stored answer stays fresh. 0 stores nothing. */
  cacheTtlMs: number;
  /** The host asks clients to identify themselves with contact details. */
  contactRequired: boolean;
}

export interface StoredResponse {
  storedAt: number;
  status: number;
  body: string;
  contentType?: string;
}

/** Answers kept for repeat queries. Each runtime supplies its own storage. */
export interface ResponseCache {
  get(key: string): Promise<StoredResponse | undefined>;
  set(key: string, value: StoredResponse): Promise<void>;
}

export interface GatewayOptions {
  policies: readonly HostPolicy[];
  /** Product name sent in the User-Agent, such as "villian-discovery/0.1". */
  clientName: string;
  /** Returns the user's contact details; asks the user the first time. Called only for hosts that need contact. */
  contact: () => Promise<string>;
  cache?: ResponseCache;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Seconds as a number, or an HTTP date. Returns undefined when the host gave neither. */
const retryAfterMs = (header: string | null, at: number) => {
  if (!header) return undefined;
  const seconds = Number(header);
  if (header.trim() !== "" && Number.isFinite(seconds)) return seconds > 0 ? seconds * 1000 : undefined;
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - at);
};

const bodyText = (body: RequestInit["body"]) =>
  body === undefined || body === null
    ? ""
    : typeof body === "string"
      ? body
      : body instanceof URLSearchParams
        ? body.toString()
        : undefined;

/**
 * Use this function to build the one `fetch` that connectors call. It refuses hosts without a policy, sends the
 * user's contact details, runs requests to each host one at a time, pauses a host after HTTP 429, and stores
 * successful answers to queries the user made. Connectors hold no rate, contact or cache code.
 */
export function createGatewayFetch(options: GatewayOptions): typeof fetch {
  const policies = new Map(options.policies.map((policy) => [policy.host, policy]));
  const send = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const hosts = new Map<string, { tail: Promise<unknown>; readyAt: number }>();

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const policy = policies.get(url.host);
    if (!policy) throw new ProviderError(`Requests to ${url.host} are not allowed.`);
    const request = input instanceof Request ? input : undefined;
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const body = init?.body !== undefined ? bodyText(init.body) : request ? await request.clone().text() : "";
    const key = body === undefined ? undefined : `${method} ${url.href} ${body}`;
    const cacheable = options.cache && key !== undefined && policy.cacheTtlMs > 0;

    const stored = cacheable ? await options.cache?.get(key) : undefined;
    if (stored && now() - stored.storedAt < policy.cacheTtlMs) {
      return new Response(stored.body, {
        status: stored.status,
        ...(stored.contentType ? { headers: { "Content-Type": stored.contentType } } : {}),
      });
    }

    const state = hosts.get(url.host) ?? { tail: Promise.resolve(), readyAt: 0 };
    hosts.set(url.host, state);
    const turn = state.tail.then(async () => {
      const wait = state.readyAt - now();
      if (wait > 0) await sleep(wait);
      const headers = new Headers(init?.headers ?? request?.headers);
      if (policy.contactRequired) headers.set("User-Agent", `${options.clientName} (${await options.contact()})`);
      try {
        const response = await send(input, { ...init, headers });
        const retryAfter =
          response.status === 429 ? retryAfterMs(response.headers.get("Retry-After"), now()) : undefined;
        state.readyAt = now() + (retryAfter ?? policy.minGapMs);
        return response;
      } catch (error) {
        state.readyAt = now() + policy.minGapMs;
        throw error;
      }
    });
    state.tail = turn.catch(() => undefined);
    const response = await turn;

    if (cacheable && response.ok) {
      // A cache that cannot write must not fail an answer the host already gave.
      try {
        await options.cache?.set(key, {
          storedAt: now(),
          status: response.status,
          body: await response.clone().text(),
          ...(response.headers.get("Content-Type")
            ? { contentType: response.headers.get("Content-Type") as string }
            : {}),
        });
      } catch {}
    }
    return response;
  };
}
