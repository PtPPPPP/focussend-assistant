/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { AssistantApp } from "../src/sidepanel/App";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../src/config/emailStylePreset";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { createLayoutSession, selectChunk, setChunkPlacementState } from "../src/focussend/layoutSession";
import type { ParsedArticle, StoredState } from "../src/shared/types";

function article(blocks: ParsedArticle["blocks"]): ParsedArticle {
  return { version: 1, id: "ux-article", title: "UX article", publishedAt: "", url: "https://example.com", collectedAt: new Date().toISOString(), blocks, images: [] };
}

function appWithState(articleForSession?: ParsedArticle): AssistantApp {
  const app = new AssistantApp(document.createElement("div"));
  const state: StoredState = {
    schemaVersion: 3,
    layoutSession: articleForSession ? createLayoutSession(articleForSession) : null,
    selectors: DEFAULT_FOCUSSEND_SELECTORS,
    stylePreset: DEFAULT_EMAIL_STYLE_PRESET,
    logs: [],
  };
  if (articleForSession && state.layoutSession) state.layoutSession = selectChunk(state.layoutSession, state.layoutSession.chunks[0]!.id);
  Object.assign(app as unknown as Record<string, unknown>, { state });
  return app;
}

describe("free layout UX", () => {
  it("shows all content chunks and a direct placement action", () => {
    const source = article([{ id: "text-1", type: "paragraph", text: "正文", enabled: true }]);
    const workspace = (appWithState(source) as unknown as { renderTaskWorkspace: (article: ParsedArticle, focussend: boolean) => string }).renderTaskWorkspace(source, true);
    expect(workspace).toContain("放置到 Focussend");
    expect(workspace).toContain("未放置");
    expect(workspace).not.toContain("填充当前模板");
    expect(workspace).not.toContain("选择填充起始区域");
    expect(workspace).not.toContain("自动复制");
  });

  it("renders manual image handling without blocking text chunks", () => {
    const source = article([{ id: "image-1", type: "image", text: "", src: "https://example.com/image.png", enabled: true }]);
    const workspace = (appWithState(source) as unknown as { renderTaskWorkspace: (article: ParsedArticle, focussend: boolean) => string }).renderTaskWorkspace(source, true);
    expect(workspace).toContain("标记为已放置");
    expect(workspace).toContain("标记跳过");
    expect(workspace).not.toContain("等待插图");
  });

  it("renders one-click download for all collected article images", () => {
    const source = article([]);
    source.images = [{ id: "image-1", index: 1, src: "https://example.com/image.png", alt: "图片", caption: "", previousText: "", nextText: "", handled: false, filename: "01-image.png" }];
    const images = (appWithState() as unknown as { renderImages: (article: ParsedArticle) => string }).renderImages(source);
    expect(images).toContain("一键下载全部图片");
    expect(images).toContain('id="download-all-images"');
  });

  it("does not expose the removed auto-fill workflow", () => {
    const advanced = (appWithState() as unknown as { renderAdvancedSettings: (article: ParsedArticle | undefined, qd: boolean, focussend: boolean) => string }).renderAdvancedSettings(undefined, false, true);
    expect(advanced).not.toContain("自动复制模块");
    expect(advanced).not.toContain("实验性自动填充");
  });

  it("keeps chunk-list identity, scroll position and details state when selecting a chunk", async () => {
    const source = article([
      { id: "normal-1", type: "paragraph", text: "普通文字", textAlignment: "normal", enabled: true },
      { id: "center-1", type: "paragraph", text: "居中文字", textAlignment: "centered", paragraphStyle: "text-align:center", enabled: true },
    ]);
    const app = appWithState(source);
    Object.assign(app as unknown as Record<string, unknown>, {
      state: { ...(app as unknown as { state: StoredState }).state, article: source },
    });
    Object.assign(app as unknown as Record<string, unknown>, {
      activeUrl: "https://main.focussend.com/",
      health: { expectedContext: "focussend", connected: true, frames: [] },
    });
    const root = (app as unknown as { root: HTMLElement }).root;
    (app as unknown as { render: () => void }).render();
    const list = root.querySelector<HTMLElement>(".chunk-list");
    const details = root.querySelector<HTMLDetailsElement>(".advanced-panel");
    const cards = [...root.querySelectorAll<HTMLElement>("[data-chunk-select]")];
    expect(list).toBeTruthy();
    expect(details).toBeTruthy();
    expect(cards).toHaveLength(2);
    list!.scrollTop = 160;
    details!.open = true;

    await (app as unknown as { selectChunk: (chunkId: string) => Promise<void> }).selectChunk(cards[1]!.dataset.chunkSelect!);

    expect(root.querySelector(".chunk-list")).toBe(list);
    expect(root.querySelector<HTMLElement>(".chunk-list")?.scrollTop).toBe(160);
    expect(root.querySelector<HTMLDetailsElement>(".advanced-panel")?.open).toBe(true);
    expect(cards[0]?.classList.contains("is-selected")).toBe(false);
    expect(cards[1]?.classList.contains("is-selected")).toBe(true);
    expect(cards[1]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the side panel scroll and focused placement button when picker mode starts", () => {
    const source = article([{ id: "text-1", type: "paragraph", text: "正文", enabled: true }]);
    const app = appWithState(source);
    const state = (app as unknown as { state: StoredState }).state;
    Object.assign(app as unknown as Record<string, unknown>, {
      state: { ...state, article: source },
      activeUrl: "https://main.focussend.com/",
      health: { expectedContext: "focussend", connected: true, frames: [] },
    });
    const root = (app as unknown as { root: HTMLElement }).root;
    document.body.append(root);
    try {
      (app as unknown as { render: () => void }).render();
      const list = root.querySelector<HTMLElement>(".chunk-list");
      const details = root.querySelector<HTMLDetailsElement>(".advanced-panel");
      const placeButton = root.querySelector<HTMLButtonElement>("#place-selected-chunk");
      expect(list).toBeTruthy();
      expect(details).toBeTruthy();
      expect(placeButton).toBeTruthy();
      list!.scrollTop = 160;
      details!.open = true;
      placeButton!.focus();

      const nextState = (app as unknown as { state: StoredState }).state;
      nextState.layoutSession = setChunkPlacementState(nextState.layoutSession!, nextState.layoutSession!.selectedChunkId!, "placing");
      Object.assign(app as unknown as Record<string, unknown>, { pickingTextTarget: true });
      (app as unknown as { updatePlacementWorkspace: () => void }).updatePlacementWorkspace();

      expect(root.querySelector(".chunk-list")).toBe(list);
      expect(root.querySelector<HTMLElement>(".chunk-list")?.scrollTop).toBe(160);
      expect(root.querySelector<HTMLDetailsElement>(".advanced-panel")?.open).toBe(true);
      expect(root.querySelector("#place-selected-chunk")).toBe(placeButton);
      expect(document.activeElement).toBe(placeButton);
      expect(placeButton?.disabled).toBe(false);
      expect(placeButton?.textContent).toBe("正在选择位置…");
      expect(root.querySelector("#placement-notices")?.textContent).toContain("正在为所选内容块选择 Focussend 位置");
    } finally {
      root.remove();
    }
  });
});
