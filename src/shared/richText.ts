import type { ArticleBlock, FormatPipelineDiagnostics, RichTextDocument, RichTextMark, RichTextPayload, RichTextSpan } from "./types";
import { normalizeText } from "../utils/text";

const ALLOWED_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "li", "strong", "b", "em", "i", "u", "s", "a", "br", "span", "sup", "sub"]);
const ALLOWED_STYLES = new Set(["color", "font-weight", "font-style", "text-decoration", "font-size", "line-height", "text-align", "text-indent", "margin-left", "padding-left", "margin-top", "margin-bottom"]);

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] ?? character);
}

function normalizeStyle(style: string): string {
  return style.split(";").map((rule) => rule.trim()).filter(Boolean).map((rule) => {
    const [property, ...value] = rule.split(":");
    const name = property?.trim().toLowerCase() ?? "";
    return ALLOWED_STYLES.has(name) && value.length ? `${name}:${value.join(":").trim()}` : "";
  }).filter(Boolean).join(";");
}

function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  element.remove();
}

export function sanitizeRichTextHtml(source: string, ownerDocument: Document = document): string {
  const template = ownerDocument.createElement("template");
  template.innerHTML = source;
  for (const element of [...template.content.querySelectorAll("script,style,iframe,object,embed,svg")]) element.remove();
  for (const element of [...template.content.querySelectorAll<HTMLElement>("*")]) {
    const tag = element.tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      unwrap(element);
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name === "style") {
        const style = normalizeStyle(attribute.value);
        if (style) element.setAttribute("style", style);
        else element.removeAttribute("style");
      } else if (name === "href") {
        if (!/^(https?:|mailto:|#)/i.test(attribute.value)) element.removeAttribute(attribute.name);
      } else if (!((name === "title" || name === "target") || (tag === "a" && name === "href"))) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  return template.innerHTML.trim();
}

function marksForElement(element: Element, inherited: RichTextMark[]): RichTextMark[] {
  const marks = [...inherited];
  const tag = element.tagName.toLowerCase();
  if (tag === "strong" || tag === "b") marks.push({ type: "bold" });
  if (tag === "em" || tag === "i") marks.push({ type: "italic" });
  if (tag === "u") marks.push({ type: "underline" });
  if (tag === "a" && element.getAttribute("href")) marks.push({ type: "link", href: element.getAttribute("href") as string });
  const style = element.getAttribute("style") ?? "";
  const color = style.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1]?.trim();
  if (color) marks.push({ type: "color", value: color });
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) marks.push({ type: "bold" });
  if (/font-style\s*:\s*italic/i.test(style)) marks.push({ type: "italic" });
  if (/text-decoration\s*:\s*[^;]*underline/i.test(style)) marks.push({ type: "underline" });
  return marks;
}

function appendSpan(spans: RichTextSpan[], text: string, marks: RichTextMark[]): void {
  if (!text) return;
  const previous = spans.at(-1);
  if (previous && JSON.stringify(previous.marks) === JSON.stringify(marks)) previous.text += text;
  else spans.push({ text, marks });
}

function walk(node: Node, marks: RichTextMark[], spans: RichTextSpan[]): void {
  if (node.nodeType === 3) {
    appendSpan(spans, node.textContent ?? "", marks);
    return;
  }
  if (node.nodeType !== 1) return;
  const element = node as Element;
  const nextMarks = marksForElement(element, marks);
  if (element.tagName.toLowerCase() === "br") appendSpan(spans, "\n", nextMarks);
  for (const child of [...element.childNodes]) walk(child, nextMarks, spans);
}

export function parseRichTextDocument(html: string, ownerDocument: Document = document): RichTextDocument {
  const template = ownerDocument.createElement("template");
  template.innerHTML = sanitizeRichTextHtml(html, ownerDocument);
  const spans: RichTextSpan[] = [];
  for (const node of [...template.content.childNodes]) walk(node, [], spans);
  return { spans };
}

export function buildRichTextPayload(block: ArticleBlock, ownerDocument: Document = document): RichTextPayload {
  const html = sanitizeRichTextHtml(block.html ?? escapeHtml(block.text), ownerDocument);
  const richText = parseRichTextDocument(html, ownerDocument);
  const links = richText.spans.flatMap((span) => span.marks.filter((mark): mark is Extract<RichTextMark, { type: "link" }> => mark.type === "link").map((mark) => ({ text: span.text, href: mark.href })));
  const text = block.text.replace(/\r\n?/g, "\n").split("\n").map(normalizeText).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text, html, links, document: richText };
}

export function createFormatPipelineDiagnostics(block: ArticleBlock, ownerDocument: Document = document): FormatPipelineDiagnostics {
  const sourceHtml = block.sourceHtml ?? block.html ?? "";
  const parsedHtml = sanitizeRichTextHtml(sourceHtml || block.html || "", ownerDocument);
  const storedHtml = block.html ?? "";
  const writerHtml = buildRichTextPayload(block, ownerDocument).html;
  const equivalent = (left: string, right: string): boolean => JSON.stringify(parseRichTextDocument(left, ownerDocument)) === JSON.stringify(parseRichTextDocument(right, ownerDocument));
  const firstLossLayer: FormatPipelineDiagnostics["firstLossLayer"] = sourceHtml && !equivalent(sourceHtml, parsedHtml)
    ? "layer-1-to-2"
    : parsedHtml && !equivalent(parsedHtml, storedHtml)
      ? "layer-2-to-3"
      : storedHtml && !equivalent(storedHtml, writerHtml) ? "layer-3-to-4" : "none";
  return { sourceHtml, parsedHtml, storedHtml, writerHtml, plainText: normalizeText(block.text), firstLossLayer };
}
