import { buildRichTextPayload } from "../shared/richText";
import { articleBlockHtml, blockAlignment } from "../shared/articleTextModules";
import type { ArticleBlock, ImageModuleChunk, ModuleChunk, ModuleChunkStats, TextModuleChunk, TitleModuleChunk } from "../shared/types";
import { normalizeText } from "../utils/text";

function textChunk(id: string, blocks: ArticleBlock[]): TextModuleChunk {
  const firstBlock = blocks[0];
  if (!firstBlock) throw new Error("文字模块不能为空。");
  const html = blocks.map(articleBlockHtml).join("\n");
  const text = blocks.map((block) => normalizeText(block.text)).filter(Boolean).join("\n\n");
  const richText = typeof document === "undefined" ? { spans: [] } : buildRichTextPayload({ ...firstBlock, text, html }).document;
  return { id, type: "text", alignment: blockAlignment(firstBlock), blocks: [...blocks], text, html, richText };
}

function titleChunk(id: string, block: ArticleBlock): TitleModuleChunk {
  const html = block.html?.trim() || block.text;
  const richText = typeof document === "undefined" ? { spans: [] } : buildRichTextPayload({ ...block, html }).document;
  return { id, type: "title", blocks: [block], text: normalizeText(block.text), html, richText };
}

function imageChunk(id: string, imageBlock: ArticleBlock): ImageModuleChunk {
  return { id, type: "image", imageBlock };
}

/** Images and text-alignment changes are hard boundaries for text modules. */
export function groupBlocksIntoModuleChunks(blocks: ArticleBlock[]): ModuleChunk[] {
  const chunks: ModuleChunk[] = [];
  let pendingText: ArticleBlock[] = [];
  let sequence = 1;
  const flushText = () => {
    if (!pendingText.length) return;
    chunks.push(textChunk(`text-chunk-${sequence++}`, pendingText));
    pendingText = [];
  };
  for (const block of blocks) {
    if (!block.enabled) continue;
    if (block.type === "title") {
      flushText();
      chunks.push(titleChunk(`title-chunk-${sequence++}`, block));
      continue;
    }
    if (block.type === "image") {
      flushText();
      chunks.push(imageChunk(`image-chunk-${sequence++}`, block));
      continue;
    }
    if (!normalizeText(block.text)) continue;
    if (pendingText.length && blockAlignment(pendingText[0] as ArticleBlock) !== blockAlignment(block)) flushText();
    pendingText.push(block);
  }
  flushText();
  return chunks;
}

export function moduleChunkStats(blocks: ArticleBlock[]): ModuleChunkStats {
  const chunks = groupBlocksIntoModuleChunks(blocks);
  const titleModuleCount = chunks.filter((chunk) => chunk.type === "title").length;
  const textModuleCount = chunks.filter((chunk) => chunk.type === "text").length;
  const imageModuleCount = chunks.filter((chunk) => chunk.type === "image").length;
  return { sourceBlockCount: blocks.length, titleModuleCount, textModuleCount, imageModuleCount, totalModuleCount: chunks.length };
}
