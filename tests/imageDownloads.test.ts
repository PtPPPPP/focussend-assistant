import { describe, expect, it, vi } from "vitest";
import { downloadImageBatch, downloadManagedArticleImages } from "../src/background/imageDownloader";
import { buildImageDownloadPlan, sanitizeDownloadFolderName } from "../src/shared/imageDownloads";
import type { ManagedArticleDownloads, ParsedArticle } from "../src/shared/types";

function article(imageCount = 2): ParsedArticle {
  return {
    version: 1,
    id: "article-1",
    title: "量子材料 / 新进展",
    publishedAt: "",
    url: "https://www.qd-china.com/zh/news/detail/1#top",
    collectedAt: new Date().toISOString(),
    blocks: [],
    images: Array.from({ length: imageCount }, (_, index) => ({
      id: "image-" + (index + 1),
      index: index + 1,
      src: index === 0 ? "https://example.com/a.PNG?x=1" : "https://example.com/" + (index + 1) + ".jpg",
      alt: "",
      caption: "",
      previousText: "",
      nextText: "",
      handled: false,
      filename: "",
    })),
  };
}

describe("image download plan", () => {
  it("sanitizes a title folder and keeps ASCII ordered filenames", () => {
    const plan = buildImageDownloadPlan(article());
    expect(plan.articleKey).toBe("https://www.qd-china.com/zh/news/detail/1");
    expect(plan.folderName).toBe("量子材料 - 新进展");
    expect(plan.items).toEqual([
      {
        imageId: "image-1",
        url: "https://example.com/a.PNG?x=1",
        filename: "01.png",
        relativePath: "QD推送图片/量子材料 - 新进展/01.png",
      },
      {
        imageId: "image-2",
        url: "https://example.com/2.jpg",
        filename: "02.jpg",
        relativePath: "QD推送图片/量子材料 - 新进展/02.jpg",
      },
    ]);
    expect(plan.items.every((item) => /^[\x00-\x7f]+$/.test(item.filename))).toBe(true);
  });

  it("handles illegal, empty, trailing and long folder names", () => {
    expect(sanitizeDownloadFolderName("标题<>:\"/\\|?*  ")).toBe("标题-");
    expect(sanitizeDownloadFolderName("...   ")).toBe("未命名推送");
    expect(sanitizeDownloadFolderName("a".repeat(180))).toHaveLength(100);
    expect(sanitizeDownloadFolderName("文章标题... ")).toBe("文章标题");
  });

  it("skips invalid URLs and deduplicates repeated images without changing order", () => {
    const source = article();
    source.images.push({ ...source.images[0]!, id: "duplicate", index: 3 });
    source.images.push({ ...source.images[0]!, id: "invalid", index: 4, src: "data:image/png;base64,AA" });
    const plan = buildImageDownloadPlan(source);
    expect(plan.items).toHaveLength(2);
    expect(plan.skipped).toEqual([{ imageId: "invalid", filename: "04.jpg", message: "图片 URL 不是可下载的 http(s) 地址。" }]);
  });

  it("can build a single-image plan using the same filename rules", () => {
    const plan = buildImageDownloadPlan(article(3), ["image-3"]);
    expect(plan.items).toEqual([expect.objectContaining({ imageId: "image-3", filename: "03.jpg", relativePath: "QD推送图片/量子材料 - 新进展/03.jpg" })]);
  });
});

const confirmed = async (_id: number, path: string) => path;
const renamed = async (_id: number, path: string) => path.replace(/\.(\w+)$/, " (1).$1");

