import type { ExactWriteTarget, ExactWriteTargetPickFailure, FocussendSelectorConfig } from "../shared/types";
import { resolveExactWriteTarget, type ExactWriteTargetResolution } from "./exactWriteTarget";

const PICKER_TIMEOUT_MS = 5 * 60 * 1000;

export interface TextTargetPicker {
  start: (config: FocussendSelectorConfig) => void;
  stop: () => void;
  clearSelection: () => void;
  showResult: (status: "success" | "error") => void;
  destroy: () => void;
  isRunning: () => boolean;
  isObserverActive: () => boolean;
}

function createOverlay(document: Document, border: string, background: string): HTMLDivElement {
  const overlay = document.createElement("div");
  overlay.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;border:${border};background:${background};box-sizing:border-box;display:none;`;
  document.documentElement.append(overlay);
  return overlay;
}

function positionOverlay(overlay: HTMLElement, element: Element | null): void {
  if (!element) {
    overlay.style.display = "none";
    return;
  }
  const rect = element.getBoundingClientRect();
  overlay.style.left = `${rect.left}px`;
  overlay.style.top = `${rect.top}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.display = rect.width > 0 && rect.height > 0 ? "block" : "none";
}

export function createTextTargetPicker(
  document: Document,
  onPick: (target: ExactWriteTarget) => void,
  onInvalidated?: (targetId?: string) => void,
  onRejected?: (failure: ExactWriteTargetPickFailure) => void,
): TextTargetPicker {
  let running = false;
  let destroyed = false;
  let config: FocussendSelectorConfig | null = null;
  let hovered: ExactWriteTargetResolution | null = null;
  let selected: ExactWriteTargetResolution | null = null;
  let timeoutId: number | null = null;
  const moduleOverlay = createOverlay(document, "1px dashed #64748b", "rgba(100,116,139,.04)");
  const hoverOverlay = createOverlay(document, "2px solid #2563eb", "rgba(37,99,235,.10)");
  const selectedModuleOverlay = createOverlay(document, "1px dashed #64748b", "rgba(100,116,139,.04)");
  const selectedOverlay = createOverlay(document, "2px solid #2563eb", "rgba(37,99,235,.12)");
  const tooltip = document.createElement("div");
  tooltip.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;background:#172554;color:#fff;padding:5px 8px;border-radius:4px;font:12px sans-serif;display:none;max-width:260px;";
  document.documentElement.append(tooltip);

  const hideHover = () => {
    hovered = null;
    moduleOverlay.style.display = "none";
    hoverOverlay.style.display = "none";
    tooltip.style.display = "none";
  };
  const showHovered = (resolution: ExactWriteTargetResolution, event: PointerEvent) => {
    hovered = resolution;
    positionOverlay(moduleOverlay, resolution.moduleElement);
    positionOverlay(hoverOverlay, resolution.editableElement);
    tooltip.textContent = "将写入这里 · 点击确认";
    tooltip.style.left = `${Math.min(event.clientX + 12, Math.max(0, window.innerWidth - 270))}px`;
    tooltip.style.top = `${Math.min(event.clientY + 12, Math.max(0, window.innerHeight - 30))}px`;
    tooltip.style.display = "block";
  };
  const onMove = (event: PointerEvent) => {
    if (!config || !(event.target instanceof Element)) return;
    const resolution = resolveExactWriteTarget(event.target, config);
    if (resolution) showHovered(resolution, event);
    else hideHover();
  };
  const onClick = (event: MouseEvent) => {
    if (!config || !(event.target instanceof Element)) return;
    event.preventDefault();
    event.stopPropagation();
    const resolution = resolveExactWriteTarget(event.target, config);
    if (!resolution) {
      onRejected?.({ pickerSessionId: "", message: "这里不是唯一的文字编辑区域，请直接点击要写入的编辑区域。" });
      stop();
      return;
    }
    selected = resolution;
    positionOverlay(selectedModuleOverlay, resolution.moduleElement);
    positionOverlay(selectedOverlay, resolution.editableElement);
    onPick(resolution.target);
    stop();
  };
  const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") stop(); };
  const onViewportChange = () => {
    if (hovered) {
      positionOverlay(moduleOverlay, hovered.moduleElement);
      positionOverlay(hoverOverlay, hovered.editableElement);
    }
    if (selected) {
      positionOverlay(selectedModuleOverlay, selected.moduleElement);
      positionOverlay(selectedOverlay, selected.editableElement);
    }
  };
  let selectionObserver: MutationObserver | null = null;
  const startSelectionObserver = (): void => {
    if (selectionObserver) return;
    selectionObserver = new MutationObserver(() => {
      if (selected && !selected.editableElement.isConnected) {
        const targetId = selected.target.targetId;
        selected = null;
        selectedModuleOverlay.style.display = "none";
        selectedOverlay.style.display = "none";
        onInvalidated?.(targetId);
      }
    });
    selectionObserver.observe(document.documentElement, { childList: true, subtree: true });
  };
  const stopSelectionObserver = (): void => {
    selectionObserver?.disconnect();
    selectionObserver = null;
  };
  const clearTimeoutIfNeeded = (): void => {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
    timeoutId = null;
  };
  const onPageHide = (): void => stop();
  window.addEventListener("pagehide", onPageHide);

  function stop(): void {
    clearTimeoutIfNeeded();
    stopSelectionObserver();
    if (!running) return;
    running = false;
    hideHover();
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", onViewportChange);
    window.removeEventListener("scroll", onViewportChange, true);
  }

  function clearSelection(): void {
    selected = null;
    selectedModuleOverlay.style.display = "none";
    selectedOverlay.style.display = "none";
    selectedOverlay.style.border = "2px solid #2563eb";
    selectedOverlay.style.background = "rgba(37,99,235,.12)";
    hideHover();
  }

  return {
    start(nextConfig) {
      if (destroyed || running) return;
      running = true;
      config = nextConfig;
      startSelectionObserver();
      timeoutId = window.setTimeout(stop, PICKER_TIMEOUT_MS);
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("resize", onViewportChange);
      window.addEventListener("scroll", onViewportChange, true);
    },
    stop,
    clearSelection,
    showResult(status) {
      if (!selected) return;
      const rect = selected.editableElement.getBoundingClientRect();
      const success = status === "success";
      selectedOverlay.style.border = `2px solid ${success ? "#16a34a" : "#dc2626"}`;
      selectedOverlay.style.background = success ? "rgba(22,163,74,.14)" : "rgba(220,38,38,.14)";
      selectedOverlay.style.display = rect.width > 0 && rect.height > 0 ? "block" : "none";
      tooltip.textContent = success ? "写入成功" : "写入失败，请重新选择";
      tooltip.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 180))}px`;
      tooltip.style.top = `${Math.max(8, rect.top - 30)}px`;
      tooltip.style.display = "block";
    },
    destroy() {
      if (destroyed) return;
      stop();
      stopSelectionObserver();
      window.removeEventListener("pagehide", onPageHide);
      moduleOverlay.remove();
      hoverOverlay.remove();
      selectedModuleOverlay.remove();
      selectedOverlay.remove();
      tooltip.remove();
      destroyed = true;
    },
    isRunning: () => running,
    isObserverActive: () => selectionObserver !== null,
  };
}
