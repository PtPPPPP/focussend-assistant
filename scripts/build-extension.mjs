import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

const entries = [
  ["src/background/serviceWorker.ts", "dist/background.js"],
  ["src/content/qdChinaContentScript.ts", "dist/qdChinaContent.js"],
  ["src/content/focussendContentScript.ts", "dist/focussendContent.js"],
];

await mkdir("dist", { recursive: true });

for (const [entry, outfile] of entries) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome116"],
    sourcemap: false,
    logLevel: "info",
  });
}
