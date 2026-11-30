import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const git = (args, options = {}) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options });
const biome = fileURLToPath(new URL("../node_modules/@biomejs/biome/bin/biome", import.meta.url));
const staged = git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"])
  .split("\0")
  .filter((file) => file && existsSync(file));

if (staged.length === 0) process.exit(0);

const unstaged = new Set(git(["diff", "--name-only", "-z"]).split("\0").filter(Boolean));
const partial = staged.filter((file) => unstaged.has(file));
if (partial.length > 0) {
  console.error("Cannot format partially staged files; stage or unstage these files first:");
  for (const file of partial) console.error(`  ${file}`);
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [biome, "check", "--write", "--no-errors-on-unmatched", "--files-ignore-unknown=true", "--", ...staged],
  {
    stdio: "inherit",
  },
);
if (result.status !== 0) process.exit(result.status ?? 1);
if (spawnSync("git", ["add", "--", ...staged], { stdio: "inherit" }).status !== 0) process.exit(1);
