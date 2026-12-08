import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const shim = (name: string) => fileURLToPath(new URL(`./src/shims/${name}.ts`, import.meta.url));

// The UI reuses the library's parsing and ConfigSchema. Node built-ins they import are shimmed.
export default defineConfig(({ command, mode, isPreview }) => {
  if (!["development", "production", "live", "demo"].includes(mode)) throw new Error(`Unknown UI mode: ${mode}`);
  // The dev server never picks a data source by default.
  if (command === "serve" && !isPreview && mode !== "demo" && mode !== "live")
    throw new Error("Choose a data source: npm run dev -- --mode demo (or --mode live)");
  const apiPath = mode === "demo" ? "./src/demo/demo-api.ts" : "./src/app/live-api.ts";
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "virtual:library-api": fileURLToPath(new URL(apiPath, import.meta.url)),
        "node:fs/promises": shim("fs"),
        "node:path": shim("path"),
        "node:os": shim("os"),
        "csv-parse/sync": "csv-parse/browser/esm/sync",
      },
    },
    define: { "process.env": "{}" },
    server: { fs: { allow: [".."] } },
  };
});
