import { groupBlocksIntoModuleChunks } from "./moduleChunker";
import type { ChunkPlacementState, ChunkPlacementStatus, LayoutSession, ModuleChunk, ParsedArticle } from "../shared/types";

const PLACEMENT_STATUSES: ChunkPlacementStatus[] = ["unplaced", "placing", "placed", "skipped", "error"];

function isPlacementStatus(value: unknown): value is ChunkPlacementStatus {
  return typeof value === "string" && PLACEMENT_STATUSES.includes(value as ChunkPlacementStatus);
}

function createChunkStates(chunks: ModuleChunk[], previous?: Record<string, ChunkPlacementState>): Record<string, ChunkPlacementState> {
  return Object.fromEntries(chunks.map((chunk) => {
    const existing = previous?.[chunk.id];
    const state = existing && existing.chunkId === chunk.id && isPlacementStatus(existing.status)
      ? { ...existing }
      : { chunkId: chunk.id, status: "unplaced" as const };
    return [chunk.id, state];
  }));
}

export function createLayoutSession(article: ParsedArticle): LayoutSession {
  const chunks = groupBlocksIntoModuleChunks(article.blocks);
  return {
    articleId: article.id,
    chunks,
    selectedChunkId: null,
    chunkStates: createChunkStates(chunks),
  };
}

/** Rebuilds chunks after collection or editing while retaining states by stable chunk id. */
export function syncLayoutSession(article: ParsedArticle, existing?: LayoutSession | null): LayoutSession {
  const chunks = groupBlocksIntoModuleChunks(article.blocks);
  const sameArticle = existing?.articleId === article.id;
  const chunkStates = createChunkStates(chunks, sameArticle ? existing?.chunkStates : undefined);
  const selectedChunkId = sameArticle && existing?.selectedChunkId && chunkStates[existing.selectedChunkId]
    ? existing.selectedChunkId
    : null;
  return { articleId: article.id, chunks, selectedChunkId, chunkStates };
}

export function selectChunk(session: LayoutSession, chunkId: string | null): LayoutSession {
  if (chunkId !== null && !session.chunkStates[chunkId]) return session;
  return { ...session, selectedChunkId: chunkId };
}

export function setChunkPlacementState(
  session: LayoutSession,
  chunkId: string,
  status: ChunkPlacementStatus,
  details: { lastError?: string; placedAt?: number } = {},
): LayoutSession {
  const current = session.chunkStates[chunkId];
  if (!current) return session;
  const nextState: ChunkPlacementState = {
    chunkId,
    status,
    ...(status === "placed" ? { placedAt: details.placedAt ?? Date.now() } : current.placedAt ? { placedAt: current.placedAt } : {}),
    ...(status === "error" && details.lastError ? { lastError: details.lastError } : {}),
  };
  return { ...session, chunkStates: { ...session.chunkStates, [chunkId]: nextState } };
}

export function getChunk(session: LayoutSession, chunkId: string | null): ModuleChunk | null {
  return session.chunks.find((chunk) => chunk.id === chunkId) ?? null;
}

export function getChunkState(session: LayoutSession, chunkId: string): ChunkPlacementState {
  return session.chunkStates[chunkId] ?? { chunkId, status: "unplaced" };
}
