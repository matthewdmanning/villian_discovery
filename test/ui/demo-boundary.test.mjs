import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { expect, it } from "vitest";

it("keeps demo library imports inside the demo directory", () => {
  const demoDir = resolve("ui/src/demo");
  const selectors = [];
  for (const root of ["ui/src", "extension/src"]) {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      const path = resolve(entry.parentPath, entry.name);
      if (!relative(demoDir, path).startsWith("..")) continue;
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'`]([^"'`]+)["'`]/g)) {
        // The build points this alias at one implementation; only the web entry may take it.
        if (match[1] === "virtual:library-api") selectors.push(relative(process.cwd(), path).replaceAll("\\", "/"));
        const target = resolve(dirname(path), match[1]);
        if (!relative(demoDir, target).startsWith("..")) {
          // The player has no real audio source yet, as specified in issue #81.
          expect([
            relative(process.cwd(), path).replaceAll("\\", "/"),
            relative(demoDir, target).replaceAll("\\", "/"),
          ]).toEqual(["ui/src/features/player/Player.tsx", "demo-audiobook.ts"]);
        }
      }
    }
  }
  expect(selectors).toEqual(["ui/src/app/main.tsx"]);
});
