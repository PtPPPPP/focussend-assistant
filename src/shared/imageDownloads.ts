import type { ParsedArticle } from "./types";
import { extensionFromUrl } from "../utils/text";

export interface ImageDownloadRequest {
  url: string;
  filename: string;
}

export interface ImageDownloadPlan {
  requests: ImageDownloadRequest[];
  skipped: Array<{ imageId: string; message: string }>;
}

function downloadableUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function createAsciiImageFilename(index: number, src: string): string {
  return `${String(Math.max(1, index)).padStart(2, "0")}-image.${extensionFromUrl(src)}`;
}

export function buildImageDownloadPlan(article: ParsedArticle): ImageDownloadPlan {
  const seenUrls = new Set<string>();
  const requests: ImageDownloadRequest[] = [];
  const skipped: ImageDownloadPlan["skipped"] = [];

  for (const [position, image] of article.images.entries()) {
    const url = downloadableUrl(image.src);
    if (!url) {
      skipped.push({ imageId: image.id, message: "图片 URL 不是可下载的 http(s) 地址。" });
      continue;
    }
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    requests.push({ url, filename: `focussend/article-images/${createAsciiImageFilename(position + 1, url)}` });
  }

  return { requests, skipped };
}
