/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../../src/config/emailStylePreset";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../../src/config/focussendSelectors";
import { resolveExactWriteTarget } from "../../src/focussend/exactWriteTarget";
import { createLayoutSession, setChunkPlacementState } from "../../src/focussend/layoutSession";
import { groupBlocksIntoModuleChunks } from "../../src/focussend/moduleChunker";
import { writeRichTextToExactTarget } from "../../src/focussend/moduleWriter";
import { buildRichTextPayload } from "../../src/shared/richText";
import type { ArticleBlock, ParsedArticle } from "../../src/shared/types";

function article(): ParsedArticle {
  const blocks: ArticleBlock[] = [];
  for (let index = 1; index <= 5; index += 1) {
    blocks.push({ id: `text-${index}`, type: "paragraph", text: `正文 ${index}`, html: `<p>正文 ${index}</p>`, enabled: true });
    if (index < 5) blocks.push({ id: `image-${index}`, type: "image", text: "", src: `https://example.com/${index}.png`, enabled: true });
  }
  return {
    version: 1,
    id: "workflow-article",
    title: "Workflow article",
    publishedAt: "",
    url: "https://www.qd-china.com/zh/news/detail/workflow",
    collectedAt: new Date().toISOString(),
    blocks,
    images: [],
  };
}

function installLayout(): void {
  document.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    Object.defineProperty(element, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ x: index, y: index, width: 240, height: 32, top: index, left: index, right: index + 240, bottom: index + 32, toJSON: () => ({}) }),
    });
  });
}

describe("free Focussend placement workflow", () => {
  it("places Text5→editor3, Text1→editor8, Text5→editor2, Text3→editor6", async () => {
    document.body.innerHTML = `<main>${Array.from({ length: 8 }, (_, index) => `<section class="edit" data-editor="${index + 1}"><div class="fr-wrapper"><div class="fr-element fr-view" contenteditable="true">原内容 ${index + 1}</div></div></section>`).join("")}</main>`;
    installLayout();
    const source = article();
    const chunks = groupBlocksIntoModuleChunks(source.blocks).filter((chunk) => chunk.type !== "image");
    let session = createLayoutSession(source);
    const placements: Array<[number, number]> = [[5, 3], [1, 8], [5, 2], [3, 6]];
    for (const [textNumber, editorNumber] of placements) {
      const chunk = chunks[textNumber - 1];
      const target = document.querySelector<HTMLElement>(`[data-editor="${editorNumber}"] .fr-element`);
      expect(chunk).toBeDefined();
      expect(target).toBeDefined();
      const resolution = resolveExactWriteTarget(target!, DEFAULT_FOCUSSEND_SELECTORS);
      expect(resolution).toBeTruthy();
      const result = await writeRichTextToExactTarget(target!, buildRichTextPayload({ ...chunk!.blocks[0]!, text: chunk!.text, html: chunk!.html }, document), DEFAULT_FOCUSSEND_SELECTORS, DEFAULT_EMAIL_STYLE_PRESET.text);
      expect(result.verification.textMatched).toBe(true);
      session = setChunkPlacementState(session, chunk!.id, "placing");
      session = setChunkPlacementState(session, chunk!.id, "placed");
    }
    expect(document.querySelector("[data-editor='3'] .fr-element")?.textContent).toContain("正文 5");
    expect(document.querySelector("[data-editor='8'] .fr-element")?.textContent).toContain("正文 1");
    expect(document.querySelector("[data-editor='2'] .fr-element")?.textContent).toContain("正文 5");
    expect(document.querySelector("[data-editor='6'] .fr-element")?.textContent).toContain("正文 3");
    expect(session.chunkStates["text-chunk-1"]?.status).toBe("placed");
    expect(session.chunkStates["text-chunk-5"]?.status).toBe("placed");
    expect(session.chunkStates["text-chunk-9"]?.status).toBe("placed");
    expect(session.chunkStates["text-chunk-3"]?.status).toBe("unplaced");
  });
});
