// Live check of the extension in the user's own Chrome, with no clicks: restarts the local server from dist/,
// opens the app, and passes when the running extension build reports that it sent the Libby timeline.
// Chrome is required: only a signed-in Chrome session reliably holds the Libby token.
import { spawn } from "node:child_process";
import { existsSync, fstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const APP_URL = "http://127.0.0.1:8787/";
const root = fileURLToPath(new URL("..", import.meta.url));
const userData =
  process.platform === "win32"
    ? join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/User Data")
    : join(process.env.HOME ?? "", "Library/Application Support/Google/Chrome");
const chrome =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? join(process.env.PROGRAMFILES ?? "", "Google/Chrome/Application/chrome.exe")
    : "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

/** Use this function to find the Chrome profile that loads this checkout's extension. */
function extensionProfile() {
  const dist = resolve(root, "extension/dist").toLowerCase();
  return readdirSync(userData).find((profile) => {
    const file = join(userData, profile, "Secure Preferences");
    if (!existsSync(file)) return false;
    const settings = JSON.parse(readFileSync(file, "utf8")).extensions?.settings ?? {};
    return Object.values(settings).some((entry) => resolve(root, String(entry.path ?? "")).toLowerCase() === dist);
  });
}

/** Use this function to replace any running server with this build, and return a reader of its log. */
async function restartServer() {
  const status = await fetch(`${APP_URL}api/status`)
    .then((response) => response.json())
    .catch(() => undefined);
  if (status?.app === "libby-shelf") {
    process.kill(status.pid);
    await sleep(1_000);
  }
  // A new private folder, so no other user can plant or swap the log file.
  const log = join(mkdtempSync(join(tmpdir(), "libby-shelf-live-check-")), "server.log");
  // One handle for the server's writes and this script's reads, so the path is never opened twice.
  const out = openSync(log, "a+");
  const readLog = () => {
    const text = Buffer.alloc(fstatSync(out).size);
    readSync(out, text, 0, text.length, 0);
    return text.toString("utf8");
  };
  const server = spawn(process.execPath, [join(root, "dist/sync-server.js")], {
    cwd: root,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, LIBBY_SHELF_RESTART: "1" },
  });
  server.unref();
  // Chrome only talks to port 8787, so the new server must be the one answering there.
  for (const deadline = Date.now() + 15_000; Date.now() < deadline; await sleep(500)) {
    const running = await fetch(`${APP_URL}api/status`)
      .then((response) => response.json())
      .catch(() => undefined);
    if (running?.pid === server.pid) return readLog;
  }
  server.kill();
  throw new Error(`The new server did not take port 8787:\n${readLog()}`);
}

const profile = process.env.CHROME_PROFILE ?? extensionProfile();
if (!profile) throw new Error("No Chrome profile loads extension/dist. Load it once from chrome://extensions.");
const bundle = readFileSync(join(root, "extension/dist/service-worker-loader.js"), "utf8").match(
  /background[^'"/]*\.js/,
)?.[0];
if (!bundle) throw new Error("Build the extension first.");

const readLog = await restartServer();
const open = (url) =>
  spawn(chrome, [`--profile-directory=${profile}`, url], { detached: true, stdio: "ignore" }).unref();

/** Use this function to wait for the new build's success line in the server log, or else its last failure. */
async function outcome(ms) {
  let failure;
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(2_000)) {
    const lines = readLog()
      .split("\n")
      .filter((text) => text.includes(`[${bundle}]`));
    const sent = lines.find((text) => /sent \d+ timeline entries/.test(text));
    if (sent) return sent;
    failure = lines.findLast((text) => text.includes("failed:"));
  }
  return failure;
}

open(APP_URL);
let result = await outcome(60_000);
if (!result?.includes(" sent ")) {
  // No report: usually no signed-in Libby tab. Open one, then load the app again.
  open("https://libbyapp.com/shelf");
  await sleep(15_000);
  open(APP_URL);
  result = await outcome(90_000);
}
console.log(readLog());
const passed = /sent \d+ timeline entries\s*$/.test(result ?? "");
console.log(
  passed ? "PASS: the extension sent the Libby timeline." : `FAIL: ${result ?? "no report. Sign in to Libby."}`,
);
process.exitCode = passed ? 0 : 1;
