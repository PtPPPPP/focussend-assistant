import type { EditorContext, EmailStyle, FocussendSelectorConfig, RichTextPayload, RichTextVerificationResult, RichTextWriteResult } from "../shared/types";
import { parseRichTextDocument } from "../shared/richText";
import { dispatchInputEvents, focusWithoutScroll, isHTMLElement, isTextInput, queryFirst, readElementText, stableSelector } from "../utils/dom";
import { normalizeText } from "../utils/text";

const FONT_SIZE_BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "li", "div"]);

export function withPersistentFontSize(payload: RichTextPayload, fontSize: string, ownerDocument: Document = document): RichTextPayload {
  const template = ownerDocument.createElement("template");
  template.innerHTML = payload.html;
  for (const element of [...template.content.querySelectorAll<HTMLElement>("*")]) {
    element.style.removeProperty("font-size");
    if (!element.getAttribute("style")?.trim()) element.removeAttribute("style");
  }
  const topLevelElements = [...template.content.children] as HTMLElement[];
  const hasBlockElement = topLevelElements.some((element) => FONT_SIZE_BLOCK_TAGS.has(element.tagName.toLowerCase()));
  if (!hasBlockElement) {
    const wrapper = ownerDocument.createElement("p");
    while (template.content.firstChild) wrapper.append(template.content.firstChild);
    wrapper.style.fontSize = fontSize;
    template.content.append(wrapper);
  } else {
    for (const element of topLevelElements) element.style.fontSize = fontSize;
  }
  const html = template.innerHTML.trim();
  return { ...payload, html, document: parseRichTextDocument(html, ownerDocument) };
}

export function detectEditorContext(element: HTMLElement): EditorContext {
  const container = element.closest(".ql-editor,.tox-edit-area,.ck-editor,.ProseMirror,[data-slate-editor],.w-e-text-container,.ueditor") ?? element;
  const signal = `${container.className} ${container.getAttribute("data-slate-editor") ?? ""}`.toLowerCase();
  const editorType: EditorContext["editorType"] = /ql-editor/.test(signal) ? "quill"
    : /tox-edit-area/.test(signal) ? "tinymce"
      : /ck-editor/.test(signal) ? "ckeditor"
        : /prosemirror/.test(signal) ? "prosemirror"
          : /data-slate-editor/.test(signal) ? "slate"
            : /w-e-text-container/.test(signal) ? "wangeditor"
              : /ueditor/.test(signal) ? "ueditor"
                : isTextInput(element) ? "textarea"
                  : element.isContentEditable || element.getAttribute("contenteditable") === "true" ? "contenteditable" : "unknown";
  return {
    element,
    editorType,
    editorKind: element.matches(".fr-element.fr-view") ? "focussend-froala" : "generic-contenteditable",
    editableSelector: stableSelector(element),
    supportsHtml: !isTextInput(element) && editorType !== "unknown",
    insideIframe: element.ownerDocument.defaultView !== window,
  };
}

function isFocussendFroalaEditable(element: HTMLElement): boolean {
  return element.matches(".fr-element.fr-view");
}

function writeInput(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const view = element.ownerDocument.defaultView;
  const prototype = element.tagName.toLowerCase() === "textarea" ? view?.HTMLTextAreaElement.prototype : view?.HTMLInputElement.prototype;
  const setter = prototype && Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) throw new Error("无法写入当前输入框。");
  focusWithoutScroll(element);
  setter.call(element, value);
  dispatchInputEvents(element);
}

function selectAll(element: HTMLElement): Range {
  const selection = element.ownerDocument.getSelection();
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

function insertHtmlWithRange(element: HTMLElement, html: string): void {
  focusWithoutScroll(element);
  const range = selectAll(element);
  range.deleteContents();
  const fragment = range.createContextualFragment(html);
  range.insertNode(fragment);
  element.ownerDocument.getSelection()?.removeAllRanges();
  dispatchInputEvents(element);
}

function insertHtmlWithCommand(element: HTMLElement, html: string): boolean {
  focusWithoutScroll(element);
  selectAll(element);
  const command = element.ownerDocument.execCommand;
  if (typeof command !== "function") return false;
  const inserted = command.call(element.ownerDocument, "insertHTML", false, html);
  if (inserted) dispatchInputEvents(element);
  return inserted;
}

function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const walker = root.ownerDocument?.createTreeWalker(root, 4);
  let current = walker?.nextNode() as Text | null;
  while (current) {
    nodes.push(current);
    current = walker?.nextNode() as Text | null;
  }
  return nodes;
}

