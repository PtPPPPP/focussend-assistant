import { isHTMLElement, isVisible, stableSelector } from "../../utils/dom";

export const FOCUSSEND_FROALA_EDITABLE_SELECTOR = ".fr-element.fr-view";
const FROALA_SCOPE_SELECTOR = ".fr-wrapper, .fr-box, .edit, td.Tem_TextContent";

export type EditorTargetKind = "focussend-froala" | "generic-contenteditable";

export interface EditorTargetDescription {
  editorKind: EditorTargetKind;
  editableSelector: string;
  moduleSelector: string | null;
  shellSelector: string | null;
}

export interface FocussendEditorAdapter {
  canHandle(element: Element): boolean;
  resolveEditableFromClick(clicked: Element): HTMLElement | null;
  resolveModuleContainer(editable: HTMLElement): HTMLElement | null;
  validateEditable(editable: HTMLElement): boolean;
  describeEditable(editable: HTMLElement): EditorTargetDescription;
}

function hasUsableRect(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function visibleFroalaEditables(scope: Element): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR)]
    .filter((element) => isVisible(element) && hasUsableRect(element) && element.isConnected);
}

export class FocussendFroalaAdapter implements FocussendEditorAdapter {
  canHandle(element: Element): boolean {
    return element.matches(FOCUSSEND_FROALA_EDITABLE_SELECTOR) || Boolean(element.closest(FROALA_SCOPE_SELECTOR));
  }

  resolveEditableFromClick(clicked: Element): HTMLElement | null {
    if (clicked.matches(FOCUSSEND_FROALA_EDITABLE_SELECTOR) && isHTMLElement(clicked)) return clicked;
    const nearest = clicked.closest<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR);
    if (nearest) return nearest;
    const scope = clicked.closest(FROALA_SCOPE_SELECTOR);
    if (!scope) return null;
    const candidates = visibleFroalaEditables(scope);
    return candidates.length === 1 ? candidates[0] ?? null : null;
  }

  resolveModuleContainer(editable: HTMLElement): HTMLElement | null {
    const module = editable.closest<HTMLElement>("td.Tem_TextContent")
      ?? editable.closest<HTMLElement>(".edit, .fr-box, .fr-wrapper");
    return module ?? null;
  }

  validateEditable(editable: HTMLElement): boolean {
    return editable.isConnected
      && editable.matches(FOCUSSEND_FROALA_EDITABLE_SELECTOR)
      && isVisible(editable)
      && hasUsableRect(editable);
  }

  describeEditable(editable: HTMLElement): EditorTargetDescription {
    const module = this.resolveModuleContainer(editable);
    const shell = editable.closest<HTMLElement>(".fr-box, .edit, .fr-wrapper");
    return {
      editorKind: "focussend-froala",
      editableSelector: stableSelector(editable),
      moduleSelector: module ? stableSelector(module) : null,
      shellSelector: shell ? stableSelector(shell) : null,
    };
  }
}
