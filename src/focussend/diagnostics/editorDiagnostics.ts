import type { DiagnosticElement, EditorDiagnostics, FocussendSelectorConfig, IframeDiagnostic } from "../../shared/types";
import { isVisible, readElementText, stableSelector, queryAllUnique } from "../../utils/dom";
import { detectEditorContext } from "../moduleWriter";
import { FOCUSSEND_FROALA_EDITABLE_SELECTOR } from "../adapters/focussendFroalaAdapter";

const KEYWORDS = /复制|删除|保存|文字|图片|模块|duplicate|delete|save|text|image|module/i;

function safeText(value: string, maxLength = 160): string {
  return value.replace(/\s+/g, " ").replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[邮箱已脱敏]").trim().slice(0, maxLength);
}

function attributesOf(element: Element): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of ["id", "class", "role", "aria-label", "title", "placeholder", "name", "type", "data-module", "data-module-type"]) {
    const value = element.getAttribute(name);
    if (value && !/password|token|auth|cookie|secret/i.test(name)) result[name] = safeText(value, 120);
  }
  return result;
}

function dataAttributesOf(element: Element): Record<string, string> {
  const result: Record<string, string> = {};
  for (const attribute of [...element.attributes]) {
    if (attribute.name.startsWith("data-") && !/token|auth|password|secret/i.test(attribute.name)) {
      result[attribute.name] = safeText(attribute.value, 120);
    }
  }
  return result;
}

export function describeElement(element: Element): DiagnosticElement {
  const isSensitiveInput = element.getAttribute("type")?.toLowerCase() === "password"
    || /password|token|authorization|cookie|secret/i.test(element.getAttribute("name") ?? "")
    || /password|token|authorization|cookie|secret/i.test(element.getAttribute("aria-label") ?? "");
  return {
    tagName: element.tagName.toLowerCase(),
    selector: stableSelector(element),
    text: isSensitiveInput ? "[已脱敏]" : safeText(readElementText(element)),
    attributes: attributesOf(element),
    dataAttributes: dataAttributesOf(element),
  };
}

function iframeDiagnostics(document: Document): IframeDiagnostic[] {
  return [...document.querySelectorAll<HTMLIFrameElement>("iframe")].map((iframe) => {
    const src = iframe.src || iframe.getAttribute("src") || "about:blank";
    try {
      const frameDocument = iframe.contentDocument;
      if (!frameDocument) return { src, sameOrigin: false, accessible: false, error: "浏览器未提供可访问的 iframe 文档。" };
      return { src, sameOrigin: true, accessible: true, documentUrl: frameDocument.location?.href };
    } catch {
      return { src, sameOrigin: false, accessible: false, error: "跨域 iframe，未绕过同源策略。" };
    }
  });
}

function editorDiagnostics(document: Document): EditorDiagnostics["editors"] {
  const candidates = [...document.querySelectorAll<HTMLElement>(".ql-editor,.tox-edit-area,.ck-editor .ck-content,.ProseMirror,[data-slate-editor],.w-e-text-container,.ueditor,[contenteditable='true'],textarea")];
  return [...new Set(candidates)].slice(0, 100).map((element) => {
    const context = detectEditorContext(element);
    return { editorType: context.editorType, editorKind: context.editorKind, editableSelector: context.editableSelector, supportsHtml: context.supportsHtml, insideIframe: context.insideIframe };
  });
}

export function collectDiagnostics(
  document: Document,
  config: FocussendSelectorConfig,
  lastClicked: DiagnosticElement | null = null,
): EditorDiagnostics {
  const buttons = [...document.querySelectorAll("button,[role='button'],input[type='button'],input[type='submit']")]
    .filter((element) => KEYWORDS.test(readElementText(element) || element.getAttribute("aria-label") || ""))
    .slice(0, 100)
    .map(describeElement);
  const possibleModuleContainers = queryAllUnique(document, config.moduleContainer)
    .filter(isVisible)
    .slice(0, 100)
    .map(describeElement);
  const possibleDragHandles = queryAllUnique(document, config.moduleMoveHandle)
    .filter(isVisible)
    .slice(0, 100)
    .map(describeElement);
  const possibleEditAreas = queryAllUnique(document, config.editableArea)
    .filter(isVisible)
    .slice(0, 100)
    .map(describeElement);
  const active = document.activeElement;
  return {
    url: document.location?.href ?? "",
    generatedAt: new Date().toISOString(),
    iframeCount: document.querySelectorAll("iframe").length,
    iframes: iframeDiagnostics(document),
    contenteditableCount: document.querySelectorAll("[contenteditable='true']").length,
    textareaCount: document.querySelectorAll("textarea").length,
    inputCount: document.querySelectorAll("input").length,
    fileInputCount: document.querySelectorAll("input[type='file']").length,
    keywordButtons: buttons,
    possibleModuleContainers,
    possibleDragHandles,
    possibleEditAreas,
    frameworkHints: {
      react: Boolean(document.querySelector("[data-reactroot],#__next,[data-reactid]")),
      vue: Boolean(document.querySelector("[data-v-app],#__vue,[data-vue-meta]")),
    },
    activeElement: active && active !== document.body ? describeElement(active) : null,
    lastClicked,
    editors: editorDiagnostics(document),
    focussendFroala: {
      detected: document.querySelector(FOCUSSEND_FROALA_EDITABLE_SELECTOR) !== null,
      editableCount: document.querySelectorAll(FOCUSSEND_FROALA_EDITABLE_SELECTOR).length,
      editableSelector: FOCUSSEND_FROALA_EDITABLE_SELECTOR,
    },
  };
}

export function createClickTrail(document: Document): { getLastClicked: () => DiagnosticElement | null; dispose: () => void } {
  let lastClicked: DiagnosticElement | null = null;
  const listener = (event: MouseEvent) => {
    const target = event.target;
    if (target instanceof Element) lastClicked = describeElement(target);
  };
  document.addEventListener("click", listener, true);
  return {
    getLastClicked: () => lastClicked,
    dispose: () => document.removeEventListener("click", listener, true),
  };
}
