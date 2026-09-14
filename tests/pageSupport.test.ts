import { describe, expect, it } from "vitest";
import { isFocussendUrl, isQdChinaNewsDetailUrl, isSupportedExtensionPage } from "../src/shared/pageSupport";

describe("supported page URL boundaries", () => {
  it("matches only HTTPS Focussend hosts covered by the manifest", () => {
    expect(isFocussendUrl("https://main.focussend.com/")).toBe(true);
    expect(isFocussendUrl("https://editor.focussend.com/frame")).toBe(true);
    expect(isFocussendUrl("http://main.focussend.com/")).toBe(false);
    expect(isFocussendUrl("https://focussend.com/")).toBe(false);
  });

  it("keeps QD news detail recognition separate from host-level enablement", () => {
    expect(isSupportedExtensionPage("https://www.qd-china.com/zh/products")).toBe(true);
    expect(isQdChinaNewsDetailUrl("https://www.qd-china.com/zh/news/detail/123")).toBe(true);
    expect(isQdChinaNewsDetailUrl("https://www.qd-china.com/zh/news/list")).toBe(false);
  });
});
