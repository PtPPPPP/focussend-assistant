import type { ManagedArticleDownloads } from "./types";

const STORAGE_KEY = "managedArticleDownloads";
let memoryRecords: ManagedArticleDownloads[] = [];

function hasChromeStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

function cloneRecords(records: ManagedArticleDownloads[]): ManagedArticleDownloads[] {
  return structuredClone(records);
}

export async function loadManagedArticleDownloads(): Promise<ManagedArticleDownloads[]> {
  if (!hasChromeStorage()) return cloneRecords(memoryRecords);
  const result = await chrome.storage.local.get(STORAGE_KEY) as Record<string, unknown>;
  const records = result[STORAGE_KEY];
  if (!Array.isArray(records)) return [];
  return records.filter((record): record is ManagedArticleDownloads => {
    if (!record || typeof record !== "object") return false;
    const candidate = record as Partial<ManagedArticleDownloads>;
    return typeof candidate.articleKey === "string"
      && typeof candidate.articleTitle === "string"
      && typeof candidate.folderName === "string"
      && Array.isArray(candidate.files)
      && typeof candidate.updatedAt === "number";
  }).map((record) => ({
    ...record,
    files: record.files.filter((file) => typeof file.imageId === "string" && typeof file.filename === "string" && (file.downloadId === undefined || typeof file.downloadId === "number")),
  }));
}

export async function saveManagedArticleDownloads(records: ManagedArticleDownloads[]): Promise<void> {
  memoryRecords = cloneRecords(records);
  if (hasChromeStorage()) await chrome.storage.local.set({ [STORAGE_KEY]: memoryRecords });
}

export async function resetManagedArticleDownloadsForTests(): Promise<void> {
  memoryRecords = [];
}
