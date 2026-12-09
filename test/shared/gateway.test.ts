import { describe, expect, it, vi } from "vitest";
import { createContactSource } from "../../src/shared/gateway/contact.js";
import { createGatewayFetch, type ResponseCache, type StoredResponse } from "../../src/shared/gateway/gateway.js";

const policy = { host: "query.wikidata.org", minGapMs: 1000, cacheTtlMs: 1000, contactRequired: true };
const memoryCache = (): ResponseCache => {
  const map = new Map<string, StoredResponse>();
  return { get: async (key) => map.get(key), set: async (key, value) => void map.set(key, value) };
};
const post = (query: string) => ({ method: "POST", body: new URLSearchParams({ query }) });

function setup(responses: Response[] = []) {
  let clock = 0;
  const sleeps: number[] = [];
  const send = vi.fn(async () => responses.shift() ?? new Response("{}"));
  const fetch = createGatewayFetch({
    policies: [policy],
    clientName: "test/1",
    contact: async () => "me@example.org",
    cache: memoryCache(),
    fetch: send as unknown as typeof globalThis.fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  return { fetch, send, sleeps, advance: (ms: number) => (clock += ms) };
}

describe("gateway fetch", () => {
  it("refuses a host with no policy", async () => {
    await expect(setup().fetch("https://example.org/")).rejects.toThrow("not allowed");
  });

  it("sends the contact details in the User-Agent", async () => {
    const { fetch, send } = setup();
    await fetch("https://query.wikidata.org/sparql", post("a"));
    const headers = (send.mock.calls[0] as unknown as [unknown, RequestInit])[1].headers as Headers;
    expect(headers.get("User-Agent")).toBe("test/1 (me@example.org)");
  });

  it("serves a repeat query from the cache until it expires", async () => {
    const { fetch, send, advance } = setup([new Response('{"a":1}'), new Response('{"a":2}')]);
    const url = "https://query.wikidata.org/sparql";
    expect(await (await fetch(url, post("a"))).text()).toBe('{"a":1}');
    expect(await (await fetch(url, post("a"))).text()).toBe('{"a":1}');
    expect(send).toHaveBeenCalledTimes(1);
    advance(2000);
    expect(await (await fetch(url, post("a"))).text()).toBe('{"a":2}');
  });

  it("does not store failed answers", async () => {
    const { fetch, send } = setup([new Response("no", { status: 500 }), new Response("{}")]);
    await fetch("https://query.wikidata.org/sparql", post("a"));
    await fetch("https://query.wikidata.org/sparql", post("a"));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("runs requests one at a time with a gap, and waits out Retry-After", async () => {
    const { fetch, sleeps } = setup([new Response("x", { status: 429, headers: { "Retry-After": "30" } })]);
    const url = "https://query.wikidata.org/sparql";
    await Promise.all([fetch(url, post("a")), fetch(url, post("b"))]);
    expect(sleeps).toEqual([30_000]);
  });

  it("waits until the date in an HTTP-date Retry-After", async () => {
    const date = new Date(45_000).toUTCString();
    const { fetch, sleeps } = setup([new Response("x", { status: 429, headers: { "Retry-After": date } })]);
    const url = "https://query.wikidata.org/sparql";
    await Promise.all([fetch(url, post("a")), fetch(url, post("b"))]);
    expect(sleeps).toEqual([45_000]);
  });

  it("returns the answer when the cache cannot write", async () => {
    const send = vi.fn(async () => new Response("ok"));
    const fetch = createGatewayFetch({
      policies: [policy],
      clientName: "test/1",
      contact: async () => "me@example.org",
      cache: {
        get: async () => undefined,
        set: async () => {
          throw new Error("disk full");
        },
      },
      fetch: send as unknown as typeof globalThis.fetch,
    });
    expect(await (await fetch("https://query.wikidata.org/sparql", post("a"))).text()).toBe("ok");
  });

  it("keys the cache on a Request's own method and body", async () => {
    const { fetch, send } = setup([new Response("1"), new Response("2")]);
    const url = "https://query.wikidata.org/sparql";
    const make = (query: string) => new Request(url, { method: "POST", body: new URLSearchParams({ query }) });
    expect(await (await fetch(make("a"))).text()).toBe("1");
    expect(await (await fetch(make("b"))).text()).toBe("2");
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("contact source", () => {
  const store = (text?: string) => {
    let saved = text;
    return {
      location: "contact.json",
      read: async () => saved,
      write: async (value: string) => {
        saved = value;
      },
    };
  };

  it("asks once, saves the answer, and does not ask again", async () => {
    const files = store();
    const ask = vi.fn(async () => " me@example.org ");
    const contact = createContactSource(files, ask);
    expect(await contact()).toBe("me@example.org");
    expect(await createContactSource(files, ask)()).toBe("me@example.org");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("names the file when the user gives no answer", async () => {
    await expect(createContactSource(store(), async () => undefined)()).rejects.toThrow("contact.json");
  });

  it("rejects a malformed file without asking", async () => {
    const ask = vi.fn(async () => "x@y.org");
    await expect(createContactSource(store("{}"), ask)()).rejects.toThrow("must be");
    expect(ask).not.toHaveBeenCalled();
  });

  it("names the file when the answer is not a usable contact", async () => {
    await expect(createContactSource(store(), async () => "a")()).rejects.toThrow("must be");
  });
});