function selectTextRange(element: HTMLElement, start: number, end: number): boolean {
  const nodes = textNodes(element);
  let offset = 0;
  let startNode: Text | null = null;
  let endNode: Text | null = null;
  let startOffset = 0;
  let endOffset = 0;
  for (const node of nodes) {
    const length = node.data.length;
    if (!startNode && start <= offset + length) { startNode = node; startOffset = start - offset; }
    if (end <= offset + length) { endNode = node; endOffset = end - offset; break; }
    offset += length;
  }
  if (!startNode || !endNode) return false;
  const range = element.ownerDocument.createRange();
  range.setStart(startNode, Math.max(0, startOffset));
  range.setEnd(endNode, Math.max(0, endOffset));
  const selection = element.ownerDocument.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return true;
}

function hasMark(element: HTMLElement, text: string, selector: string, styleMatcher?: (style: CSSStyleDeclaration) => boolean): boolean {
  return [...element.querySelectorAll<HTMLElement>(selector)].some((candidate) => normalizeText(candidate.textContent ?? "").includes(normalizeText(text)) && (!styleMatcher || styleMatcher(candidate.ownerDocument.defaultView?.getComputedStyle(candidate) as CSSStyleDeclaration)));
}

export function verifyRichText(element: HTMLElement, payload: RichTextPayload, before?: { html: string; text: string }): RichTextVerificationResult {
  const warnings: string[] = [];
  const afterHtml = element.innerHTML;
  const afterText = readElementText(element);
  const contentChanged = before ? before.html !== afterHtml || before.text !== afterText : true;
  const documentText = payload.document.spans.map((span) => span.text).join("");
  const textMatched = normalizeText(afterText).includes(normalizeText(documentText || payload.text));
  const marked = <T extends string>(type: T) => payload.document.spans.filter((span) => span.marks.some((mark) => mark.type === type));
  const boldMatched = marked("bold").every((span) => hasMark(element, span.text, "strong,b") || hasMark(element, span.text, "[style*='font-weight']", (style) => Number.parseInt(style.fontWeight, 10) >= 600 || style.fontWeight === "bold"));
  const italicMatched = marked("italic").every((span) => hasMark(element, span.text, "em,i") || hasMark(element, span.text, "[style*='font-style']", (style) => style.fontStyle === "italic"));
  const underlineMatched = marked("underline").every((span) => hasMark(element, span.text, "u") || hasMark(element, span.text, "[style*='text-decoration']", (style) => style.textDecorationLine.includes("underline") || style.textDecoration.includes("underline")));
  const colorMatched = marked("color").every((span) => {
    const color = span.marks.find((mark): mark is Extract<typeof mark, { type: "color" }> => mark.type === "color")?.value.toLowerCase();
    return Boolean(color && [...element.querySelectorAll<HTMLElement>("[style*='color']")].some((candidate) => normalizeText(candidate.textContent ?? "").includes(normalizeText(span.text)) && (candidate.getAttribute("style") ?? "").toLowerCase().includes(color)));
  });
  const linkMatched = marked("link").every((span) => {
    const link = span.marks.find((mark): mark is Extract<typeof mark, { type: "link" }> => mark.type === "link");
    return Boolean(link && [...element.querySelectorAll<HTMLAnchorElement>("a[href]")].some((anchor) => normalizeText(anchor.textContent ?? "").includes(normalizeText(span.text)) && anchor.href === new URL(link.href, element.ownerDocument.location.href).href));
  });
  if (!textMatched) warnings.push("正文文本校验失败。");
  if (!boldMatched) warnings.push("加粗格式未保留。");
  if (!colorMatched) warnings.push("颜色格式未保留。");
  if (!italicMatched) warnings.push("斜体格式未保留。");
  if (!underlineMatched) warnings.push("下划线格式未保留。");
  if (!linkMatched) warnings.push("超链接未保留。");
  if (!contentChanged) warnings.push("目标编辑器内容没有发生变化。");
  return { exactTarget: true, contentChanged, textMatched, boldMatched, colorMatched, linkMatched, italicMatched, underlineMatched, warnings };
}

