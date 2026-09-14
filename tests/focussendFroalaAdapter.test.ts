/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { resolveExactWriteTarget } from "../src/focussend/exactWriteTarget";
import { FocussendFroalaAdapter } from "../src/focussend/adapters/focussendFroalaAdapter";
import { JSDOM } from "jsdom";

function layout(document: Document): void {
  document.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    Object.defineProperty(element, "getBoundingClientRect", { configurable: true, value: () => ({ x: index, y: index, width: 120, height: 24, top: index, left: index, right: index + 120, bottom: index + 24, toJSON: () => ({}) }) });
  });
}

function editorDocument(html: string): Document {
  const dom = new JSDOM(html, { url: "https://main.focussend.com/editor" });
  layout(dom.window.document);
  return dom.window.document;
}

describe("FocussendFroalaAdapter", () => {
  it("returns the editable when the editable itself is clicked", () => {
    const document = editorDocument("<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div class='fr-element fr-view' contenteditable='true'>A</div></div></div></td>");
    const editable = document.querySelector(".fr-element.fr-view")!;
    expect(new FocussendFroalaAdapter().resolveEditableFromClick(editable)).toBe(editable);
  });

  it("resolves a nested span to the nearest Froala editable", () => {
    const document = editorDocument("<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div class='fr-element fr-view'><p><strong><span>A</span></strong></p></div></div></div></td>");
    const editable = document.querySelector(".fr-element.fr-view");
    expect(new FocussendFroalaAdapter().resolveEditableFromClick(document.querySelector("span")!)).toBe(editable);
  });

  it("resolves a Froala shell only when its local scope has one editable", () => {
    const document = editorDocument("<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div class='fr-element fr-view'>A</div></div></div></td>");
    expect(new FocussendFroalaAdapter().resolveEditableFromClick(document.querySelector(".fr-box")!)).toBe(document.querySelector(".fr-element.fr-view"));
  });

  it("rejects a shell with two local Froala editables", () => {
    const document = editorDocument("<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div class='fr-element fr-view'>A</div><div class='fr-element fr-view'>B</div></div></div></td>");
    expect(new FocussendFroalaAdapter().resolveEditableFromClick(document.querySelector(".fr-box")!)).toBeNull();
  });

  it("selects the seventh editor from its own clicked content", () => {
    const cells = Array.from({ length: 10 }, (_, index) => `<td class='Tem_TextContent'><div class='edit fr-box'><div class='fr-wrapper'><div class='fr-element fr-view'><p><span>${index + 1}</span></p></div></div></div></td>`).join("");
    const document = editorDocument(`<table><tbody><tr>${cells}</tr></tbody></table>`);
    const span = document.querySelectorAll("span")[6]!;
    const target = new FocussendFroalaAdapter().resolveEditableFromClick(span);
    expect(target?.textContent).toBe("7");
  });

  it("never falls back to another module when the clicked module has no Froala editable", () => {
    const document = editorDocument("<table><tbody><tr><td class='Tem_TextContent'><div>not editable</div></td><td class='Tem_TextContent'><div class='fr-box'><div class='fr-element fr-view'>other</div></div></td></tr></tbody></table>");
    const target = resolveExactWriteTarget(document.querySelector("td")!, DEFAULT_FOCUSSEND_SELECTORS);
    expect(target).toBeNull();
  });
});