describe("background image downloader", () => {
  it("preserves existing files and waits for confirmation without save dialogs", async () => {
    const startDownload = vi.fn().mockResolvedValue(1);
    const report = await downloadImageBatch([{
      imageId: "image-1",
      url: "https://example.com/a.jpg",
      filename: "01.jpg",
      relativePath: "QD推送图片/文章/01.jpg",
    }], { start: startDownload, waitForCompletion: confirmed });
    expect(startDownload).toHaveBeenCalledWith({ url: "https://example.com/a.jpg", filename: "QD推送图片/文章/01.jpg", conflictAction: "uniquify", saveAs: false });
    expect(report).toEqual({
      total: 1,
      started: 1,
      succeeded: [{ imageId: "image-1", filename: "QD推送图片/文章/01.jpg", downloadId: 1 }],
      failed: [],
      warnings: [],
    });
  });

  it("continues after an invalid request or a single download failure", async () => {
    const startDownload = vi.fn().mockRejectedValueOnce(new Error("network error")).mockResolvedValueOnce(2);
    const report = await downloadImageBatch([
      { imageId: "bad", url: "data:image/png;base64,AA", filename: "bad.png", relativePath: "bad.png" },
      { imageId: "image-1", url: "https://example.com/a.jpg", filename: "01.jpg", relativePath: "QD推送图片/文章/01.jpg" },
      { imageId: "image-2", url: "https://example.com/b.jpg", filename: "02.jpg", relativePath: "QD推送图片/文章/02.jpg" },
    ], { start: startDownload, waitForCompletion: confirmed });
    expect(report.total).toBe(3);
    expect(report.started).toBe(1);
    expect(report.succeeded).toHaveLength(1);
    expect(report.failed).toHaveLength(2);
  });
});

describe("managed article cleanup", () => {
  it("cleans up eight managed files only after all five replacements finish", async () => {
    const previous: ManagedArticleDownloads = {
      articleKey: "https://www.qd-china.com/zh/news/detail/1",
      articleTitle: "量子材料 / 新进展",
      folderName: "量子材料 - 新进展",
      files: Array.from({ length: 8 }, (_, index) => ({ imageId: "image-" + (index + 1), filename: "QD推送图片/量子材料 - 新进展/" + String(index + 1).padStart(2, "0") + ".jpg", downloadId: index + 10 })),
      updatedAt: 1,
    };
    let records = [previous];
    const removeFile = vi.fn().mockResolvedValue(undefined);
    const erase = vi.fn().mockResolvedValue([1]);
    const startDownload = vi.fn().mockImplementation(async (options: { filename: string }) => Number(options.filename.match(/(\d+)\.jpg$/)?.[1] ?? 0) + 100);
    const report = await downloadManagedArticleImages(
      buildImageDownloadPlan(article(5)),
      "article",
      { load: async () => records, save: async (next) => { records = next; } },
      { start: startDownload, waitForCompletion: renamed, removeFile, erase },
    );
    expect(removeFile).toHaveBeenCalledTimes(8);
    expect(erase).toHaveBeenCalledTimes(8);
    expect(report.started).toBe(5);
    expect(records[0]?.files).toHaveLength(5);
    expect(records[0]?.files.some((file) => file.filename.endsWith("06.jpg"))).toBe(false);
    expect(records[0]?.files.some((file) => file.filename.endsWith("08.jpg"))).toBe(false);
  });

  it("retains unrelated managed files for a single-image download", async () => {
    const previous: ManagedArticleDownloads = {
      articleKey: "https://www.qd-china.com/zh/news/detail/1",
      articleTitle: "量子材料 / 新进展",
      folderName: "量子材料 - 新进展",
      files: [
        { imageId: "image-1", filename: "QD推送图片/量子材料 - 新进展/01.jpg", downloadId: 11 },
        { imageId: "image-2", filename: "QD推送图片/量子材料 - 新进展/02.jpg", downloadId: 12 },
      ],
      updatedAt: 1,
    };
    let records = [previous];
    const removeFile = vi.fn().mockResolvedValue(undefined);
    const erase = vi.fn().mockResolvedValue([11]);
    await downloadManagedArticleImages(
      buildImageDownloadPlan(article(), ["image-1"]),
      "item",
      { load: async () => records, save: async (next) => { records = next; } },
      { start: async () => 21, waitForCompletion: renamed, removeFile, erase },
    );
    expect(removeFile).toHaveBeenCalledWith(11, previous.files[0]?.filename);
    expect(records[0]?.files.map((file) => file.imageId)).toEqual(["image-2", "image-1"]);
  });

  it("reports a warning when an old managed file has no download record", async () => {
    let records: ManagedArticleDownloads[] = [{
      articleKey: "https://www.qd-china.com/zh/news/detail/1",
      articleTitle: "量子材料 / 新进展",
      folderName: "量子材料 - 新进展",
      files: [{ imageId: "image-1", filename: "QD推送图片/量子材料 - 新进展/01.jpg" }],
      updatedAt: 1,
    }];
    const report = await downloadManagedArticleImages(
      buildImageDownloadPlan(article(), ["image-1"]),
      "item",
      { load: async () => records, save: async (next) => { records = next; } },
      { start: async () => 21, waitForCompletion: renamed, removeFile: vi.fn(), erase: vi.fn() },
    );
    expect(report.warnings[0]).toContain("没有可用的下载记录");
    expect(report.started).toBe(1);
  });
});

