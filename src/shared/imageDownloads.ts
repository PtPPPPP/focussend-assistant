import type { ArticleImage, ArticleImageDownloadItem, ArticleImageDownloadPlan, ParsedArticle } from "./types";
import { extensionFromUrl } from "../utils/text";

export const IMAGE_DOWNLOAD_ROOT = "QD推送图片";
const MAX_FOLDER_NAME_LENGTH = 100;
const INVALID_FOLDER_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]+/g;

export function createAsciiImageFilename(index: number, src: string): string {
  return `${String(Math.max(1, index)).padStart(2, "0")}.${extensionFromUrl(src)}`;
}

export function sanitizeDownloadFolderName(title: string): string {
  const cleaned = title
    .replace(INVALID_FOLDER_CHARACTERS, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .slice(0, MAX_FOLDER_NAME_LENGTH)
    .replace(/[. ]+$/g, "");
  return cleaned || "未命名推送";
}

export function createArticleDownloadKey(article: Pick<ParsedArticle, "url" | "title">): string {
  try {
    const url = new URL(article.url);
    url.hash = "";
    return url.href;
  } catch {
    return `title:${article.title}`;
  }
}

function absoluteDownloadUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function selectedImages(article: ParsedArticle, imageIds?: ReadonlySet<string>): Array<readonly [ArticleImage, number]> {
  return article.images
    .map((image, index) => [image, index] as const)
    .filter(([image]) => !imageIds || imageIds.has(image.id));
}

export function buildImageDownloadPlan(article: ParsedArticle, imageIds?: readonly string[]): ArticleImageDownloadPlan {
  const folderName = sanitizeDownloadFolderName(article.title);
  const articleKey = createArticleDownloadKey(article);
  const selected = imageIds ? new Set(imageIds) : undefined;
  const seenUrls = new Set<string>();
  const items: ArticleImageDownloadItem[] = [];
  const skipped: ArticleImageDownloadPlan["skipped"] = [];

  for (const [image, position] of selectedImages(article, selected)) {
    const url = absoluteDownloadUrl(image.src);
    const filename = createAsciiImageFilename(position + 1, image.src);
    const relativePath = `${IMAGE_DOWNLOAD_ROOT}/${folderName}/${filename}`;
    if (!url) {
      skipped.push({ imageId: image.id, filename, message: "图片 URL 不是可下载的 http(s) 地址。" });
      continue;
    }
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    items.push({ imageId: image.id, url, filename, relativePath });
  }

  return { articleKey, articleTitle: article.title, folderName, items, skipped };
}
