import { stableSelector, isVisible } from "../utils/dom";
import { createAsciiImageFilename } from "../shared/imageDownloads";
import { normalizeText, textForHtml } from "../utils/text";
import type { ArticleBlock, ArticleImage, ParsedArticle } from "../shared/types";
import { sanitizeRichTextHtml } from "../shared/richText";

export interface ArticleAdapter {
  canHandle(url: string): boolean;
  locateArticleRoot(document: Document): HTMLElement | null;
  extractArticle(document: Document): ParsedArticle;
}

export interface ArticleRegion {
  root: HTMLElement;
  titleElement: HTMLElement;
  dateElement: HTMLElement;
  startNode: Node;
  endNode: Element | null;
}

export interface ArticleRecognitionReport {
  adapter: "qd-china-news-detail";
  url: string;
  title: string;
  publishDate: string;
  titleSelector: string;
  dateSelector: string;
  articleRootSelector: string;
  startBoundary: string;
  endBoundary: string | null;
  blockCount: number;
  paragraphCount: number;
  headingCount: number;
  imageCount: number;
  warnings: string[];
  qualityScore: number;
}

const NEWS_DETAIL_PATH = /^\/zh\/news\/detail\/[^/]+\/?$/i;
const DATE_PATTERN = /发布日期\s*[：:]\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/;
const INVALID_TITLE = /新闻中心|公司|当前位置/i;
const END_LABEL = /^(相关产品|上一篇|下一篇|相关推荐)(?:\s*[：:].*)?$/;
const NAVIGATION_TERMS = ["QD产品", "材料科学", "生命科学", "技术支持", "公司", "联系我们", "按分类", "按应用", "按厂商"];
const IMAGE_NOISE = /logo|icon|avatar|qrcode|qr[-_ ]?code|二维码|wechat|微信|loading|placeholder|navigation|banner/i;
const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "figcaption", "li", "td", "th"]);
const CONTAINER_BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "figcaption", "li", "table", "ul", "ol", "figure"]);

