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

await import("../../src/sync-server.ts");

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
  it("rejects a request from another web origin before running the route", async () => {
    const output = response();
    await serverState.handle(
      request("GET", "/api/status", { host: "127.0.0.1:8787", origin: "https://evil.test" }),
      output,
    );

    expect(output.result.status).toBe(403);
    expect(JSON.parse(output.result.body)).toEqual({ error: "Forbidden" });
  });

  it("rejects a DNS-rebinding request whose Host and Origin name another site", async () => {
    const output = response();
    await serverState.handle(
      request("GET", "/api/status", { host: "rebind.example:8787", origin: "http://rebind.example:8787" }),
      output,
    );

    expect(output.result.status).toBe(403);
  });

  it("logs each API request's method, path and outcome", async () => {
    const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    await serverState.handle(request("GET", "/api/status", { host: "evil.test" }), response());
    const logged = write.mock.calls.map(([line]) => String(line));
    write.mockRestore();

    expect(logged).toEqual([expect.stringMatching(/^\[info\] GET \/api\/status 403 \d+ms: Forbidden\n$/)]);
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
