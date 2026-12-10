import { defineManifest } from "@crxjs/vite-plugin";
import pkg from "./package.json" with { type: "json" };

export default defineManifest({
  manifest_version: 3,
  name: "Libby Shelf",
  version: pkg.version,
  action: { default_title: "Send Libby timeline to local server" },
  background: { service_worker: "src/background.ts", type: "module" },
  content_scripts: [
    {
      matches: ["http://127.0.0.1:8787/*"],
      js: ["src/local-ui-bridge.iife.ts"],
      run_at: "document_start",
    },
  ],
  permissions: ["scripting", "storage", "tabs", "declarativeNetRequest", "webRequest"],
  declarative_net_request: { rule_resources: [{ id: "libby-origin", enabled: true, path: "libby-origin-rules.json" }] },
  host_permissions: [
    "https://libbyapp.com/*",
    "https://share.libbyapp.com/*",
    "http://127.0.0.1:8787/*",
    "https://sentry.libbyapp.com/*",
    "https://vandal.libbyapp.com/*",
    "https://fable.co/*",
  ],
});
