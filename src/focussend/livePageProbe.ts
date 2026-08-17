import type { ExactWriteTargetInfo } from "../shared/types";
import { isVisible, readElementText, stableSelector } from "../utils/dom";
import { FOCUSSEND_FROALA_EDITABLE_SELECTOR } from "./adapters/focussendFroalaAdapter";

export interface LiveFrameInfo {
  index: number;
  url: string;
  origin: string;
  injected: "YES" | "NO" | "UNKNOWN";
}

export interface LiveEditorDescriptor {
  index: number;
  selector: string;
  visible: boolean;
  contenteditable: string | null;
  textPreview: string;
  rect: { x: number; y: number; width: number; height: number };
  module: { isTemTextContent: boolean; hasFrBox: boolean; hasFrWrapper: boolean };
}

export interface FocussendLiveProbe {
  pageUrl: string;
  froala: { editorCount: number; visibleEditorCount: number; editors: LiveEditorDescriptor[] };
  selectedEditor: { targetId: string; index: number; previewText: string } | null;
  contentScript: { connected: boolean };
  iframe: { isTopFrame: boolean; frames: LiveFrameInfo[] };
}

function rectOf(element: Element): LiveEditorDescriptor["rect"] {
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function frameInfo(document: Document): LiveFrameInfo[] {
  return [...document.querySelectorAll<HTMLIFrameElement>("iframe")].map((iframe, index) => {
    const raw = iframe.getAttribute("src") || "about:blank";
    let url = raw;
    let origin = "unknown";
    try {
      const resolved = new URL(raw, document.location.href);
      url = resolved.href;
      origin = resolved.origin;
    } catch { /* Keep the literal frame URL for diagnostics. */ }
    return { index: index + 1, url, origin, injected: "UNKNOWN" };
  });
}

export function collectLivePageProbe(document: Document, connected: boolean, selected: ExactWriteTargetInfo | null = null, selectedElement: HTMLElement | null = null): FocussendLiveProbe {
  const editorElements = [...document.querySelectorAll<HTMLElement>(FOCUSSEND_FROALA_EDITABLE_SELECTOR)];
  const editors = editorElements.map((element, index) => {
    const module = element.closest("td.Tem_TextContent, .fr-box, .fr-wrapper, .edit");
    return {
      index,
      selector: stableSelector(element),
      visible: isVisible(element),
      contenteditable: element.getAttribute("contenteditable"),
      textPreview: readElementText(element).slice(0, 160),
      rect: rectOf(element),
      module: {
        isTemTextContent: Boolean(element.closest("td.Tem_TextContent")),
        hasFrBox: Boolean(module?.matches(".fr-box") || element.closest(".fr-box")),
        hasFrWrapper: Boolean(module?.matches(".fr-wrapper") || element.closest(".fr-wrapper")),
      },
    } satisfies LiveEditorDescriptor;
  });
  const selectedIndex = selectedElement ? editorElements.indexOf(selectedElement) : -1;
  const selectedEditor = selected && selectedIndex >= 0
    ? { targetId: selected.targetId, index: selectedIndex, previewText: selected.previewText }
    : null;
  return {
    pageUrl: document.location.href,
    froala: { editorCount: editors.length, visibleEditorCount: editors.filter((editor) => editor.visible).length, editors },
    selectedEditor,
    contentScript: { connected },
    iframe: { isTopFrame: window.top === window, frames: window.top === window ? frameInfo(document) : [] },
  };
}
