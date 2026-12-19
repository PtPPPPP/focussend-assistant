import type { DownloadApi } from "./imageDownloader";

const DOWNLOAD_TIMEOUT_MS = 60_000;

// Polling also covers downloads that finish before download() returns its ID.
export async function waitForDownload(id: number, requestedPath: string): Promise<string> {
  const deadline = Date.now() + DOWNLOAD_TIMEOUT_MS;
  while (true) {
    const [item] = await chrome.downloads.search({ id });
    if (!item) throw new Error("浏览器下载记录已丢失。");
    if (item.state === "interrupted") throw new Error("下载中断：" + (item.error ?? "未知原因"));
    if (item.state === "complete") {
      if (!item.exists) throw new Error("下载文件已不存在。");
      const path = item.filename.replaceAll("\\", "/");
      const folder = requestedPath.slice(0, requestedPath.lastIndexOf("/") + 1);
      const name = path.slice(path.lastIndexOf("/") + 1);
      if (!name || !path.endsWith("/" + folder + name)) {
        throw new Error("保存位置发生变化，请在浏览器下载记录中确认文件。");
      }
      return folder + name;
    }
    if (Date.now() >= deadline) throw new Error("等待下载超时，任务可能仍在进行，请查看浏览器下载记录。");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

export const browserDownloads: DownloadApi = {
  start: (options) => chrome.downloads.download(options),
  waitForCompletion: waitForDownload,
  async removeFile(id, filename) {
    const [item] = await chrome.downloads.search({ id });
    if (!item || item.byExtensionId !== chrome.runtime.id || item.state !== "complete"
      || !item.exists || !filename.startsWith("QD推送图片/")
      || !item.filename.replaceAll("\\", "/").endsWith("/" + filename)) {
      throw new Error("无法核实原下载文件，已跳过清理。");
    }
    await chrome.downloads.removeFile(id);
  },
  erase: (query) => chrome.downloads.erase(query),
};
