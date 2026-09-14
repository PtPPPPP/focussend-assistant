/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { resolveActiveTarget, resolveExactWriteTarget } from "../src/focussend/exactWriteTarget";
import { writeRichTextToExactTarget } from "../src/focussend/moduleWriter";
import type { ExactWriteTarget, FocussendSelectorConfig, RichTextPayload } from "../src/shared/types";

const config = { moduleContainer: [".module"], editableArea: ["[contenteditable='true']"] } as FocussendSelectorConfig;

function layout(document: Document): void {
  document.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    Object.defineProperty(element, "getBoundingClientRect", { configurable: true, value: () => ({ x: index, y: index, width: 120, height: 24, top: index, left: index, right: index + 120, bottom: index + 24, toJSON: () => ({}) }) });
  });
}

function exact(document: Document, selector = "#editable"): ExactWriteTarget {
  const clicked = document.querySelector(selector);
  if (!(clicked instanceof document.defaultView!.Element)) throw new Error("target missing");
  const result = resolveExactWriteTarget(clicked, config);
  if (!result) throw new Error("target not resolved");
  return result.target;
}

describe("ExactWriteTarget", () => {
  it("keeps the selected HTMLElement local to its frame", () => {
    const dom = new JSDOM("<section class='module'><div id='editable' contenteditable='true'>A</div></section>", { url: "https://example.com/editor" });
    layout(dom.window.document);
    const target = exact(dom.window.document);
    expect(target.editable).toBe(dom.window.document.querySelector("#editable"));
    expect(target.module).toBe(dom.window.document.querySelector(".module"));
    expect(target.targetId).toBeTruthy();
  });

  it("rejects a generic DOM replacement instead of querying by selector", () => {
    const dom = new JSDOM("<section class='module'><div id='editable' contenteditable='true'>A</div></section>", { url: "https://example.com/editor" });
    layout(dom.window.document);
    const target = exact(dom.window.document);
    const replacement = target.editable.cloneNode(true);
    target.editable.replaceWith(replacement);
    layout(dom.window.document);
    const result = resolveActiveTarget(target);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TARGET_STALE");
  });

  it("does not carry routing identity in a frame-local target", () => {
    const dom = new JSDOM("<section class='module'><div id='editable' contenteditable='true'>A</div></section>", { url: "https://example.com/editor" });
    layout(dom.window.document);
    const target = exact(dom.window.document);
    expect("frameId" in target).toBe(false);
    expect("frameUrl" in target).toBe(false);
  });

  it("re-resolves a replaced Froala child only inside the selected module", () => {
    const dom = new JSDOM("<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div id='editable' class='fr-element fr-view' contenteditable='true'>A</div></div></div></td>", { url: "https://main.focussend.com/" });
    layout(dom.window.document);
    const target = exact(dom.window.document, "#editable");
    const replacement = target.editable.cloneNode(true);
    target.editable.replaceWith(replacement);
    layout(dom.window.document);
    const result = resolveActiveTarget(target);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.element).toBe(replacement);
  });

  it("writes only the selected editable and leaves its sibling unchanged", async () => {
    const dom = new JSDOM("<section class='module'><div id='first' contenteditable='true'>A</div><div id='editable' contenteditable='true'>B</div></section>", { url: "https://example.com/editor" });
    layout(dom.window.document);
    const target = exact(dom.window.document, "#editable");
    const payload: RichTextPayload = { text: "Written", html: "Written", links: [], document: { spans: [{ text: "Written", marks: [] }] } };
    await writeRichTextToExactTarget(target.editable, payload, config);
    expect(dom.window.document.querySelector("#first")?.textContent).toBe("A");
    expect(target.editable.textContent).toBe("Written");
  });
});
