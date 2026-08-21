/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { collectDiagnostics } from "../src/focussend/diagnostics/editorDiagnostics";
import { detectModules } from "../src/focussend/diagnostics/moduleDetector";
import { writeTextAndVerify } from "../src/focussend/moduleWriter";
import { waitFor, waitForMutation } from "../src/utils/dom";

function fixture(name: string): string {
  return readFileSync(resolve(__dirname, "fixtures", name), "utf8");
}

describe("Focussend DOM tools", () => {
  it("diagnoses safe DOM facts without reading sensitive storage", () => {
    const dom = new JSDOM(fixture("focussend-editor.html"), { url: "https://main.focussend.com/editor" });
    const diagnostics = collectDiagnostics(dom.window.document, DEFAULT_FOCUSSEND_SELECTORS);
    expect(diagnostics.url).toContain("main.focussend.com");
    expect(diagnostics.contenteditableCount).toBe(2);
    expect(diagnostics.keywordButtons.map((item) => item.text)).toContain("复制");
    expect(JSON.stringify(diagnostics)).not.toMatch(/cookie|authorization|token|password/i);
  });

  it("detects modules and writes through input events", () => {
    const dom = new JSDOM(fixture("focussend-editor.html"), { url: "https://main.focussend.com/editor" });
    const modules = detectModules(dom.window.document, { ...DEFAULT_FOCUSSEND_SELECTORS, moduleContainer: ["[data-module]"] });
    expect(modules).toHaveLength(2);
    expect(modules[0]?.type).toBe("title");
    const editable = dom.window.document.querySelector<HTMLElement>("[data-module='title'] [contenteditable]");
    expect(editable).not.toBeNull();
    const events: string[] = [];
    editable?.addEventListener("input", () => events.push("input"));
    expect(writeTextAndVerify(editable as HTMLElement, "新标题")).toBe(true);
    expect(editable?.textContent).toBe("新标题");
    expect(events).toEqual(["input"]);
  });

  it("waits for module changes with MutationObserver", async () => {
    const dom = new JSDOM("<main><section class='module'></section></main>", { url: "https://main.focussend.com/editor" });
    const root = dom.window.document.querySelector("main") as HTMLElement;
    const promise = waitForMutation(root, () => root.querySelectorAll(".module").length === 2, 1000);
    window.setTimeout(() => root.insertAdjacentHTML("beforeend", "<section class='module'></section>"), 10);
    expect(await promise).toBe(true);
  });

  it("polls for a slow DOM update until the timeout", async () => {
    let ready = false;
    globalThis.setTimeout(() => { ready = true; }, 120);
    expect(await waitFor(() => ready, 500, 25)).toBe(true);
  });
});
