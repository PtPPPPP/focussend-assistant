import type { EmailStylePreset } from "../shared/types";

export const DEFAULT_EMAIL_STYLE_PRESET: EmailStylePreset = {
  title: { fontSize: "28px", fontWeight: "700", color: "#222222", lineHeight: "1.4", textAlign: "left" },
  heading: { fontSize: "20px", fontWeight: "700", color: "#333333", lineHeight: "1.5", textAlign: "left" },
  text: { fontSize: "16px", fontWeight: "400", color: "#333333", lineHeight: "1.8", textAlign: "left" },
  caption: { fontSize: "13px", fontWeight: "400", color: "#777777", lineHeight: "1.6", textAlign: "center" },
};

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const SIZE_PATTERN = /^\d+(?:\.\d+)?(?:px|em|rem|%)$/;
const LINE_HEIGHT_PATTERN = /^(?:\d+(?:\.\d+)?|\d+(?:\.\d+)?(?:px|em|rem))$/;

export function cloneStylePreset(preset: EmailStylePreset): EmailStylePreset {
  return {
    title: { ...preset.title },
    heading: { ...preset.heading },
    text: { ...preset.text },
    caption: { ...preset.caption },
  };
}

export function validateStylePreset(value: unknown): value is EmailStylePreset {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return ["title", "heading", "text", "caption"].every((key) => {
    const style = candidate[key];
    if (!style || typeof style !== "object") return false;
    const item = style as Record<string, unknown>;
    return typeof item.fontSize === "string" && SIZE_PATTERN.test(item.fontSize)
      && typeof item.fontWeight === "string" && /^[1-9]00$/.test(item.fontWeight)
      && typeof item.color === "string" && COLOR_PATTERN.test(item.color)
      && typeof item.lineHeight === "string" && LINE_HEIGHT_PATTERN.test(item.lineHeight)
      && (item.textAlign === "left" || item.textAlign === "center");
  });
}
