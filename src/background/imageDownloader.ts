import type {
  ArticleImageDownloadItem,
  ArticleImageDownloadPlan,
  BatchImageDownloadReport,
  DownloadCleanupScope,
  ManagedArticleDownloadFile,
  ManagedArticleDownloads,
} from "../shared/types";

type DownloadOptions = chrome.downloads.DownloadOptions;
export type DownloadStarter = (options: DownloadOptions) => Promise<number | undefined>;

export interface DownloadCleanupApi {
  removeFile: (downloadId: number) => Promise<void>;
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

export async function downloadImageBatch(values: unknown[], startDownload: DownloadStarter): Promise<BatchImageDownloadReport> {
  const report: BatchImageDownloadReport = { total: values.length, started: 0, succeeded: [], failed: [], warnings: [] };
  for (const value of values) {
    const item = asDownloadItem(value);
    if (!item) {
      report.failed.push({ filename: "未知图片", message: "下载参数无效。" });
      continue;
    }
    try {
      const downloadId = await startDownload({ url: item.url, filename: item.relativePath, conflictAction: "overwrite", saveAs: false });
      if (typeof downloadId !== "number") throw new Error("浏览器没有创建下载任务。");
      report.started += 1;
      report.succeeded.push({ imageId: item.imageId, filename: item.relativePath, downloadId });
    } catch (error) {
      report.failed.push({ filename: item.relativePath, message: error instanceof Error ? error.message : String(error) });
    }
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
  api: DownloadCleanupApi,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const file of files) {
    if (file.downloadId === undefined) {
      warnings.push(`旧文件 ${file.filename} 没有可用的下载记录，未尝试删除。`);
      continue;
    }
    try {
      await api.removeFile(file.downloadId);
    } catch (error) {
      warnings.push(`旧文件 ${file.filename} 删除失败：${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      await api.erase({ id: file.downloadId });
    } catch (error) {
      warnings.push(`旧文件 ${file.filename} 的浏览器下载记录清理失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return warnings;
}

function mergeManagedRecord(
  previous: ManagedArticleDownloads | undefined,
  plan: ArticleImageDownloadPlan,
  report: BatchImageDownloadReport,
  scope: DownloadCleanupScope,
): ManagedArticleDownloads {
  const selectedIds = new Set(plan.items.map((item) => item.imageId));
  const selectedPaths = new Set(plan.items.map((item) => item.relativePath));
  const retained = scope === "article"
    ? []
    : (previous?.files ?? []).filter((file) => !selectedIds.has(file.imageId) && !selectedPaths.has(file.filename));
  return {
    articleKey: plan.articleKey,
    articleTitle: plan.articleTitle,
    folderName: plan.folderName,
    files: [...retained, ...report.succeeded.map((item) => ({ imageId: item.imageId, filename: item.filename, downloadId: item.downloadId }))],
    updatedAt: Date.now(),
  };
}

export async function downloadManagedArticleImages(
  plan: ArticleImageDownloadPlan,
  cleanupScope: DownloadCleanupScope,
  store: ManagedDownloadStore,
  startDownload: DownloadStarter,
  cleanupApi: DownloadCleanupApi,
): Promise<BatchImageDownloadReport> {
  const records = await store.load();
  const previous = records.find((record) => record.articleKey === plan.articleKey);
  const warnings = await removeManagedFiles(cleanupFilesForScope(previous, plan, cleanupScope), cleanupApi);
  const report = await downloadImageBatch(plan.items, startDownload);
  report.failed.push(...plan.skipped.map((item) => ({ filename: item.filename, message: item.message })));
  report.total += plan.skipped.length;
  report.warnings.push(...warnings);
  const next = mergeManagedRecord(previous, plan, report, cleanupScope);
  await store.save([...records.filter((record) => record.articleKey !== plan.articleKey), next]);
  return report;
}
