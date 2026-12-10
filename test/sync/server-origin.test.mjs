import { describe, expect, it, vi } from "vitest";

const serverState = vi.hoisted(() => ({ handle: undefined }));

vi.mock("node:http", async () => {
  const actual = await vi.importActual("node:http");
  return {
    ...actual,
    createServer: vi.fn((handle) => {
      serverState.handle = handle;
      return {
        address: () => ({ port: 8787 }),
        listen: () => undefined,
        on: () => undefined,
      };
    }),
  };
});

const { apiRoutes } = await import("../../src/sync-server.ts");

function request(method, url, headers = {}) {
  return {
    method,
    url,
    headers,
    async *[Symbol.asyncIterator]() {},
  };
}

function response() {
  const result = { status: undefined, headers: undefined, body: undefined };
  return {
    result,
    writeHead(status, headers) {
      result.status = status;
      result.headers = headers;
      return this;
    },
    end(body) {
      result.body = body;
      return this;
    },
  };
}

describe("sync server origin gate", () => {
  it("registers a route for every active LibraryApi operation", () => {
    expect(Object.keys(apiRoutes)).toEqual(
      expect.arrayContaining([
        "GET /api/status",
        "GET /api/reviews",
        "PUT /api/reviews",
        "GET /api/cards",
        "GET /api/shelf",
        "GET /api/shelf/checkedOut",
        "GET /api/shelf/holds",
        "GET /api/shelf/returned",
        "GET /api/tags",
        "GET /api/lists",
        "GET /api/past-checkouts",
        "POST /api/lists/availability",
        "POST /api/isbn",
        "POST /api/isbn/resolve",
        "POST /api/search",
        "POST /api/awards/search",
        "POST /api/ratings",
        "POST /api/recommendations",
        "POST /api/run",
        "POST /api/sync/preview",
        "POST /api/sync/apply",
        "GET /api/sync/settings",
        "PUT /api/sync/settings",
      ]),
    );
  });

  it("rejects a request from another web origin before running the route", async () => {
    const output = response();
    await serverState.handle(
      request("GET", "/api/status", { host: "127.0.0.1:8787", origin: "https://evil.test" }),
      output,
    );

    expect(output.result.status).toBe(403);
    expect(JSON.parse(output.result.body)).toEqual({ error: "Forbidden" });
  });

  it("serves the status route to its own origin", async () => {
    const output = response();
    await serverState.handle(
      request("GET", "/api/status", { host: "127.0.0.1:8787", origin: "http://127.0.0.1:8787" }),
      output,
    );

    expect(output.result.status).toBe(200);
    expect(JSON.parse(output.result.body)).toEqual(
      expect.objectContaining({
        app: "libby-shelf",
        connected: expect.any(Boolean),
        build: expect.any(String),
        pid: expect.any(Number),
      }),
    );
  });
});
