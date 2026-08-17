import type { BatchImageDownloadReport } from "../shared/types";

type DownloadOptions = chrome.downloads.DownloadOptions;
export type DownloadStarter = (options: DownloadOptions) => Promise<number | undefined>;

function isImageDownloadRequest(value: unknown): value is { url: string; filename: string } {
  if (!value || typeof value !== "object") return false;
  const request = value as { url?: unknown; filename?: unknown };
  if (typeof request.url !== "string" || typeof request.filename !== "string" || !request.filename.trim()) return false;
  try {
    const url = new URL(request.url);
    return (url.protocol === "http:" || url.protocol === "https:")
      && request.filename.startsWith("focussend/")
      && !request.filename.split("/").includes("..")
      && !/[\\:\u0000-\u001f]/.test(request.filename);
  } catch {
    return false;
  }
}

export async function downloadImageBatch(values: unknown[], startDownload: DownloadStarter): Promise<BatchImageDownloadReport> {
  const report: BatchImageDownloadReport = { total: values.length, started: 0, failed: [] };
  for (const value of values) {
    if (!isImageDownloadRequest(value)) {
      report.failed.push({ filename: "未知图片", message: "下载参数无效。" });
      continue;
    }
    try {
      const downloadId = await startDownload({ url: value.url, filename: value.filename, conflictAction: "uniquify", saveAs: false });
      if (typeof downloadId !== "number") throw new Error("浏览器没有创建下载任务。");
      report.started += 1;
    } catch (error) {
      report.failed.push({ filename: value.filename, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return report;
}
