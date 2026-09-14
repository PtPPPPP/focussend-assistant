/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { collectLivePageProbe } from "../src/focussend/livePageProbe";

describe("Focussend live page probe", () => {
  it("reports every Froala editor and the actual iframe URL without selecting one", () => {
    document.body.innerHTML = `<iframe src="https://editor.focussend.com/frame"></iframe><table><tbody><tr>${Array.from({ length: 10 }, (_, index) => `<td class="Tem_TextContent"><div class="edit fr-box"><div class="fr-wrapper"><div class="fr-element fr-view" contenteditable="true">Editor ${index}</div></div></div></td>`).join("")}</tr></tbody></table>`;
    const result = collectLivePageProbe(document, true);
    expect(result.contentScript.connected).toBe(true);
    expect(result.froala.editorCount).toBe(10);
    expect(result.froala.editors[4]?.module.isTemTextContent).toBe(true);
    expect(result.selectedEditor).toBeNull();
    expect(result.iframe.frames[0]?.origin).toBe("https://editor.focussend.com");
  });
});
