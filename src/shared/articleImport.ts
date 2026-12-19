import type { ArticleBlock, ArticleBlockType, ArticleImage, ParsedArticle } from "./types";

const blockTypes = new Set<ArticleBlockType>(["title", "date", "lead", "heading", "paragraph", "caption", "image"]);

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isWebUrl(value: unknown): boolean {
  if (!nonEmpty(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isBlock(value: unknown): value is ArticleBlock {
  if (!value || typeof value !== "object") return false;
  const block = value as Partial<ArticleBlock>;
  return nonEmpty(block.id) && block.type !== undefined && blockTypes.has(block.type)
    && typeof block.text === "string" && typeof block.enabled === "boolean"
    && [block.html, block.sourceHtml, block.paragraphStyle, block.alt, block.caption, block.previousText, block.nextText]
      .every((field) => field === undefined || typeof field === "string")
    && (block.src === undefined || isWebUrl(block.src))
    && (block.domIndex === undefined || Number.isSafeInteger(block.domIndex))
    && (block.imageIndex === undefined || Number.isSafeInteger(block.imageIndex))
    && (block.level === undefined || [1, 2, 3].includes(block.level))
    && (block.textAlignment === undefined || ["normal", "centered"].includes(block.textAlignment))
    && (block.listType === undefined || ["ordered", "unordered"].includes(block.listType));
}

function isImage(value: unknown, index: number): value is ArticleImage {
  if (!value || typeof value !== "object") return false;
  const image = value as Partial<ArticleImage>;
  return nonEmpty(image.id) && image.index === index + 1 && isWebUrl(image.src)
    && typeof image.handled === "boolean"
    && [image.alt, image.caption, image.previousText, image.nextText, image.filename]
      .every((field) => typeof field === "string");
}

export function isParsedArticle(value: unknown): value is ParsedArticle {
  if (!value || typeof value !== "object") return false;
  const article = value as Partial<ParsedArticle>;
  const { blocks, images } = article;
  if (article.version !== 1 || !nonEmpty(article.id) || !nonEmpty(article.title) || !isWebUrl(article.url)
    || typeof article.publishedAt !== "string" || !nonEmpty(article.collectedAt) || !Number.isFinite(Date.parse(article.collectedAt))
    || !Array.isArray(blocks) || !blocks.length || !blocks.every(isBlock)
    || !Array.isArray(images) || !images.every(isImage)) return false;

  return new Set(blocks.map((block) => block.id)).size === blocks.length
    && new Set(images.map((image) => image.id)).size === images.length
    && blocks.every((block) => block.type !== "image" || (block.imageIndex !== undefined
      && block.src !== undefined && images[block.imageIndex - 1]?.src === block.src));
}
