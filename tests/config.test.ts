import { DEFAULT_FOCUSSEND_SELECTORS, addSelector, mergeSelectorConfig, validateSelectorConfig } from "../src/config/focussendSelectors";
import { DEFAULT_EMAIL_STYLE_PRESET, validateStylePreset } from "../src/config/emailStylePreset";
import { createImageFilename, sanitizeFilename } from "../src/utils/text";

describe("configuration and filename helpers", () => {
  it("validates and merges selector configuration", () => {
    expect(validateSelectorConfig(DEFAULT_FOCUSSEND_SELECTORS)).toBe(true);
    expect(validateSelectorConfig({ ...DEFAULT_FOCUSSEND_SELECTORS, editableArea: [""] })).toBe(false);
    const merged = mergeSelectorConfig(DEFAULT_FOCUSSEND_SELECTORS, { editableArea: [".custom-editable", ".custom-editable"] });
    expect(merged.editableArea).toEqual([".custom-editable"]);
    expect(addSelector(merged, "moduleContainer", ".custom-module").moduleContainer[0]).toBe(".custom-module");
  });

  it("validates the default style preset", () => {
    expect(validateStylePreset(DEFAULT_EMAIL_STYLE_PRESET)).toBe(true);
    expect(DEFAULT_EMAIL_STYLE_PRESET.title).toEqual({ fontSize: "24px", fontWeight: "700", color: "#222222", lineHeight: "1.4", textAlign: "left" });
    expect(DEFAULT_EMAIL_STYLE_PRESET.text).toEqual({ fontSize: "12px", fontWeight: "400", color: "#333333", lineHeight: "1.8", textAlign: "left" });
    expect(DEFAULT_EMAIL_STYLE_PRESET.heading.fontSize).toBe("20px");
    expect(DEFAULT_EMAIL_STYLE_PRESET.caption.fontSize).toBe("13px");
    expect(validateStylePreset({ ...DEFAULT_EMAIL_STYLE_PRESET, title: { ...DEFAULT_EMAIL_STYLE_PRESET.title, color: "red" } })).toBe(false);
  });

  it("sanitizes illegal filenames and creates stable image names", () => {
    expect(sanitizeFilename("a<>:\"/\\|?*  ")).toBe("a---------");
    expect(sanitizeFilename("...   ", "fallback")).toBe("fallback");
    expect(createImageFilename(3, "智能制造 / 方案", "https://example.com/image.PNG?x=1")).toBe("03-智能制造-方案.png");
  });
});
