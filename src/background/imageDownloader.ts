import type {
  ArticleImageDownloadItem,
  ArticleImageDownloadPlan,
  BatchImageDownloadReport,
  DownloadCleanupScope,
  ManagedArticleDownloadFile,
  ManagedArticleDownloads,
} from "../shared/types";

export interface DownloadApi {
  start: (options: chrome.downloads.DownloadOptions) => Promise<number | undefined>;
  waitForCompletion: (downloadId: number, requestedPath: string) => Promise<string>;
  removeFile: (downloadId: number, filename: string) => Promise<void>;
  erase: (query: chrome.downloads.DownloadQuery) => Promise<number[]>;
}

export interface ManagedDownloadStore {
  load: () => Promise<ManagedArticleDownloads[]>;
  save: (records: ManagedArticleDownloads[]) => Promise<void>;
}

function isImageDownloadRequest(value: unknown): value is { url: string; relativePath: string } {
  if (!value || typeof value !== "object") return false;
  const request = value as { url?: unknown; relativePath?: unknown };
  if (typeof request.url !== "string" || typeof request.relativePath !== "string" || !request.relativePath.trim()) return false;
  try {
    const url = new URL(request.url);
    return (url.protocol === "http:" || url.protocol === "https:")
      && request.relativePath.startsWith("QD推送图片/")
      && !request.relativePath.split("/").includes("..")
      && !/[\\:\u0000-\u001f]/.test(request.relativePath);
  } catch {
    return false;
  }
}

function asDownloadItem(value: unknown): ArticleImageDownloadItem | null {
  if (!isImageDownloadRequest(value)) return null;
  const candidate = value as Partial<ArticleImageDownloadItem>;
  const imageId = typeof candidate.imageId === "string" ? candidate.imageId : null;
  const relativePath = typeof candidate.relativePath === "string" ? candidate.relativePath : null;
  const filename = typeof candidate.filename === "string" ? candidate.filename : null;
  if (!imageId || !relativePath || !filename) return null;
  return { imageId, url: value.url, filename, relativePath };
}

export async function downloadImageBatch(values: unknown[], api: Pick<DownloadApi, "start" | "waitForCompletion">): Promise<BatchImageDownloadReport> {
  const report: BatchImageDownloadReport = { total: values.length, started: 0, succeeded: [], failed: [], warnings: [] };
  const results = await Promise.all(values.map(async (value) => {
    const item = asDownloadItem(value);
    if (!item) return { filename: "未知图片", message: "下载参数无效。" };
    try {
      const downloadId = await api.start({ url: item.url, filename: item.relativePath, conflictAction: "uniquify", saveAs: false });
      if (typeof downloadId !== "number") throw new Error("浏览器没有创建下载任务。");
      report.started += 1;
      const filename = await api.waitForCompletion(downloadId, item.relativePath);
      return { imageId: item.imageId, filename, downloadId };
    } catch (error) {
      return { filename: item.relativePath, message: error instanceof Error ? error.message : String(error) };
    }
  }));
  for (const result of results) {
    if (result.downloadId !== undefined) report.succeeded.push(result);
    else report.failed.push(result);
  }
  return report;
}

function cleanupFilesForScope(
  previous: ManagedArticleDownloads | undefined,
  plan: ArticleImageDownloadPlan,
  scope: DownloadCleanupScope,
): ManagedArticleDownloadFile[] {
  if (!previous) return [];
  if (scope === "article") return [...previous.files];
  const selectedIds = new Set(plan.items.map((item) => item.imageId));
  const selectedPaths = new Set(plan.items.map((item) => item.relativePath));
  return previous.files.filter((file) => selectedIds.has(file.imageId) || selectedPaths.has(file.filename));
}

async function removeManagedFiles(
  files: ManagedArticleDownloadFile[],
  api: DownloadApi,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const file of files) {
    if (file.downloadId === undefined) {
      warnings.push(`旧文件 ${file.filename} 没有可用的下载记录，未尝试删除。`);
      continue;
    }
    try {
      await api.removeFile(file.downloadId, file.filename);
    } catch (error) {
      warnings.push(`旧文件 ${file.filename} 删除失败：${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    try {
      await api.erase({ id: file.downloadId });
    } catch (error) {
      warnings.push(`旧文件 ${file.filename} 的浏览器下载记录清理失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return warnings;
}

async function runManagedDownload(
  plan: ArticleImageDownloadPlan,
  cleanupScope: DownloadCleanupScope,
  store: ManagedDownloadStore,
  api: DownloadApi,
): Promise<BatchImageDownloadReport> {
  const report = await downloadImageBatch(plan.items, api);
  report.failed.push(...plan.skipped.map((item) => ({ filename: item.filename, message: item.message })));
  report.total += plan.skipped.length;
  if (!report.succeeded.length) return report;

  const records = await store.load();
  const previous = records.find((record) => record.articleKey === plan.articleKey);
  // Keep the entire previous batch if even one replacement is unconfirmed.
  const obsolete = report.failed.length ? [] : cleanupFilesForScope(previous, plan, cleanupScope);
  const obsoleteFiles = new Set(obsolete);
  const retained = (previous?.files ?? []).filter((file) => !obsoleteFiles.has(file));
  const next: ManagedArticleDownloads = {
    articleKey: plan.articleKey,
    articleTitle: plan.articleTitle,
    folderName: plan.folderName,
    files: [...retained, ...report.succeeded],
    updatedAt: Date.now(),
  };
  // Persist first: if storage fails, all old files must remain recoverable.
  const updated = [...records.filter((record) => record.articleKey !== plan.articleKey), next];
  await store.save(updated);
  const tracked = updated.flatMap((record) => record.files);
  const protectedPaths = new Set(tracked.map((file) => file.filename.toLowerCase()));
  const protectedIds = new Set(tracked.map((file) => file.downloadId).filter((id) => id !== undefined));
  const removable = obsolete.filter((file) => !protectedPaths.has(file.filename.toLowerCase())
    && (file.downloadId === undefined || !protectedIds.has(file.downloadId)));
  report.warnings.push(...await removeManagedFiles(removable, api));
  return report;
}

// One service worker owns the shared record list. Keep cleanup in the same queue
// so a delayed earlier request cannot remove a later request's replacement.
let downloadQueue: Promise<void> = Promise.resolve();

export function downloadManagedArticleImages(
  plan: ArticleImageDownloadPlan,
  cleanupScope: DownloadCleanupScope,
  store: ManagedDownloadStore,
  api: DownloadApi,
): Promise<BatchImageDownloadReport> {
  const operation = downloadQueue.then(() => runManagedDownload(plan, cleanupScope, store, api));
  downloadQueue = operation.then(() => undefined, () => undefined);
  return operation;
}
