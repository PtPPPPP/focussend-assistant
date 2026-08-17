import { FOCUSSEND_FROALA_EDITABLE_SELECTOR } from "./adapters/focussendFroalaAdapter";
import { isVisible, readElementText } from "../utils/dom";

export interface FroalaEditorSnapshot {
  index: number;
  element: HTMLElement;
  html: string;
  text: string;
  hash: string;
}

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(16);
}

export function listFroalaEditors(document: Document): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR)];
}

export function snapshotFroalaEditors(document: Document): FroalaEditorSnapshot[] {
  return listFroalaEditors(document).map((element, index) => {
    const html = element.innerHTML;
    const text = readElementText(element);
    return { index, element, html, text, hash: hash(`${html}\u0000${text}`) };
  });
}

export function changedEditorIndexes(before: FroalaEditorSnapshot[], after: FroalaEditorSnapshot[], targetBefore: HTMLElement, targetAfter: HTMLElement): number[] {
  const changed: number[] = [];
  const count = Math.max(before.length, after.length);
  for (let index = 0; index < count; index += 1) {
    const left = before[index];
    const right = after[index];
    if (left?.element === targetBefore || right?.element === targetAfter) continue;
    if (!left || !right || left.element !== right.element || left.hash !== right.hash) changed.push(index);
  }
  return changed;
}

export function targetChanged(before: FroalaEditorSnapshot, after: FroalaEditorSnapshot): boolean {
  return before.hash !== after.hash || before.html !== after.html || before.text !== after.text;
}

export function hasVisibleFroalaEditor(document: Document): boolean {
  return listFroalaEditors(document).some((element) => isVisible(element));
}
