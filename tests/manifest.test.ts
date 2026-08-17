import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("extension manifest", () => {
  it("covers QD China and every HTTPS Focussend subdomain", () => {
    const manifest = JSON.parse(readFileSync(resolve(__dirname, "..", "public", "manifest.json"), "utf8")) as {
      host_permissions: string[];
      content_scripts: Array<{ matches: string[]; js: string[]; all_frames?: boolean; match_about_blank?: boolean; match_origin_as_fallback?: boolean }>;
      side_panel: { default_path: string };
    };
    expect(manifest.host_permissions).toEqual(expect.arrayContaining([
      "https://www.qd-china.com/*",
      "https://qd-china.com/*",
      "https://main.focussend.com/*",
      "https://*.focussend.com/*",
    ]));
    const focussend = manifest.content_scripts.find((entry) => entry.js.includes("focussendContent.js"));
    expect(focussend?.matches).toEqual(expect.arrayContaining(["https://main.focussend.com/*", "https://*.focussend.com/*"]));
    expect(focussend?.all_frames).toBe(true);
    expect(focussend?.match_about_blank).toBe(true);
    expect(focussend?.match_origin_as_fallback).toBe(true);
    expect(manifest.side_panel.default_path).toBe("index.html");
  });
});
