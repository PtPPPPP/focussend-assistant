import { normalizeText } from "./text";

function escapeSelector(value: string): string {
  const css = (globalThis as { CSS?: { escape?: (input: string) => string } }).CSS;
  if (css?.escape) return css.escape(value);
  return value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
}

export function isHTMLElement(element: Element | null): element is HTMLElement {
  if (!element) return false;
  const constructor = element.ownerDocument.defaultView?.HTMLElement;
  return constructor ? element instanceof constructor : element.tagName.toLowerCase() !== "svg";
}

export function isTextInput(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
  if (!element) return false;
  const tagName = element.tagName.toLowerCase();
  return tagName === "textarea" || tagName === "input";
}

export function isVisible(element: Element): boolean {
  if (!isHTMLElement(element)) return true;
  if (element.hidden || element.getAttribute("aria-hidden") === "true") return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) return false;
  return true;
}

export function isProbablyDecorativeImage(element: HTMLImageElement): boolean {
  const signal = [
    element.alt,
    element.id,
    element.className,
    element.getAttribute("title") ?? "",
    element.parentElement?.className ?? "",
  ].join(" ").toLowerCase();
  return /logo|icon|avatar|二维码|qr[-_ ]?code|qrcode|share|emoji|sprite/.test(signal);
}

export function stableSelector(element: Element): string {
  const id = element.getAttribute("id");
  if (id && /^[a-zA-Z][\w:.-]*$/.test(id)) return `#${escapeSelector(id)}`;
  const dataTestId = element.getAttribute("data-testid");
  if (dataTestId) {
    const selector = `[data-testid="${escapeSelector(dataTestId)}"]`;
    if (element.ownerDocument.querySelectorAll(selector).length === 1) return selector;
  }
  const stable = ["name", "role", "aria-label", "title", "data-module", "data-module-type"]
    .map((attribute) => [attribute, element.getAttribute(attribute)] as const)
    .find(([, value]) => Boolean(value));
  if (stable?.[1]) {
    const selector = `${element.tagName.toLowerCase()}[${stable[0]}="${escapeSelector(stable[1])}"]`;
    if (element.ownerDocument.querySelectorAll(selector).length === 1) return selector;
  }

  const parts: string[] = [];
  let current: Element | null = element;
  while (current && parts.length < 6) {
    let part = current.tagName.toLowerCase();
    const classes = [...current.classList].filter((item) => /^[a-zA-Z][\w-]*$/.test(item)).slice(0, 2);
    if (classes.length) part += classes.map((item) => `.${escapeSelector(item)}`).join("");
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = [...parent.children].filter((child) => child.tagName === current?.tagName);
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
    }
    parts.unshift(part);
    current = parent;
  }
  return parts.join(" > ");
}

export function readElementText(element: Element): string {
  if (isTextInput(element)) return normalizeText(element.value);
  return normalizeText(element.textContent ?? "");
}

export function dispatchInputEvents(element: HTMLElement): void {
  element.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, inputType: "insertText", data: null }));
  element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: null }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur", { bubbles: true }));
}

interface ScrollSnapshot { element: Element; left: number; top: number; }

function scrollSnapshots(element: HTMLElement): ScrollSnapshot[] {
  const snapshots: ScrollSnapshot[] = [];
  const seen = new Set<Element>();
  let current: Element | null = element;
  while (current) {
    if (!seen.has(current)) {
      seen.add(current);
      snapshots.push({ element: current, left: (current as HTMLElement).scrollLeft ?? 0, top: (current as HTMLElement).scrollTop ?? 0 });
    }
    current = current.parentElement;
  }
  const scrollingElement = element.ownerDocument.scrollingElement;
  if (scrollingElement && !seen.has(scrollingElement)) snapshots.push({ element: scrollingElement, left: scrollingElement.scrollLeft, top: scrollingElement.scrollTop });
  return snapshots;
}

export function focusWithoutScroll(element: HTMLElement): void {
  try {
    element.focus({ preventScroll: true });
    return;
  } catch {
    // Restore only scroll changed by this legacy focus fallback.
  }
  const view = element.ownerDocument.defaultView;
  const viewport = { x: view?.scrollX ?? 0, y: view?.scrollY ?? 0 };
  const snapshots = scrollSnapshots(element);
  element.focus();
  if (view && (view.scrollX !== viewport.x || view.scrollY !== viewport.y)) view.scrollTo(viewport.x, viewport.y);
  for (const snapshot of snapshots) {
    const scrollable = snapshot.element as HTMLElement;
    if (scrollable.scrollLeft !== snapshot.left) scrollable.scrollLeft = snapshot.left;
    if (scrollable.scrollTop !== snapshot.top) scrollable.scrollTop = snapshot.top;
  }
}

export function queryFirst(root: ParentNode, selectors: string[]): Element | null {
  for (const selector of selectors) {
    try {
      const element = root.querySelector(selector);
      if (element) return element;
    } catch {
      // Invalid user-provided selectors are ignored here and reported by diagnostics.
    }
  }
  return null;
}

export function queryAllUnique(root: ParentNode, selectors: string[]): Element[] {
  const result: Element[] = [];
  const seen = new Set<Element>();
  for (const selector of selectors) {
    try {
      for (const element of root.querySelectorAll(selector)) {
        if (!seen.has(element)) {
          seen.add(element);
          result.push(element);
        }
      }
    } catch {
      // The diagnostics view can show the config; it should not crash on one invalid selector.
    }
  }
  return result;
}

export function waitForMutation(root: Node, predicate: () => boolean, timeoutMs = 3000): Promise<boolean> {
  if (predicate()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const observer = new MutationObserver(() => {
      if (predicate()) finish(true);
    });
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    function finish(value: boolean): void {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      observer.disconnect();
      resolve(value);
    }
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
  });
}

export async function waitFor(predicate: () => boolean, timeoutMs = 2500, intervalMs = 100): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (predicate()) return true;
    await new Promise<void>((resolve) => globalThis.setTimeout(resolve, intervalMs));
  }
  return predicate();
}
