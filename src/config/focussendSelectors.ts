import type { FocussendSelectorConfig } from "../shared/types";

export const DEFAULT_FOCUSSEND_SELECTORS: FocussendSelectorConfig = {
  editorRoot: ["[data-editor-root]", "[data-testid*='editor' i]", "main", "body"],
  moduleContainer: [
    "td.Tem_TextContent",
    ".fr-box",
    "[data-module]",
    "[data-block]",
    "[class*='module' i]",
    "[class*='block' i]",
  ],
  textModules: [
    "[data-module-type='text']",
    "[data-type='text']",
    "[contenteditable='true']",
    "textarea",
  ],
  editableArea: [
    ".fr-element.fr-view",
    "[contenteditable='true']",
    "textarea",
    "input:not([type='hidden']):not([type='file'])",
  ],
  moduleDuplicateButton: [
    "button[aria-label*='复制' i]",
    "button[title*='复制' i]",
    "[role='button'][data-action*='duplicate' i]",
  ],
  moduleDeleteButton: [
    "button[aria-label*='删除' i]",
    "button[title*='删除' i]",
    "[role='button'][data-action*='delete' i]",
  ],
  moduleMoveHandle: [
    "[data-drag-handle]",
    "[aria-label*='拖' i]",
    "[class*='drag' i]",
  ],
  saveButton: [
    "button[aria-label*='保存' i]",
    "button[title*='保存' i]",
    "button[data-action*='save' i]",
  ],
  iframeSelectors: ["iframe"],
  boldButton: ["button[aria-label*='bold' i]", "button[title*='bold' i]", "[data-command='bold']"],
  italicButton: ["button[aria-label*='italic' i]", "button[title*='italic' i]", "[data-command='italic']"],
  underlineButton: ["button[aria-label*='underline' i]", "button[title*='underline' i]", "[data-command='underline']"],
  colorButton: ["button[aria-label*='color' i]", "button[title*='color' i]", "[data-command='color']"],
  linkButton: ["button[aria-label*='link' i]", "button[title*='link' i]", "[data-command='link']"],
  linkUrlInput: ["input[type='url']", "input[placeholder*='URL' i]"],
  linkConfirmButton: ["button[type='submit']", "button[data-action*='confirm' i]"],
};

const SELECTOR_KEYS: Array<keyof FocussendSelectorConfig> = [
  "editorRoot",
  "moduleContainer",
  "textModules",
  "editableArea",
  "moduleDuplicateButton",
  "moduleDeleteButton",
  "moduleMoveHandle",
  "saveButton",
  "iframeSelectors",
  "boldButton",
  "italicButton",
  "underlineButton",
  "colorButton",
  "linkButton",
  "linkUrlInput",
  "linkConfirmButton",
];

export function cloneSelectorConfig(config: FocussendSelectorConfig): FocussendSelectorConfig {
  const cloned = {} as FocussendSelectorConfig;
  for (const key of SELECTOR_KEYS) cloned[key] = [...config[key]];
  return cloned;
}

export function mergeSelectorConfig(
  base: FocussendSelectorConfig,
  custom: Partial<FocussendSelectorConfig>,
): FocussendSelectorConfig {
  const merged = cloneSelectorConfig(base);
  for (const key of SELECTOR_KEYS) {
    const value = custom[key];
    if (Array.isArray(value)) {
      merged[key] = [...new Set(value.map((item) => item.trim()).filter(Boolean))];
    }
  }
  return merged;
}

export function validateSelectorConfig(config: unknown): config is FocussendSelectorConfig {
  if (!config || typeof config !== "object") return false;
  const candidate = config as Record<string, unknown>;
  return SELECTOR_KEYS.every((key) => {
    const value = candidate[key];
    return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim().length > 0);
  });
}

export function addSelector(
  config: FocussendSelectorConfig,
  key: keyof FocussendSelectorConfig,
  selector: string,
): FocussendSelectorConfig {
  const next = cloneSelectorConfig(config);
  const cleaned = selector.trim();
  if (cleaned && !next[key].includes(cleaned)) next[key].unshift(cleaned);
  return next;
}