function replayToolbar(element: HTMLElement, payload: RichTextPayload, config: FocussendSelectorConfig): boolean {
  let cursor = 0;
  let changed = false;
  for (const span of payload.document.spans) {
    const start = cursor;
    cursor += span.text.length;
    for (const mark of span.marks) {
      if (!selectTextRange(element, start, cursor)) continue;
      const selector = mark.type === "bold" ? config.boldButton : mark.type === "italic" ? config.italicButton : mark.type === "underline" ? config.underlineButton : mark.type === "link" ? config.linkButton : config.colorButton;
      const button = queryFirst(element.ownerDocument, selector);
      if (!isHTMLElement(button)) continue;
      button.click();
      changed = true;
      if (mark.type === "link") {
        const input = queryFirst(element.ownerDocument, config.linkUrlInput);
        if (isTextInput(input)) writeInput(input, mark.href);
        const confirm = queryFirst(element.ownerDocument, config.linkConfirmButton);
        if (isHTMLElement(confirm)) confirm.click();
      }
    }
  }
  return changed;
}

export async function writeRichTextToExactTarget(element: HTMLElement, payload: RichTextPayload, config: FocussendSelectorConfig, style?: EmailStyle): Promise<RichTextWriteResult> {
  const before = { html: element.innerHTML, text: readElementText(element) };
  const effectivePayload = style ? withPersistentFontSize(payload, style.fontSize, element.ownerDocument) : payload;
  if (style) applyStyle(element, style);
  const context = detectEditorContext(element);
  let strategy = "PlainTextFallback";
  if (context.supportsHtml) {
    try {
      insertHtmlWithRange(element, effectivePayload.html);
      strategy = isFocussendFroalaEditable(element) ? "FroalaWriteStrategy" : "RangeInsertHTML";
    } catch {
      if (insertHtmlWithCommand(element, effectivePayload.html)) strategy = "ExecCommandInsertHTML";
      else if (isTextInput(element)) writeInput(element, effectivePayload.text);
    }
  } else if (isTextInput(element)) writeInput(element, effectivePayload.text);
  else throw new Error("模块没有可识别的编辑区域。");
  let verification = verifyRichText(element, effectivePayload, before);
  if (!verification.textMatched && context.supportsHtml && insertHtmlWithCommand(element, effectivePayload.html)) {
    strategy = "ExecCommandInsertHTML";
    verification = verifyRichText(element, effectivePayload, before);
  }
  if (!verification.boldMatched || !verification.colorMatched || !verification.italicMatched || !verification.underlineMatched || !verification.linkMatched) {
    if (replayToolbar(element, effectivePayload, config)) {
      strategy = "ToolbarReplayStrategy";
      verification = verifyRichText(element, effectivePayload, before);
    }
  }
  const richTextPreserved = verification.exactTarget && verification.contentChanged && verification.textMatched && verification.boldMatched && verification.colorMatched && verification.italicMatched && verification.underlineMatched && verification.linkMatched;
  return { strategy, htmlInserted: effectivePayload.html, htmlImmediatelyAfterInput: element.innerHTML, richTextPreserved, verification };
}

export function applyStyle(element: HTMLElement, style: EmailStyle): void {
  element.style.fontSize = style.fontSize;
  element.style.fontWeight = style.fontWeight;
  element.style.color = style.color;
  element.style.lineHeight = style.lineHeight;
  element.style.textAlign = style.textAlign;
}

export function restoreHtmlWithEvents(element: HTMLElement, html: string): boolean {
  try {
    insertHtmlWithRange(element, html);
    return element.innerHTML === html;
  } catch {
    return false;
  }
}

export function writeTextAndVerify(element: HTMLElement, value: string, style?: EmailStyle): boolean {
  try {
    if (style) applyStyle(element, style);
    if (isTextInput(element)) writeInput(element, value);
    else if (element.isContentEditable || element.getAttribute("contenteditable") === "true") insertHtmlWithRange(element, value);
    else throw new Error("模块没有可识别的编辑区域。");
    return normalizeText(readElementText(element)).includes(normalizeText(value));
  } catch {
    return false;
  }
}
