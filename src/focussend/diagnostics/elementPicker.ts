import { describeElement } from "./editorDiagnostics";
import type { SelectorPick } from "../../shared/types";

const PICKER_CLASS = "focussend-assistant-picker-highlight";

export interface ElementPicker {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

function selectorPick(element: Element): SelectorPick {
  const description = describeElement(element);
  return {
    selector: description.selector,
    tagName: description.tagName,
    text: description.text,
    attributes: description.attributes,
    role: "moduleContainer",
  };
}

export function createElementPicker(
  document: Document,
  onPick: (pick: SelectorPick) => void,
): ElementPicker {
  let running = false;
  let hovered: Element | null = null;
  const style = document.createElement("style");
  style.textContent = `.${PICKER_CLASS}{outline:2px solid #2563eb !important;outline-offset:2px !important;background:rgba(37,99,235,.08) !important;}`;

  const onMove = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || target === style) return;
    if (hovered && hovered !== target) hovered.classList.remove(PICKER_CLASS);
    hovered = target;
    hovered.classList.add(PICKER_CLASS);
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    event.preventDefault();
    event.stopPropagation();
    onPick(selectorPick(target));
    stop();
  };
  function start(): void {
    if (running) return;
    running = true;
    document.head.append(style);
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.body.classList.add("focussend-assistant-picker-active");
  }
  function stop(): void {
    if (!running) return;
    running = false;
    hovered?.classList.remove(PICKER_CLASS);
    hovered = null;
    style.remove();
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.body.classList.remove("focussend-assistant-picker-active");
  }
  return { start, stop, isRunning: () => running };
}
