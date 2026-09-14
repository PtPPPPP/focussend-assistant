import type { FocussendSelectorConfig } from "../../shared/types";
import { isHTMLElement, queryAllUnique, queryFirst, readElementText, stableSelector } from "../../utils/dom";

export type FocussendModuleType = "title" | "heading" | "text" | "image" | "unknown";

export interface FocussendModule {
  index: number;
  type: FocussendModuleType;
  selector: string;
  editableSelector?: string;
  text: string;
}

function moduleType(element: Element): FocussendModuleType {
  const signal = [
    element.getAttribute("data-module-type") ?? "",
    element.getAttribute("data-type") ?? "",
    element.getAttribute("aria-label") ?? "",
    String(element.className ?? ""),
  ].join(" ").toLowerCase();
  if (/title|标题/.test(signal)) return "title";
  if (/heading|subtitle|小标题|副标题/.test(signal)) return "heading";
  if (/image|picture|图片/.test(signal)) return "image";
  if (/text|paragraph|文字|正文/.test(signal)) return "text";
  return "unknown";
}

function findEditable(element: Element, config: FocussendSelectorConfig): HTMLElement | null {
  const candidate = queryFirst(element, config.editableArea);
  if (isHTMLElement(candidate)) return candidate;
  if (isHTMLElement(element) && (element.isContentEditable || element.getAttribute("contenteditable") === "true" || ["textarea", "input"].includes(element.tagName.toLowerCase()))) return element;
  return null;
}

export function detectModules(document: Document, config: FocussendSelectorConfig): FocussendModule[] {
  let candidates: Element[] = queryAllUnique(document, config.moduleContainer)
    .filter((element) => isHTMLElement(element));
  if (!candidates.length) candidates = queryAllUnique(document, config.textModules);
  const nested = new Set<Element>();
  candidates = candidates.filter((element) => {
    if ([...nested].some((parent) => parent.contains(element))) return false;
    nested.add(element);
    return true;
  });
  return candidates.map((element, index) => {
    const editable = findEditable(element, config);
    return {
      index,
      type: moduleType(element),
      selector: stableSelector(element),
      editableSelector: editable ? stableSelector(editable) : undefined,
      text: readElementText(editable ?? element),
    };
  });
}

export function moduleTypeForBlock(type: string): FocussendModuleType {
  if (type === "title") return "title";
  if (type === "heading") return "heading";
  if (type === "image") return "image";
  return "text";
}
