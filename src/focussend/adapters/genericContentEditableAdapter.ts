import { isHTMLElement, isTextInput, isVisible, stableSelector } from "../../utils/dom";
import type { FocussendEditorAdapter, EditorTargetDescription } from "./focussendFroalaAdapter";

function isEditable(element: Element): element is HTMLElement {
  return isHTMLElement(element) && (element.getAttribute("contenteditable")?.toLowerCase() === "true" || isTextInput(element));
}

export class GenericContentEditableAdapter implements FocussendEditorAdapter {
  canHandle(element: Element): boolean {
    return isEditable(element) || Boolean(element.closest("[contenteditable='true'], textarea, input"));
  }

  resolveEditableFromClick(clicked: Element): HTMLElement | null {
    if (isEditable(clicked)) return clicked;
    let current: Element | null = clicked.parentElement;
    while (current) {
      if (isEditable(current)) return current;
      current = current.parentElement;
    }
    return null;
  }

  resolveModuleContainer(): HTMLElement | null {
    return null;
  }

  validateEditable(editable: HTMLElement): boolean {
    return editable.isConnected && isEditable(editable) && isVisible(editable);
  }

  describeEditable(editable: HTMLElement): EditorTargetDescription {
    return { editorKind: "generic-contenteditable", editableSelector: stableSelector(editable), moduleSelector: null, shellSelector: null };
  }
}
