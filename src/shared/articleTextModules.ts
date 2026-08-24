import type { ArticleBlock, TextModuleAlignment } from "./types";

export function articleBlockHtml(block: ArticleBlock): string {
  const source = block.html?.trim() || block.text;
  const outerBlock = source.match(/^\s*<(p|h[1-6]|blockquote|li)\b[^>]*>([\s\S]*)<\/\1>\s*$/i);
  const html = outerBlock?.[2] ?? source;
  const style = block.paragraphStyle ? ` style="${block.paragraphStyle}"` : "";
  if (block.listType) return `<li${style}>${html}</li>`;
  if (outerBlock && !block.paragraphStyle) return source;
  return block.type === "heading" ? `<h${block.level ?? 3}${style}>${html}</h${block.level ?? 3}>` : `<p${style}>${html}</p>`;
}

export function blockAlignment(block: ArticleBlock): TextModuleAlignment {
  return block.textAlignment === "centered" ? "center" : "normal";
}
