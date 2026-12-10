import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { build, resolveConfig } from "../../ui/node_modules/vite/dist/node/index.js";

const options = (app, mode) => ({
  root: resolve(app),
  configFile: resolve(app, "vite.config.ts"),
  logLevel: "silent",
  ...(mode ? { mode } : {}),
});

/** Use this function to list the source modules that a build puts in its output, without writing files. */
async function bundledModules(app, mode) {
  const result = await build({ ...options(app, mode), build: { write: false } });
  return [result]
    .flat()
    .flatMap(({ output }) => output.flatMap((file) => file.moduleIds ?? []))
    .map((id) => id.replaceAll("\\", "/"));
}

const demoModules = (ids) => ids.filter((id) => id.includes("/ui/src/demo/")).map((id) => id.split("/").at(-1));

describe("demo code in builds", () => {
  // The player has no real audio source yet, so issue #81 allows its fixture in the UI builds.
  it.each([
    ["ui", "production"],
    ["ui", "live"],
  ])(
    "keeps demo data out of the %s %s build",
    async (app, mode) => {
      expect([...new Set(demoModules(await bundledModules(app, mode)))]).toEqual(["demo-audiobook.ts"]);
    },
    60_000,
  );

  it("keeps demo modules out of the extension build", async () => {
    expect(demoModules(await bundledModules("extension"))).toEqual([]);
  }, 60_000);

  it("puts the demo data source in the demo build", async () => {
    expect(demoModules(await bundledModules("ui", "demo"))).toContain("demo-api.ts");
  }, 60_000);

  it("starts the dev server only with an explicit data source", async () => {
    await expect(resolveConfig(options("ui"), "serve")).rejects.toThrow("Choose a data source");
    for (const mode of ["demo", "live"])
      await expect(resolveConfig(options("ui", mode), "serve")).resolves.toBeTruthy();
  });
});
