import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLayoutSession, setChunkPlacementState } from "../src/focussend/layoutSession";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../src/config/emailStylePreset";
import { appendLogs, loadStoredState, resetStoredStateForTests, saveArticle, saveStoredState } from "../src/shared/storage";
import type { ParsedArticle } from "../src/shared/types";

const STORAGE_KEY = "focussend-assistant-state";
let storage: Record<string, unknown> = {};

function article(): ParsedArticle {
  return {
    version: 1,
    id: "article",
    title: "文章",
    publishedAt: "",
    url: "https://example.com",
    collectedAt: new Date().toISOString(),
    blocks: [
      { id: "text-1", type: "paragraph", text: "第一段", enabled: true },
      { id: "image-1", type: "image", text: "", src: "https://example.com/1.png", enabled: true },
      { id: "text-2", type: "paragraph", text: "第二段", enabled: true },
    ],
    images: [],
  };
}

beforeEach(() => {
  storage = {};
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: { storage: { local: {
    get: async (key: string) => ({ [key]: storage[key] }),
    set: async (value: Record<string, unknown>) => { storage = { ...storage, ...value }; },
  } } } });
});

afterEach(() => { Reflect.deleteProperty(globalThis, "chrome"); });

describe("LayoutSession storage", () => {
  it("persists article, chunk states and UI selection without a target or cursor", async () => {
    await resetStoredStateForTests();
    const saved = await saveArticle(article());
    let session = createLayoutSession(article());
    session = setChunkPlacementState(session, "text-chunk-1", "placed", { placedAt: 123 });
    session.selectedChunkId = "text-chunk-1";
    await saveStoredState({ ...saved, article: article(), layoutSession: session });
    const restored = await loadStoredState();
    expect(restored.schemaVersion).toBe(3);
    expect(restored.layoutSession?.chunkStates["text-chunk-1"]).toMatchObject({ status: "placed", placedAt: 123 });
    expect(restored.layoutSession?.selectedChunkId).toBe("text-chunk-1");
    expect(restored).not.toHaveProperty("currentIndex");
    expect(restored).not.toHaveProperty("targetId");
  });

  it("migrates legacy completed and skipped chunks to placed and skipped", async () => {
    const source = article();
    storage[STORAGE_KEY] = {
      schemaVersion: 2,
      article: source,
      task: {
        articleId: source.id,
        currentBlockIndex: 2,
        totalBlocks: 3,
        completedChunkIds: ["text-chunk-1"],
        skippedChunkIds: ["image-chunk-2"],
      },
      logs: [],
    };
    const restored = await loadStoredState();
    expect(restored.schemaVersion).toBe(3);
    expect(restored.layoutSession?.chunkStates["text-chunk-1"]?.status).toBe("placed");
    expect(restored.layoutSession?.chunkStates["image-chunk-2"]?.status).toBe("skipped");
    expect(JSON.stringify(restored)).not.toContain("currentBlockIndex");
    expect(storage[STORAGE_KEY]).toMatchObject({ schemaVersion: 3 });
  });

  it("serializes concurrent state updates instead of losing the earlier log", async () => {
    await resetStoredStateForTests();
    await Promise.all([
      appendLogs([{ id: "log-a", level: "INFO", message: "A", createdAt: new Date().toISOString() }]),
      appendLogs([{ id: "log-b", level: "INFO", message: "B", createdAt: new Date().toISOString() }]),
    ]);
    const restored = await loadStoredState();
    expect(restored.logs.map((entry) => entry.id)).toEqual(["log-a", "log-b"]);
  });

  it("updates only title and body font sizes when loading an older stored preset", async () => {
    storage[STORAGE_KEY] = {
      schemaVersion: 3,
      stylePreset: {
        ...DEFAULT_EMAIL_STYLE_PRESET,
        title: { ...DEFAULT_EMAIL_STYLE_PRESET.title, fontSize: "28px", color: "#112233" },
        text: { ...DEFAULT_EMAIL_STYLE_PRESET.text, fontSize: "16px", lineHeight: "2" },
      },
    };
    const restored = await loadStoredState();
    expect(restored.stylePreset.title).toEqual({ ...DEFAULT_EMAIL_STYLE_PRESET.title, fontSize: "24px", color: "#112233" });
    expect(restored.stylePreset.text).toEqual({ ...DEFAULT_EMAIL_STYLE_PRESET.text, fontSize: "12px", lineHeight: "2" });
    expect(restored.stylePreset.heading).toEqual(DEFAULT_EMAIL_STYLE_PRESET.heading);
    expect(restored.stylePreset.caption).toEqual(DEFAULT_EMAIL_STYLE_PRESET.caption);
  });
});
