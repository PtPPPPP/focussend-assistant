import { DEFAULT_FOCUSSEND_SELECTORS } from "../config/focussendSelectors";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../config/emailStylePreset";
import { createLayoutSession, setChunkPlacementState, syncLayoutSession } from "../focussend/layoutSession";
import type { EmailStyle, EmailStylePreset, LayoutSession, LogEntry, ParsedArticle, StoredState } from "./types";

const STORAGE_KEY = "focussend-assistant-state";

function hasChromeStorage(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
}

function createDefaultState(): StoredState {
  return {
    schemaVersion: 3,
    layoutSession: null,
    selectors: DEFAULT_FOCUSSEND_SELECTORS,
    stylePreset: DEFAULT_EMAIL_STYLE_PRESET,
    logs: [],
  };
}

type LegacyStoredState = Partial<Omit<StoredState, "schemaVersion" | "layoutSession">> & {
  schemaVersion?: unknown;
  article?: ParsedArticle;
  layoutSession?: unknown;
  task?: unknown;
  taskMode?: unknown;
  snapshot?: unknown;
};

function styleOverride(value: unknown): Partial<EmailStyle> {
  return value && typeof value === "object" ? value as Partial<EmailStyle> : {};
}

function normalizeStylePreset(value: unknown): EmailStylePreset {
  const candidate = value && typeof value === "object" ? value as Partial<EmailStylePreset> : {};
  return {
    title: { ...DEFAULT_EMAIL_STYLE_PRESET.title, ...styleOverride(candidate.title), fontSize: DEFAULT_EMAIL_STYLE_PRESET.title.fontSize },
    heading: { ...DEFAULT_EMAIL_STYLE_PRESET.heading, ...styleOverride(candidate.heading) },
    text: { ...DEFAULT_EMAIL_STYLE_PRESET.text, ...styleOverride(candidate.text), fontSize: DEFAULT_EMAIL_STYLE_PRESET.text.fontSize },
    caption: { ...DEFAULT_EMAIL_STYLE_PRESET.caption, ...styleOverride(candidate.caption) },
  };
}

function isLayoutSession(value: unknown): value is LayoutSession {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<LayoutSession>;
  return typeof candidate.articleId === "string"
    && Array.isArray(candidate.chunks)
    && (typeof candidate.selectedChunkId === "string" || candidate.selectedChunkId === null)
    && Boolean(candidate.chunkStates && typeof candidate.chunkStates === "object");
}

function legacyPlacementSession(article: ParsedArticle, task: unknown): LayoutSession {
  const session = createLayoutSession(article);
  if (!task || typeof task !== "object") return session;
  const legacy = task as { articleId?: unknown; completedChunkIds?: unknown; skippedChunkIds?: unknown };
  if (legacy.articleId !== article.id) return session;
  const completed = new Set(Array.isArray(legacy.completedChunkIds) ? legacy.completedChunkIds.filter((id): id is string => typeof id === "string") : []);
  const skipped = new Set(Array.isArray(legacy.skippedChunkIds) ? legacy.skippedChunkIds.filter((id): id is string => typeof id === "string") : []);
  return session.chunks.reduce((current, chunk) => {
    if (completed.has(chunk.id)) return setChunkPlacementState(current, chunk.id, "placed", { placedAt: Date.now() });
    if (skipped.has(chunk.id)) return setChunkPlacementState(current, chunk.id, "skipped");
    return current;
  }, session);
}

function normalizeStoredState(candidate: LegacyStoredState): StoredState {
  const article = candidate.article;
  const storedSession = isLayoutSession(candidate.layoutSession) && candidate.layoutSession.articleId === article?.id
    ? candidate.layoutSession
    : undefined;
  const layoutSession = article
    ? syncLayoutSession(article, storedSession ?? legacyPlacementSession(article, candidate.task))
    : null;
  return {
    schemaVersion: 3,
    ...(article ? { article } : {}),
    layoutSession,
    selectors: candidate.selectors ?? DEFAULT_FOCUSSEND_SELECTORS,
    stylePreset: normalizeStylePreset(candidate.stylePreset),
    logs: Array.isArray(candidate.logs) ? candidate.logs : [],
  };
}

let memoryState: StoredState = createDefaultState();
let storageWriteQueue: Promise<void> = Promise.resolve();

async function loadStoredStateImmediate(): Promise<StoredState> {
  if (!hasChromeStorage()) {
    memoryState = normalizeStoredState(memoryState);
    return structuredClone(memoryState);
  }
  const result = await chrome.storage.local.get(STORAGE_KEY) as Record<string, unknown>;
  const stored = result[STORAGE_KEY];
  if (!stored || typeof stored !== "object") return createDefaultState();
  const state = normalizeStoredState(stored as LegacyStoredState);
  memoryState = state;
  if ((stored as { schemaVersion?: unknown }).schemaVersion !== 3) {
    await chrome.storage.local.set({ [STORAGE_KEY]: state });
  }
  return structuredClone(state);
}

async function saveStoredStateImmediate(state: StoredState): Promise<void> {
  memoryState = structuredClone(state);
  if (hasChromeStorage()) await chrome.storage.local.set({ [STORAGE_KEY]: memoryState });
}

export function loadStoredState(): Promise<StoredState> {
  return loadStoredStateImmediate();
}

function enqueueStorageWrite<T>(operation: () => Promise<T>): Promise<T> {
  const queued = storageWriteQueue.then(operation);
  storageWriteQueue = queued.then(() => undefined, () => undefined);
  return queued;
}

export function saveStoredState(state: StoredState): Promise<void> {
  const snapshot = structuredClone(state);
  return enqueueStorageWrite(() => saveStoredStateImmediate(snapshot));
}

export async function updateStoredState(
  update: Partial<StoredState> | ((state: StoredState) => StoredState),
): Promise<StoredState> {
  return enqueueStorageWrite(async () => {
    const state = await loadStoredStateImmediate();
    const next = typeof update === "function" ? update(state) : { ...state, ...update };
    await saveStoredStateImmediate(next);
    return next;
  });
}

export async function saveArticle(article: ParsedArticle): Promise<StoredState> {
  return updateStoredState((state) => ({
    ...state,
    article,
    layoutSession: syncLayoutSession(article, state.layoutSession),
  }));
}

export async function appendLogs(entries: LogEntry[]): Promise<StoredState> {
  return updateStoredState((state) => ({ ...state, logs: [...state.logs, ...entries].slice(-200) }));
}

export async function clearLogs(): Promise<StoredState> {
  return updateStoredState((state) => ({ ...state, logs: [] }));
}

export async function resetStoredStateForTests(): Promise<void> {
  storageWriteQueue = Promise.resolve();
  memoryState = createDefaultState();
}
