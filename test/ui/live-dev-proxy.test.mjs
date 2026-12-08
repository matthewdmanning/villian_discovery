import { createServer } from "node:http";
import { resolve } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createServer as createViteServer } from "../../ui/node_modules/vite/dist/node/index.js";

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const local = createServer((request, response) => {
  const { origin, host } = request.headers;
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ url: request.url, sameOrigin: origin === `http://${host}` }));
});
let vite;

afterAll(async () => {
  await vite?.close();
  local.close();
  vi.unstubAllEnvs();
});

describe("live dev server", () => {
  it("sends /api to the local server and keeps the origin that the server checks", async () => {
    vi.stubEnv("LIBBY_SHELF_PORT", String(await listen(local)));
    vite = await createViteServer({
      root: resolve("ui"),
      configFile: resolve("ui/vite.config.ts"),
      mode: "live",
      logLevel: "silent",
      server: { host: "127.0.0.1", port: 0 },
    });
    await vite.listen();
    const page = `http://127.0.0.1:${vite.httpServer.address().port}`;

    // A browser sends Origin with every write; `src/sync-server.ts` refuses one that does not match Host.
    const response = await fetch(`${page}/api/run`, { method: "POST", headers: { origin: page } });

    expect(await response.json()).toEqual({ url: "/api/run", sameOrigin: true });
  }, 60_000);
});
