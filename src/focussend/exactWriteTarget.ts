import type { ExactWriteTarget, ExactWriteTargetInfo, FocussendSelectorConfig } from "../shared/types";
import { isHTMLElement, isTextInput, isVisible, queryAllUnique, readElementText } from "../utils/dom";
import { GenericContentEditableAdapter } from "./adapters/genericContentEditableAdapter";
import { FOCUSSEND_FROALA_EDITABLE_SELECTOR, FocussendFroalaAdapter } from "./adapters/focussendFroalaAdapter";

export interface ExactWriteTargetResolution {
  target: ExactWriteTarget;
  editableElement: HTMLElement;
  moduleElement: HTMLElement | null;
}

export type ExactWriteTargetErrorCode =
  | "TARGET_NOT_FOUND"
  | "TARGET_NOT_EDITABLE"
  | "TARGET_HIDDEN"
  | "TARGET_STALE"
  | "FROALA_NOT_FOUND";

const EXCLUDED_SIGNAL = /toolbar|menu|button|control|setting|property|sidebar|tooltip|popover|dropdown/i;

function isContentEditable(element: Element): boolean {
  return element.getAttribute("contenteditable")?.toLowerCase() === "true" || (isHTMLElement(element) && element.isContentEditable);
}

function isEditableElement(element: Element): element is HTMLElement {
  return isHTMLElement(element) && (isContentEditable(element) || isTextInput(element));
}

function hasUsableRect(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function hasExcludedAncestor(element: Element, stopAt: Element | null): boolean {
  let current: Element | null = element;
  while (current) {
    if (current.tagName.toLowerCase() === "button" || current.getAttribute("role") === "button") return true;
    const signal = [current.id, current.className, current.getAttribute("role"), current.getAttribute("aria-label"), current.getAttribute("title")].filter(Boolean).join(" ");
    if (EXCLUDED_SIGNAL.test(signal)) return true;
    if (current === stopAt) break;
    current = current.parentElement;
  }
  return false;
}

function moduleFor(element: Element, config: FocussendSelectorConfig): HTMLElement | null {
  let current: Element | null = element;
  while (current) {
    if (isHTMLElement(current) && config.moduleContainer.some((selector) => {
      try { return current?.matches(selector) ?? false; } catch { return false; }
    })) return current;
    current = current.parentElement;
  }
  return null;
}

function visibleEditableCandidates(module: HTMLElement, config: FocussendSelectorConfig): HTMLElement[] {
  const candidates = queryAllUnique(module, config.editableArea)
    .filter(isEditableElement)
    .filter(isVisible)
    .filter(hasUsableRect)
    .filter((element) => !hasExcludedAncestor(element, module));
  if (isEditableElement(module) && isVisible(module) && hasUsableRect(module) && !hasExcludedAncestor(module, module)) candidates.unshift(module);
  return [...new Set(candidates)];
}

function focussendHost(document: Document): boolean {
  return /(?:^|\.)focussend\.com$/i.test(document.location?.hostname ?? "");
}

function editableOrdinal(editable: HTMLElement, module: HTMLElement | null, config: FocussendSelectorConfig, editorKind: ExactWriteTarget["editorKind"]): number {
  if (!module) return 0;
  const candidates = editorKind === "focussend-froala"
    ? [...module.querySelectorAll<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR)].filter((element) => isVisible(element) && hasUsableRect(element))
    : visibleEditableCandidates(module, config);
  const index = candidates.indexOf(editable);
  return index >= 0 ? index : 0;
}

export function createTargetId(): string {
  const randomUuid = (globalThis.crypto as Crypto | undefined)?.randomUUID;
  if (randomUuid) return randomUuid.call(globalThis.crypto);
  return `target-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function toExactWriteTargetInfo(target: ExactWriteTarget): ExactWriteTargetInfo {
  return {
    targetId: target.targetId,
    previewText: target.previewText,
    editorKind: target.editorKind,
    editableOrdinal: target.editableOrdinal,
  };
}

/** Resolve only from the clicked local DOM. Focussend never uses the generic adapter. */
export function resolveExactWriteTarget(clicked: Element, config: FocussendSelectorConfig): ExactWriteTargetResolution | null {
  const isFocussend = focussendHost(clicked.ownerDocument);
  const adapter = isFocussend ? new FocussendFroalaAdapter() : new GenericContentEditableAdapter();
  if (isFocussend && !adapter.canHandle(clicked)) return null;

  let editableElement = adapter.resolveEditableFromClick(clicked);
  let moduleElement = editableElement ? adapter.resolveModuleContainer(editableElement) : null;
  if (!isFocussend) moduleElement ??= moduleFor(clicked, config);
  if (!editableElement && moduleElement && !isFocussend) {
    const candidates = visibleEditableCandidates(moduleElement, config);
    if (candidates.length !== 1) return null;
    editableElement = candidates[0] ?? null;
  }
  if (!editableElement || !adapter.validateEditable(editableElement) || !isVisible(editableElement) || !hasUsableRect(editableElement) || hasExcludedAncestor(editableElement, moduleElement)) return null;

  const editorKind = isFocussend ? "focussend-froala" : "generic-contenteditable";
  const target: ExactWriteTarget = {
    targetId: createTargetId(),
    editable: editableElement,
    module: moduleElement,
    editableOrdinal: editableOrdinal(editableElement, moduleElement, config, editorKind),
    previewText: readElementText(editableElement).slice(0, 160),
    editorKind,
  };
  return { target, editableElement, moduleElement };
}

function currentFroalaEditable(target: ExactWriteTarget): HTMLElement | null {
  const module = target.module;
  if (!module?.isConnected) return null;
  const candidates = [...module.querySelectorAll<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR)].filter((element) => element.isConnected && isVisible(element) && hasUsableRect(element));
  const replacement = candidates[target.editableOrdinal] ?? null;
  if (replacement) target.editable = replacement;
  return replacement;
}

/** Re-resolve only inside the selected Focussend module when Froala replaces its child node. */
export function resolveActiveTarget(target: ExactWriteTarget): { ok: true; element: HTMLElement } | { ok: false; code: ExactWriteTargetErrorCode; message: string } {
  if (target.editorKind === "focussend-froala") {
    const element = target.editable.isConnected && new FocussendFroalaAdapter().validateEditable(target.editable) ? target.editable : currentFroalaEditable(target);
    if (!element) return { ok: false, code: "FROALA_NOT_FOUND", message: "选中的 Froala 编辑器已经不存在，请重新选择。" };
    return { ok: true, element };
  }
  if (!target.editable.isConnected) return { ok: false, code: "TARGET_STALE", message: "选中的编辑区域已经被替换，请重新选择。" };
  if (!new GenericContentEditableAdapter().validateEditable(target.editable)) return { ok: false, code: "TARGET_NOT_EDITABLE", message: "选中的区域不再是可编辑区域，请重新选择。" };
  return { ok: true, element: target.editable };
}
