import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import type { ContactStore } from "./contact.js";
import type { ResponseCache, StoredResponse } from "./gateway.js";

const APP = "libby-shelf";
const configDir = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), APP);
const cacheDir = () => join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), APP);

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeAtomic(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
}

export function createContactFile(path = join(configDir(), "contact.json")): ContactStore {
  return { location: path, read: () => readIfPresent(path), write: (text) => writeAtomic(path, text) };
}

/** Answers kept as one file per request, named by a hash of the request, under the user's cache folder. */
export function createResponseCacheDirectory(directory = join(cacheDir(), "http")): ResponseCache {
  const fileFor = (key: string) => join(directory, `${createHash("sha256").update(key).digest("hex")}.json`);
  return {
    async get(key) {
      try {
        const text = await readIfPresent(fileFor(key));
        return text === undefined ? undefined : (JSON.parse(text) as StoredResponse);
      } catch {
        return undefined;
      }
    },
    set: (key, value) => writeAtomic(fileFor(key), JSON.stringify(value)),
    delete: (key) => rm(fileFor(key), { force: true }),
  };
}

/** Ask on the terminal. Returns undefined when there is no terminal to ask on. */
export async function askOnTerminal(question: string): Promise<string | undefined> {
  if (!process.stdin.isTTY) return undefined;
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}
