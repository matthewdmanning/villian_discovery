import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createExtensionOriginGate } from "../../src/sync/extension-origin.js";

const FIRST = `chrome-extension://${"a".repeat(32)}`;
const OTHER = `chrome-extension://${"b".repeat(32)}`;
let dir: string;
let path: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "extension-origin-"));
  path = join(dir, "trusted-extension.json");
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("createExtensionOriginGate", () => {
  it("trusts the first extension and refuses another one, also after a restart", async () => {
    const gate = createExtensionOriginGate(path);

    expect(await gate.allows(FIRST)).toBe(true);
    expect(await gate.allows(OTHER)).toBe(false);
    expect(await createExtensionOriginGate(path).allows(FIRST)).toBe(true);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ origin: FIRST });
  });

  it("trusts only one of two first calls", async () => {
    const gate = createExtensionOriginGate(path);

    const results = await Promise.all([gate.allows(FIRST), gate.allows(OTHER)]);

    expect(results).toEqual([true, false]);
  });

  it("refuses website origins without trusting them", async () => {
    const gate = createExtensionOriginGate(path);

    expect(await gate.allows("https://example.com")).toBe(false);
    expect(await gate.allows("chrome-extension://not-an-id")).toBe(false);
    expect(await gate.allows(FIRST)).toBe(true);
  });

  it("refuses every extension when the saved file is damaged", async () => {
    await writeFile(path, "not json");

    expect(await createExtensionOriginGate(path).allows(FIRST)).toBe(false);
  });
});