describe("download recovery and concurrency", () => {
  function fixture() {
    const plan = buildImageDownloadPlan(article());
    let records: ManagedArticleDownloads[] = [{
      articleKey: plan.articleKey, folderName: plan.folderName, articleTitle: plan.articleTitle, updatedAt: 1,
      files: plan.items.map((item, index) => ({ imageId: item.imageId, filename: item.relativePath, downloadId: index + 1 })),
    }];
    const store = {
      load: async () => structuredClone(records),
      save: vi.fn(async (next: ManagedArticleDownloads[]) => { records = next; }),
    };
    let id = 10;
    const api = {
      start: vi.fn(async () => ++id),
      waitForCompletion: vi.fn(renamed),
      removeFile: vi.fn().mockResolvedValue(undefined),
      erase: vi.fn().mockResolvedValue([]),
    };
    return { plan, store, api };
  }

  it("retains the previous files and records on startup failure", async () => {
    const { plan, store, api } = fixture();
    api.start.mockRejectedValue(new Error("start failed"));
    const report = await downloadManagedArticleImages(plan, "article", store, api);
    expect(report.failed).toHaveLength(2);
    expect(store.save).not.toHaveBeenCalled();
    expect(api.removeFile).not.toHaveBeenCalled();
    expect(api.erase).not.toHaveBeenCalled();
  });

  it("keeps the whole previous batch and records only confirmed replacements after interruption", async () => {
    const { plan, store, api } = fixture();
    api.waitForCompletion.mockRejectedValueOnce(new Error("interrupted"));
    const report = await downloadManagedArticleImages(plan, "article", store, api);
    expect(report.started).toBe(2);
    expect(report.succeeded).toHaveLength(1);
    expect(report.failed[0]?.message).toBe("interrupted");
    expect(api.removeFile).not.toHaveBeenCalled();
    const files = (await store.load())[0]!.files;
    expect(files.map((file) => file.downloadId)).toEqual([1, 2, 12]);
    expect(files[2]?.filename).toMatch(/02 \(1\).jpg$/);
  });

  it("never deletes a path reused by a completed download", async () => {
    const { plan, store, api } = fixture();
    api.waitForCompletion.mockImplementation(confirmed);
    await downloadManagedArticleImages(plan, "article", store, api);
    expect(api.removeFile).not.toHaveBeenCalled();
    expect(api.erase).not.toHaveBeenCalled();
  });

  it("keeps both articles across simultaneous requests", async () => {
    const { plan, store, api } = fixture();
    const other = buildImageDownloadPlan({ ...article(), title: "第二篇", url: "https://example.org/b" });
    await Promise.all([other, plan].map((batch) => downloadManagedArticleImages(batch, "article", store, api)));
    const records = await store.load();
    expect(records.map((record) => record.articleKey).sort()).toEqual([other.articleKey, plan.articleKey].sort());
    expect(records.flatMap((record) => record.files.map((file) => file.downloadId)).sort()).toEqual([11, 12, 13, 14]);
  });

  it("does not clean up on a storage failure and releases the queue for a retry", async () => {
    const { plan, store, api } = fixture();
    store.save.mockRejectedValueOnce(new Error("storage full"));
    await expect(downloadManagedArticleImages(plan, "article", store, api)).rejects.toThrow("storage full");
    expect(api.removeFile).not.toHaveBeenCalled();
    await downloadManagedArticleImages(plan, "article", store, api);
    expect(api.removeFile).toHaveBeenCalledTimes(2);
    expect(api.removeFile.mock.invocationCallOrder[0]).toBeGreaterThan(api.waitForCompletion.mock.invocationCallOrder[3]!);
    expect(api.removeFile.mock.invocationCallOrder[0]).toBeGreaterThan(store.save.mock.invocationCallOrder[1]!);
  });

  it("keeps browser history if file removal fails", async () => {
    const { plan, store, api } = fixture();
    api.removeFile.mockRejectedValue(new Error("missing"));
    const report = await downloadManagedArticleImages(plan, "article", store, api);
    expect(report.warnings).toHaveLength(2);
    expect(api.erase).not.toHaveBeenCalled();
  });
});
