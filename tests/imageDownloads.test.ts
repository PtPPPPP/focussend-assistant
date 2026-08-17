import { describe, expect, it, vi } from "vitest";
import { buildImageDownloadPlan } from "../src/shared/imageDownloads";
import { downloadImageBatch } from "../src/background/imageDownloader";
import type { ParsedArticle } from "../src/shared/types";

function article(): ParsedArticle {
  return {
    version: 1,
    id: "article-1",
    title: "量子材料 / 新进展",
    publishedAt: "",
    url: "https://www.qd-china.com/zh/news/detail/1",
    collectedAt: new Date().toISOString(),
    blocks: [],
    images: [
      { id: "image-1", index: 1, src: "https://example.com/a.PNG?x=1", alt: "", caption: "", previousText: "", nextText: "", handled: false, filename: "01-量子材料.png" },
      { id: "image-2", index: 2, src: "https://example.com/b.jpg", alt: "", caption: "", previousText: "", nextText: "", handled: false, filename: "" },
    ],
  };
}

describe("image download plan", () => {
  it("builds stable article folders and preserves image extensions", () => {
    const plan = buildImageDownloadPlan(article());
    expect(plan.requests).toEqual([
      { url: "https://example.com/a.PNG?x=1", filename: "focussend/article-images/01-image.png" },
      { url: "https://example.com/b.jpg", filename: "focussend/article-images/02-image.jpg" },
    ]);
    expect(plan.requests.every((request) => /^[\x00-\x7f]+$/.test(request.filename))).toBe(true);
    expect(plan.skipped).toEqual([]);
  });

  it("skips invalid URLs and deduplicates repeated images", () => {
    const source = article();
    source.images.push({ ...source.images[0]!, id: "duplicate" });
    source.images.push({ ...source.images[0]!, id: "invalid", src: "data:image/png;base64,AA" });
    const plan = buildImageDownloadPlan(source);
    expect(plan.requests).toHaveLength(2);
    expect(plan.skipped).toEqual([{ imageId: "invalid", message: "图片 URL 不是可下载的 http(s) 地址。" }]);
  });
});

describe("background image downloader", () => {
  it("starts downloads without save dialogs and uniquifies filename conflicts", async () => {
    const startDownload = vi.fn().mockResolvedValue(1);
    const report = await downloadImageBatch([{ url: "https://example.com/a.jpg", filename: "focussend/article/a.jpg" }], startDownload);
    expect(startDownload).toHaveBeenCalledWith({ url: "https://example.com/a.jpg", filename: "focussend/article/a.jpg", conflictAction: "uniquify", saveAs: false });
    expect(report).toEqual({ total: 1, started: 1, failed: [] });
  });

  it("continues after an invalid request or a single download failure", async () => {
    const startDownload = vi.fn().mockRejectedValueOnce(new Error("network error")).mockResolvedValueOnce(2);
    const report = await downloadImageBatch([
      { url: "data:image/png;base64,AA", filename: "bad.png" },
      { url: "https://example.com/a.jpg", filename: "focussend/article/a.jpg" },
      { url: "https://example.com/b.jpg", filename: "focussend/article/b.jpg" },
    ], startDownload);
    expect(report.total).toBe(3);
    expect(report.started).toBe(1);
    expect(report.failed).toHaveLength(2);
  });
});
