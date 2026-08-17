import { describe, expect, it } from "vitest";
import { createLayoutSession, getChunkState, selectChunk, setChunkPlacementState } from "../src/focussend/layoutSession";
import type { ParsedArticle } from "../src/shared/types";

function article(): ParsedArticle {
  return {
    version: 1,
    id: "free-layout-article",
    title: "Free layout article",
    publishedAt: "",
    url: "https://www.qd-china.com/zh/news/detail/1",
    collectedAt: new Date().toISOString(),
    blocks: [
      { id: "text-1", type: "paragraph", text: "第一段", enabled: true },
      { id: "image-1", type: "image", text: "", src: "https://example.com/1.png", enabled: true },
      { id: "text-2", type: "paragraph", text: "第二段", enabled: true },
      { id: "image-2", type: "image", text: "", src: "https://example.com/2.png", enabled: true },
    ],
    images: [],
  };
}

describe("LayoutSession", () => {
  it("does not require a cursor and can select the last chunk first", () => {
    const session = createLayoutSession(article());
    const last = session.chunks.at(-1);
    expect(last).toBeDefined();
    expect(session).not.toHaveProperty("currentIndex");
    expect(selectChunk(session, last!.id).selectedChunkId).toBe(last!.id);
  });

  it("supports arbitrary order 3 → 1 → 4 → 2", () => {
    let session = createLayoutSession(article());
    const ids = session.chunks.map((chunk) => chunk.id);
    for (const id of [ids[2], ids[0], ids[3], ids[1]]) session = setChunkPlacementState(session, id!, "placed");
    expect(ids.every((id) => getChunkState(session, id).status === "placed")).toBe(true);
  });

  it("allows a placed chunk to be placed again", () => {
    let session = createLayoutSession(article());
    const id = session.chunks[0]!.id;
    session = setChunkPlacementState(session, id, "placed", { placedAt: 1 });
    session = setChunkPlacementState(session, id, "placing");
    session = setChunkPlacementState(session, id, "placed", { placedAt: 2 });
    expect(getChunkState(session, id)).toMatchObject({ status: "placed", placedAt: 2 });
  });

  it("lets text placement continue while an image is skipped or unplaced", () => {
    let session = createLayoutSession(article());
    const imageId = session.chunks[1]!.id;
    const textId = session.chunks[2]!.id;
    session = setChunkPlacementState(session, imageId, "unplaced");
    session = setChunkPlacementState(session, textId, "placed");
    expect(getChunkState(session, imageId).status).toBe("unplaced");
    expect(getChunkState(session, textId).status).toBe("placed");
  });

  it("keeps selectedChunkId as a UI choice only", () => {
    const session = createLayoutSession(article());
    const selected = selectChunk(session, session.chunks[1]!.id);
    expect(selected.chunks).toEqual(session.chunks);
    expect(Object.keys(selected.chunkStates)).toEqual(Object.keys(session.chunkStates));
    expect(selected.selectedChunkId).toBe(session.chunks[1]!.id);
  });

  it("does not auto-select the next chunk after placement", () => {
    let session = createLayoutSession(article());
    const firstId = session.chunks[0]!.id;
    session = selectChunk(session, firstId);
    session = setChunkPlacementState(session, firstId, "placed");
    session = selectChunk(session, null);
    expect(session.selectedChunkId).toBeNull();
    expect(session.selectedChunkId).not.toBe(session.chunks[1]!.id);
  });
});