function safeUrl(value: string, baseUrl: string): string {
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function getLargestSrcsetUrl(value: string, baseUrl: string): string {
  const candidates = value.split(",").map((entry) => {
    const [url, descriptor] = entry.trim().split(/\s+/);
    return { url: url ?? "", width: Number.parseInt(descriptor ?? "0", 10) || 0 };
  }).sort((left, right) => right.width - left.width);
  return safeUrl(candidates[0]?.url ?? "", baseUrl);
}

export function resolveImageUrl(image: HTMLImageElement, baseUrl: string): string {
  const candidates = [
    image.getAttribute("data-original"),
    image.getAttribute("data-src"),
    image.getAttribute("data-lazy-src"),
    image.currentSrc,
    getLargestSrcsetUrl(image.getAttribute("srcset") ?? "", baseUrl),
    image.getAttribute("src"),
  ];
  for (const candidate of candidates) {
    const url = candidate ? safeUrl(candidate, baseUrl) : "";
    if (url && url !== baseUrl) return url;
  }
  return resolveBackgroundImageUrl(image, baseUrl);
}

export function resolveBackgroundImageUrl(element: Element, baseUrl: string): string {
  const match = (element.getAttribute("style") ?? "").match(/background-image\s*:\s*url\((['"]?)(.*?)\1\)/i);
  return match?.[2] ? safeUrl(match[2], baseUrl) : "";
}

function sanitizeInlineHtml(source: string): string {
  return sanitizeRichTextHtml(source);
}

function hasKnownSmallDimensions(image: HTMLImageElement): boolean {
  const rect = image.getBoundingClientRect();
  const width = image.naturalWidth || Number.parseInt(image.getAttribute("width") ?? "0", 10) || rect.width;
  const height = image.naturalHeight || Number.parseInt(image.getAttribute("height") ?? "0", 10) || rect.height;
  return width > 0 && height > 0 && width < 100 && height < 80;
}

function isNewsDetailUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return /(?:^|\.)qd-china\.com$/i.test(parsed.hostname) && NEWS_DETAIL_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

function visibleElements(document: Document, selector: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].filter(isVisible);
}

function findDateElement(document: Document): HTMLElement | null {
  return visibleElements(document, "p,div,span,h4,h5,time").find((element) => {
    const text = normalizeText(element.textContent ?? "");
    return text.length <= 50 && DATE_PATTERN.test(text);
  }) ?? null;
}

function isBefore(left: Element, right: Element): boolean {
  return Boolean(left.compareDocumentPosition(right) & 4);
}

function findTitleElement(document: Document, dateElement: HTMLElement): HTMLElement | null {
  const candidates = visibleElements(document, "h1,h2,h3,h4").filter((element) => {
    const title = normalizeText(element.textContent ?? "");
    return isBefore(element, dateElement) && title.length >= 4 && title.length <= 150 && !INVALID_TITLE.test(title);
  });
  return candidates.at(-1) ?? null;
}

function lowestCommonAncestor(left: HTMLElement, right: HTMLElement): HTMLElement | null {
  const ancestors = new Set<HTMLElement>();
  let current: HTMLElement | null = left;
  while (current) {
    ancestors.add(current);
    current = current.parentElement;
  }
  current = right;
  while (current) {
    if (ancestors.has(current)) return current;
    current = current.parentElement;
  }
  return null;
}

function findArticleRoot(titleElement: HTMLElement, dateElement: HTMLElement): HTMLElement | null {
  const common = lowestCommonAncestor(titleElement, dateElement);
  if (common && !["body", "html"].includes(common.tagName.toLowerCase())) return common;
  const articleLike = dateElement.closest<HTMLElement>("article,.news-detail,.news-content,.article-content,.detail-content,main,section");
  return articleLike?.contains(titleElement) ? articleLike : null;
}

function listElements(root: HTMLElement): Element[] {
  const nodes: Element[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, 1);
  let current = walker.currentNode as Element;
  while (current) {
    nodes.push(current);
    current = walker.nextNode() as Element;
  }
  return nodes;
}

function isEndBoundary(element: Element): boolean {
  const text = normalizeText(element.textContent ?? "");
  if (!text) return false;
  const signal = `${element.tagName} ${element.getAttribute("class") ?? ""} ${element.id}`.toLowerCase();
  const hasBoundaryLabel = text.length <= 50 && END_LABEL.test(text);
  const startsWithBoundaryLabel = /^(相关产品|上一篇|下一篇|相关推荐)/.test(text);
  return (hasBoundaryLabel && /^(h[1-6]|p|div|span|a|li|section)$/i.test(element.tagName))
    || (startsWithBoundaryLabel && /related|prev|next|recommend/.test(signal));
}

function hasDirectText(element: Element): boolean {
  return [...element.childNodes].some((node) => node.nodeType === 3 && normalizeText(node.textContent ?? "").length > 0);
}

function hasNestedBlock(element: Element): boolean {
  return [...element.children].some((child) => CONTAINER_BLOCK_TAGS.has(child.tagName.toLowerCase()));
}

function isLayoutElement(element: Element): boolean {
  const signal = `${element.tagName} ${element.getAttribute("class") ?? ""} ${element.id} ${element.getAttribute("role") ?? ""}`.toLowerCase();
  return /nav|menu|header|footer|breadcrumb|button|pagination|sidebar|share|service|form/.test(signal);
}

function hasBlockAncestor(element: Element): boolean {
  let parent = element.parentElement;
  while (parent) {
    if (BLOCK_TAGS.has(parent.tagName.toLowerCase())) return true;
    parent = parent.parentElement;
  }
  return false;
}

function looksLikeHeading(element: HTMLElement): boolean {
  if (/^h[1-6]$/i.test(element.tagName)) return true;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return Boolean(style && (Number.parseInt(style.fontSize, 10) >= 18 || Number.parseInt(style.fontWeight, 10) >= 600));
}

const PARAGRAPH_LENGTH_STYLE_PROPERTIES = ["text-indent", "margin-left", "padding-left", "margin-top", "margin-bottom"] as const;
const INLINE_TEXT_STYLE_PROPERTIES = ["color", "font-weight", "font-style", "font-size", "line-height", "text-decoration"] as const;

function safeIndentLength(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|em|rem|%)$/.test(normalized)) return "";
  return /^-?0(?:\.0+)?(?:px|em|rem|%)$/.test(normalized) ? "" : normalized;
}

function textAlignment(element: HTMLElement): "centered" | "normal" {
  const view = element.ownerDocument.defaultView;
  let current: HTMLElement | null = element;
  while (current) {
    const alignment = view?.getComputedStyle(current).textAlign.trim().toLowerCase() ?? "";
    if (alignment) return alignment === "center" ? "centered" : "normal";
    current = current.parentElement;
  }
  return "normal";
}

function textBlockStyle(element: HTMLElement): string | undefined {
  const computed = element.ownerDocument.defaultView?.getComputedStyle(element);
  const parentStyle = element.parentElement ? element.ownerDocument.defaultView?.getComputedStyle(element.parentElement) : undefined;
  const lengthRules = PARAGRAPH_LENGTH_STYLE_PROPERTIES.flatMap((property) => {
    const value = safeIndentLength(element.style.getPropertyValue(property) || computed?.getPropertyValue(property) || "");
    return value ? [`${property}:${value}`] : [];
  });
  const alignment = textAlignment(element) === "centered" ? "center" : computed?.textAlign.trim().toLowerCase() ?? "";
  const alignmentRules = alignment ? [`text-align:${alignment}`] : [];
  const textRules = INLINE_TEXT_STYLE_PROPERTIES.flatMap((property) => {
    const value = computed?.getPropertyValue(property).trim() ?? "";
    const parentValue = parentStyle?.getPropertyValue(property).trim() ?? "";
    if (!value || (property === "line-height" && value === "normal") || (property === "text-decoration" && value === "none")) return [];
    if (value === parentValue) return [];
    return [`${property}:${value}`];
  });
  const rules = [...alignmentRules, ...lengthRules, ...textRules];
  return rules.length > 0 ? rules.join(";") : undefined;
}

function isVisibleTextElement(element: HTMLElement): boolean {
  let current: HTMLElement | null = element;
  while (current) {
    const tag = current.tagName.toLowerCase();
    if (["script", "style", "noscript"].includes(tag) || current.hidden || current.getAttribute("aria-hidden") === "true") return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    current = current.parentElement;
  }
  return true;
}

function inlineComputedTextStyles(element: HTMLElement, baseUrl: string): string {
  const clone = element.cloneNode(true) as HTMLElement;
  const sourceElements = [element, ...element.querySelectorAll<HTMLElement>("*")];
  const clonedElements = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
  sourceElements.forEach((source, index) => {
    const target = clonedElements[index];
    if (!target) return;
    const computed = source.ownerDocument.defaultView?.getComputedStyle(source);
    const parentStyle = source.parentElement ? source.ownerDocument.defaultView?.getComputedStyle(source.parentElement) : undefined;
    const tag = source.tagName.toLowerCase();
    for (const property of INLINE_TEXT_STYLE_PROPERTIES) {
      const value = computed?.getPropertyValue(property).trim() ?? "";
      const parentValue = parentStyle?.getPropertyValue(property).trim() ?? "";
      if (value && !(property === "line-height" && value === "normal") && !(property === "text-decoration" && value === "none")) target.style.setProperty(property, value);
      if (!value || value === parentValue
        || (property === "font-weight" && (tag === "strong" || tag === "b"))
        || (property === "font-style" && (tag === "em" || tag === "i"))
        || (property === "text-decoration" && tag === "u")) target.style.removeProperty(property);
    }
    if (target.tagName.toLowerCase() === "a") {
      const href = target.getAttribute("href");
      if (href && !/^(https?:|mailto:|#)/i.test(href)) target.setAttribute("href", safeUrl(href, baseUrl));
    }
  });
  return sanitizeInlineHtml(clone.innerHTML);
}

function createImageBlock(element: Element, index: number, baseUrl: string): { block: ArticleBlock; image: ArticleImage } | null {
  const image = element.tagName.toLowerCase() === "img" ? element as HTMLImageElement : null;
  const src = image ? resolveImageUrl(image, baseUrl) : resolveBackgroundImageUrl(element, baseUrl);
  if (!src || !isVisible(element) || (image && hasKnownSmallDimensions(image))) return null;
  const signal = `${image?.alt ?? ""} ${element.id} ${element.getAttribute("class") ?? ""} ${src}`;
  if (IMAGE_NOISE.test(signal)) return null;
  const caption = normalizeText(image?.closest("figure")?.querySelector("figcaption")?.textContent ?? image?.getAttribute("title") ?? element.getAttribute("title") ?? "");
  const alt = normalizeText(image?.alt ?? element.getAttribute("aria-label") ?? "");
  const articleImage: ArticleImage = { id: `image-${index}`, index, src, alt, caption, previousText: "", nextText: "", handled: false, filename: "" };
  return { image: articleImage, block: { id: `block-image-${index}`, type: "image", text: caption, src, alt, caption, imageIndex: index, enabled: true } };
}

function createTextBlock(element: HTMLElement, index: number, baseUrl: string): ArticleBlock | null {
  const text = normalizeText(element.textContent ?? "");
  if (!text) return null;
  const tag = element.tagName.toLowerCase();
  const type = tag === "figcaption" ? "caption" : looksLikeHeading(element) ? "heading" : "paragraph";
  const listContainer = tag === "li" ? element.closest("ul,ol") : null;
  const listType = listContainer?.tagName.toLowerCase() === "ol" ? "ordered" : listContainer?.tagName.toLowerCase() === "ul" ? "unordered" : undefined;
  const tagLevel = Number.parseInt(tag.slice(1), 10);
  const preservedStyle = textBlockStyle(element);
  return { id: `block-${index}`, type, text, html: inlineComputedTextStyles(element, baseUrl), sourceHtml: element.innerHTML, ...(preservedStyle ? { paragraphStyle: preservedStyle } : {}), ...(listType ? { listType } : {}), textAlignment: textAlignment(element), domIndex: index, level: type === "heading" && tagLevel >= 1 && tagLevel <= 3 ? tagLevel as 1 | 2 | 3 : undefined, enabled: true };
}

interface CollectedBody {
  blocks: ArticleBlock[];
  images: ArticleImage[];
  endNode: Element | null;
  linkTextLength: number;
}

function collectBody(region: Omit<ArticleRegion, "endNode">, baseUrl: string): CollectedBody {
  const blocks: ArticleBlock[] = [];
  const images: ArticleImage[] = [];
  let endNode: Element | null = null;
  let started = false;
  let linkTextLength = 0;
  const seenImages = new Set<string>();
  for (const element of listElements(region.root)) {
    if (element === region.dateElement) {
      started = true;
      continue;
    }
    if (!started || region.dateElement.contains(element)) continue;
    if (isEndBoundary(element)) {
      endNode = element;
      break;
    }
    if (isLayoutElement(element)) continue;
    if (element.tagName.toLowerCase() === "a" && isVisibleTextElement(element as HTMLElement)) linkTextLength += normalizeText(element.textContent ?? "").length;
    const imageResult = element.matches("img,[style*='background-image']") ? createImageBlock(element, images.length + 1, baseUrl) : null;
    if (imageResult && !seenImages.has(imageResult.image.src)) {
      seenImages.add(imageResult.image.src);
      blocks.push(imageResult.block);
      images.push(imageResult.image);
      continue;
    }
    const tag = element.tagName.toLowerCase();
    const nestedSemanticBlock = [...element.querySelectorAll("p,h1,h2,h3,h4,h5,h6,blockquote,figcaption,li,td,th")].some((child) => BLOCK_TAGS.has(child.tagName.toLowerCase()));
    const semanticText = BLOCK_TAGS.has(tag) && !nestedSemanticBlock;
    const directText = (tag === "div" || tag === "span") && hasDirectText(element) && !hasNestedBlock(element) && !hasBlockAncestor(element);
    if ((semanticText || directText) && isVisibleTextElement(element as HTMLElement)) {
      const block = createTextBlock(element as HTMLElement, blocks.length + 1, baseUrl);
      if (block) blocks.push(block);
    }
  }
  return { blocks, images, endNode, linkTextLength };
}

function uniqueImages(images: ArticleImage[]): ArticleImage[] {
  return images.map((image, index) => ({ ...image, id: `image-${index + 1}`, index: index + 1, filename: createAsciiImageFilename(index + 1, image.src) }));
}

function applyImageContext(blocks: ArticleBlock[], images: ArticleImage[]): ArticleBlock[] {
  const bySource = new Map(images.map((image) => [image.src, image]));
  return blocks.map((block, index) => {
    if (block.type !== "image" || !block.src) return block;
    const image = bySource.get(block.src);
    if (!image) return { ...block, enabled: false };
    image.previousText = normalizeText(blocks[index - 1]?.text ?? "");
    image.nextText = normalizeText(blocks[index + 1]?.text ?? "");
    return { ...block, id: `block-image-${image.index}`, imageIndex: image.index, previousText: image.previousText, nextText: image.nextText };
  });
}

function findRegion(document: Document): Omit<ArticleRegion, "endNode"> | null {
  const dateElement = findDateElement(document);
  if (!dateElement) return null;
  const titleElement = findTitleElement(document, dateElement);
  if (!titleElement) return null;
  const root = findArticleRoot(titleElement, dateElement);
  return root ? { root, titleElement, dateElement, startNode: dateElement } : null;
}

function scoreBody(title: string, publishedAt: string, body: CollectedBody): { qualityScore: number; warnings: string[]; reliable: boolean } {
  const textBlocks = body.blocks.filter((block) => block.type !== "image");
  const text = textBlocks.map((block) => block.text).join(" ");
  const warnings: string[] = [];
  const navigationHits = NAVIGATION_TERMS.filter((term) => text.includes(term));
  const navigationRatio = navigationHits.reduce((total, term) => total + term.length, 0) / Math.max(text.length, 1);
  const linkDensity = body.linkTextLength / Math.max(text.length, 1);
  if (text.length < 80) warnings.push("正文文本不足 80 字。");
  if (linkDensity > 0.35) warnings.push(`链接文本比例过高：${Math.round(linkDensity * 100)}%。`);
  if (navigationHits.length >= 2 && navigationRatio > 0.2) warnings.push(`检测到导航词：${navigationHits.join("、")}。`);
  if (text.split(title).length - 1 > 1) warnings.push("正文中重复出现标题。");
  if (publishedAt && text.split(publishedAt).length - 1 > 0) warnings.push("正文中重复出现发布日期。");
  const navigationPenalty = navigationHits.length >= 2 && navigationRatio > 0.2 ? navigationHits.length * 12 : 0;
  const qualityScore = Math.max(0, 100 - (text.length < 80 ? 30 : 0) - (linkDensity > 0.35 ? 45 : 0) - navigationPenalty - (warnings.some((warning) => warning.includes("重复")) ? 10 : 0));
  return { qualityScore, warnings, reliable: textBlocks.length > 0 && linkDensity <= 0.35 && navigationRatio <= 0.2 && qualityScore >= 60 };
}

export function assessArticleQuality(blocks: ArticleBlock[], title = "", publishedAt = "", linkTextLength = 0): { qualityScore: number; warnings: string[]; reliable: boolean } {
  return scoreBody(title, publishedAt, { blocks, images: [], endNode: null, linkTextLength });
}

function dateValue(element: Element): string {
  return normalizeText(element.textContent ?? "").match(DATE_PATTERN)?.[1] ?? "";
}

function reportFrom(document: Document, region: Omit<ArticleRegion, "endNode"> | null, body?: CollectedBody): ArticleRecognitionReport {
  const empty: ArticleRecognitionReport = { adapter: "qd-china-news-detail", url: document.location.href, title: "", publishDate: "", titleSelector: "", dateSelector: "", articleRootSelector: "", startBoundary: "", endBoundary: null, blockCount: 0, paragraphCount: 0, headingCount: 0, imageCount: 0, warnings: [], qualityScore: 0 };
  if (!region) return { ...empty, warnings: ["未找到同时满足规则的标题、发布日期和共同正文容器。"] };
  const collected = body ?? collectBody(region, document.location.href);
  const title = normalizeText(region.titleElement.textContent ?? "");
  const publishDate = dateValue(region.dateElement);
  const quality = scoreBody(title, publishDate, collected);
  return {
    ...empty,
    title,
    publishDate,
    titleSelector: stableSelector(region.titleElement),
    dateSelector: stableSelector(region.dateElement),
    articleRootSelector: stableSelector(region.root),
    startBoundary: `after ${stableSelector(region.dateElement)}`,
    endBoundary: collected.endNode ? stableSelector(collected.endNode) : null,
    blockCount: collected.blocks.length,
    paragraphCount: collected.blocks.filter((block) => block.type === "paragraph").length,
    headingCount: collected.blocks.filter((block) => block.type === "heading").length,
    imageCount: collected.images.length,
    warnings: quality.warnings,
    qualityScore: quality.qualityScore,
  };
}

function addOverlay(document: Document, target: Element, color: string, label: string, line = false): void {
  const rect = target.getBoundingClientRect();
  const overlay = document.createElement("div");
  overlay.dataset.focussendAssistantDebug = "true";
  overlay.textContent = label;
  overlay.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;left:${rect.left}px;top:${rect.top}px;width:${Math.max(rect.width, 120)}px;height:${line ? "2" : Math.max(rect.height, 22)}px;border:${line ? "0" : `2px solid ${color}`};background:${line ? color : "transparent"};color:${color};font:12px/18px sans-serif;`;
  document.body.append(overlay);
}

export function debugArticleRegion(document: Document): ArticleRecognitionReport {
  for (const overlay of document.querySelectorAll("[data-focussend-assistant-debug='true']")) overlay.remove();
  const region = findRegion(document);
  const body = region ? collectBody(region, document.location.href) : undefined;
  if (region) {
    addOverlay(document, region.root, "#16a34a", "正文容器");
    addOverlay(document, region.titleElement, "#2563eb", "标题");
    addOverlay(document, region.dateElement, "#ca8a04", "发布日期");
    if (body?.endNode) addOverlay(document, body.endNode, "#dc2626", "正文截止", true);
  }
  return reportFrom(document, region, body);
}

export const qdChinaAdapter: ArticleAdapter = {
  canHandle: isNewsDetailUrl,

  locateArticleRoot(document: Document): HTMLElement | null {
    return isNewsDetailUrl(document.location.href) ? findRegion(document)?.root ?? null : null;
  },

  extractArticle(document: Document): ParsedArticle {
    if (!isNewsDetailUrl(document.location.href)) throw new Error("当前页面不是 QD China 中文新闻详情页。");
    const region = findRegion(document);
    if (!region) throw new Error("未能可靠识别 QD China 正文，请运行正文诊断。");
    const body = collectBody(region, document.location.href);
    const title = normalizeText(region.titleElement.textContent ?? "");
    const publishedAt = dateValue(region.dateElement);
    const quality = scoreBody(title, publishedAt, body);
    if (!quality.reliable) throw new Error("未能可靠识别 QD China 正文，请运行正文诊断。");
    const images = uniqueImages(body.images);
    const blocks = applyImageContext(body.blocks, images);
    return {
      version: 1,
      id: `article-${Date.now()}`,
      title,
      publishedAt,
      url: document.location.href,
      collectedAt: new Date().toISOString(),
      blocks: [
        { id: "block-title", type: "title", text: title, enabled: true },
        { id: "block-date", type: "date", text: publishedAt, enabled: true },
        ...blocks,
      ],
      images,
    };
  },
};

export function filterArticleTextFromHtml(html: string): string {
  return textForHtml(sanitizeInlineHtml(html));
}
