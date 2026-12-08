import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { expect, it } from "vitest";

it("keeps demo library imports inside the demo directory", () => {
  const demoDir = resolve("ui/src/demo");
  for (const root of ["ui/src", "extension/src"]) {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      const path = resolve(entry.parentPath, entry.name);
      if (!relative(demoDir, path).startsWith("..")) continue;
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'`]([^"'`]+)["'`]/g)) {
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
});
