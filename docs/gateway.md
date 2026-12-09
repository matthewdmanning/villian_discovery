# Request gateway

The request gateway is the one `fetch` that connectors use to call hosts with usage rules. It is for developers who add or change a connector. It lives in `src/shared/gateway/`.

This page does not cover connectors that call their own hosts. Today the Wikidata award lookup is the only connector that uses the gateway.

## What the gateway does

For every request, the gateway does the following:

- Refuses a host that has no policy, and throws a `ProviderError`.
- Runs requests to one host one at a time, with a minimum gap between them.
- Sends your contact details in the `User-Agent` header, for hosts that ask for them.
- Starts the request timeout after the request leaves the queue, so waiting never cancels a request.
- Stores successful answers to repeat queries, and serves them until they expire.
- Pauses the host after HTTP 429, and waits out `Retry-After`.

Connectors hold no rate, contact, or cache code.

## Host policies

Each allowed host has one policy in `src/shared/gateway/policies.ts`. A policy has these fields:

| Field             | Meaning                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| `host`            | The host name, for example `query.wikidata.org`.                         |
| `minGapMs`        | The least time between the end of one request and the start of the next. |
| `cacheTtlMs`      | How long a stored answer stays fresh. `0` stores nothing.                |
| `contactRequired` | The host asks clients to give contact details.                           |
| `timeoutMs`       | How long one request may take after it leaves the queue.                 |

Current policies:

| Host                 | Gap      | Cache  | Contact  | Timeout    |
| -------------------- | -------- | ------ | -------- | ---------- |
| `query.wikidata.org` | 1 second | 7 days | Required | 65 seconds |

To allow a new host, add a policy and check the host's own usage rules first.

## Use the gateway in a connector

1. Accept a `fetch` option of type `GatewayFetch` in the connector.
2. Call it as you would call `fetch`. Do not set a `User-Agent` or a timeout; the gateway sets both.
3. In the CLI or the local server, pass `createNodeGatewayFetch()` from `src/shared/gateway/node-gateway.ts`:

```ts
import { createNodeGatewayFetch } from "./shared/gateway/node-gateway.js";

const lookup = createWikidataAwardLookup({ fetch: createNodeGatewayFetch() });
```

The gateway keeps queue state in memory. Create one gateway for each process and share it.

## Retry after HTTP 429

By default, the gateway returns a 429 response to the caller. To send the request once more, pass `retryOnRateLimit: true`:

```ts
await fetch(url, { method: "POST", body, retryOnRateLimit: true });
```

Pass it only for requests that are safe to repeat, such as read-only queries. The gateway waits for the `Retry-After` time, which can be a number of seconds or an HTTP date. If the wait is longer than 60 seconds, it does not retry and returns the 429.

## What the gateway stores

The Node gateway keeps two things on the user's machine. Set `XDG_CONFIG_HOME` or `XDG_CACHE_HOME` to move them.

| What            | Default path                         | Contents                                                       |
| --------------- | ------------------------------------ | -------------------------------------------------------------- |
| Contact details | `~/.config/libby-shelf/contact.json` | `{"contact": "you@example.org"}`                               |
| Cached answers  | `~/.cache/libby-shelf/http/`         | One JSON file for each request, named by a hash of the request |

The gateway caches only successful answers to requests with no body, a text body, or a `URLSearchParams` body. The cache key is the method, the URL, and the body. A stale file is deleted when the gateway reads it. If the cache cannot write, the request still succeeds.

### Contact details

Hosts such as Wikimedia ask clients to say who they are. On the first request to such a host, the gateway asks for an email address or website in the terminal, and saves it to `contact.json`. It sends the `User-Agent` `libby-shelf/0.1 (CONTACT)`. Nothing leaves the machine until you answer.

If there is no terminal, such as when the local server runs in the background, the request fails with a `ConfigError` that names the file. Create the file with the format above, and run the request again.

## Test a connector that uses the gateway

Pass a fake `fetch` to the connector. Do not call a live host. To test the gateway itself, call `createGatewayFetch` with fake `fetch`, `now`, `sleep`, and `cache` options. See `test/shared/gateway.test.ts`.
