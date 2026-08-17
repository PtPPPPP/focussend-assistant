import type { ArticleBlock, ArticleTextModule, TextModuleAlignment } from "./types";
import { normalizeText } from "../utils/text";

export function articleBlockHtml(block: ArticleBlock): string {
  const source = block.html?.trim() || block.text;
  const outerBlock = source.match(/^\s*<(p|h[1-6]|blockquote|li)\b[^>]*>([\s\S]*)<\/\1>\s*$/i);
  if (outerBlock && !block.paragraphStyle) return source;
  const html = outerBlock?.[2] ?? source;
  const style = block.paragraphStyle ? ` style="${block.paragraphStyle}"` : "";
  if (block.type === "heading") return `<h${block.level ?? 3}${style}>${html}</h${block.level ?? 3}>`;
  return `<p${style}>${html}</p>`;
}

export function blockAlignment(block: ArticleBlock): TextModuleAlignment {
  return block.textAlignment === "centered" ? "center" : "normal";
}

export function buildArticleTextModule(id: string, blocks: ArticleBlock[]): ArticleTextModule {
  const firstBlock = blocks[0];
  if (!firstBlock) throw new Error("文字模块不能为空。");
  return {
    id,
    type: "text",
    alignment: blockAlignment(firstBlock),
    blocks,
    html: blocks.map(articleBlockHtml).join("\n"),
    plainText: blocks.map((block) => normalizeText(block.text)).filter(Boolean).join("\n\n"),
  };
}

export function collectArticleTextModules(blocks: ArticleBlock[]): ArticleTextModule[] {
  const modules: ArticleTextModule[] = [];
  let pending: ArticleBlock[] = [];
  let pendingAlignment: TextModuleAlignment | null = null;
  const flush = () => {
    if (!pending.length) return;
    modules.push(buildArticleTextModule(`article-text-module-${modules.length + 1}`, pending));
    pending = [];
  };
  for (const block of blocks) {
    if (!block.enabled) continue;
    if (block.type === "image") {
      flush();
      pendingAlignment = null;
      continue;
    }
    if (block.type === "title" || block.type === "date" || !normalizeText(block.text)) continue;
    const alignment = blockAlignment(block);
    if (pendingAlignment !== null && alignment !== pendingAlignment) flush();
    pendingAlignment = alignment;
    pending.push(block);
  }
  flush();
  return modules;
}

interface ClipboardWriter {
  write(items: ClipboardItem[]): Promise<void>;
  writeText(text: string): Promise<void>;
}

export async function copyRichText(
  html: string,
  plainText: string,
  clipboard: ClipboardWriter = navigator.clipboard,
  ClipboardItemConstructor: typeof ClipboardItem | undefined = globalThis.ClipboardItem,
): Promise<"rich" | "plain"> {
  if (!plainText) throw new Error("没有可复制的文字。");
  if (ClipboardItemConstructor && typeof clipboard.write === "function") {
    try {
      const item = new ClipboardItemConstructor({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plainText], { type: "text/plain" }),
      });
      await clipboard.write([item]);
      return "rich";
    } catch {
      await clipboard.writeText(plainText);
      return "plain";
    }
  }
  await clipboard.writeText(plainText);
  return "plain";
}
