/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { AssistantApp } from "../src/sidepanel/App";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../src/config/emailStylePreset";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { createLayoutSession, selectChunk } from "../src/focussend/layoutSession";
import type { BatchImageDownloadReport, ParsedArticle, StoredState } from "../src/shared/types";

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
    expect(workspace).not.toContain("已放置");
    expect(workspace).not.toContain("放置中");
    expect(workspace).not.toContain("填充当前模板");
    expect(workspace).not.toContain("选择填充起始区域");
    expect(workspace).not.toContain("自动复制");
  });

  it("renders manual image details without placement-state controls", () => {
    const source = article([{ id: "image-1", type: "image", text: "", src: "https://example.com/image.png", enabled: true }]);
    const workspace = (appWithState(source) as unknown as { renderTaskWorkspace: (article: ParsedArticle, focussend: boolean) => string }).renderTaskWorkspace(source, true);
    expect(workspace).toContain("复制 URL");
    expect(workspace).toContain("下载图片");
    expect(workspace).not.toContain("标记为已放置");
    expect(workspace).not.toContain("标记跳过");
  });

  it("renders one-click download for all collected article images", () => {
    const source = article([]);
    source.images = [{ id: "image-1", index: 1, src: "https://example.com/image.png", alt: "图片", caption: "", previousText: "", nextText: "", handled: false, filename: "01-image.png" }];
    const app = appWithState();
    const downloadCard = (app as unknown as { renderImageDownloadCard: (article: ParsedArticle) => string }).renderImageDownloadCard(source);
    const imageDetails = (app as unknown as { renderImages: (article: ParsedArticle) => string }).renderImages(source);
    expect(downloadCard).toContain("一键下载全部图片");
    expect(downloadCard).toContain('id="download-all-images"');
    expect(imageDetails).not.toContain('id="download-all-images"');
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

  it("keeps the side panel scroll when a Focussend text target is picked", async () => {
    const source = article([{ id: "text-1", type: "paragraph", text: "正文", enabled: true }]);
    const app = appWithState(source);
    const state = (app as unknown as { state: StoredState }).state;
    Object.assign(app as unknown as Record<string, unknown>, {
      state: { ...state, article: source },
      currentTab: { id: 7 },
      activeUrl: "https://main.focussend.com/",
      health: { expectedContext: "focussend", connected: true, frames: [] },
      pickingTextTarget: true,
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

      await (app as unknown as { handleTextTargetPicked: (target: { targetId: string; previewText: string; editorKind: "focussend-froala"; editableOrdinal: number }) => Promise<void> }).handleTextTargetPicked({ targetId: "target-1", previewText: "目标区域", editorKind: "focussend-froala", editableOrdinal: 0 });

      expect(root.querySelector(".chunk-list")).toBe(list);
      expect(root.querySelector<HTMLElement>(".chunk-list")?.scrollTop).toBe(160);
      expect(root.querySelector<HTMLDetailsElement>(".advanced-panel")?.open).toBe(true);
      expect(root.querySelector("#place-selected-chunk")).toBe(placeButton);
      expect(placeButton?.disabled).toBe(true);
    } finally {
      root.remove();
    }
  });

  it("re-enables the placement button when a placement flow releases its temporary lock", () => {
    const source = article([{ id: "text-1", type: "paragraph", text: "正文", enabled: true }]);
    const app = appWithState(source);
    const state = (app as unknown as { state: StoredState }).state;
    Object.assign(app as unknown as Record<string, unknown>, {
      state: { ...state, article: source },
      activeUrl: "https://main.focussend.com/",
      health: { expectedContext: "focussend", connected: true, frames: [] },
      targetLocked: true,
      placementChunkId: "text-chunk-1",
    });
    const root = (app as unknown as { root: HTMLElement }).root;
    document.body.append(root);
    try {
      (app as unknown as { render: () => void }).render();
      const placeButton = root.querySelector<HTMLButtonElement>("#place-selected-chunk");
      expect(placeButton?.disabled).toBe(true);

      Object.assign(app as unknown as Record<string, unknown>, { targetLocked: false, placementChunkId: null, pickingTextTarget: false });
      (app as unknown as { updatePlacementWorkspace: () => void }).updatePlacementWorkspace();

      expect(root.querySelector("#place-selected-chunk")).toBe(placeButton);
      expect(placeButton?.disabled).toBe(false);
      expect(placeButton?.textContent).toBe("放置到 Focussend");
    } finally {
      root.remove();
    }
  });

  it("keeps the side panel scroll and details state when route logs update", () => {
    const source = article([{ id: "text-1", type: "paragraph", text: "正文", enabled: true }]);
    const app = appWithState(source);
    const state = (app as unknown as { state: StoredState }).state;
    Object.assign(app as unknown as Record<string, unknown>, {
      state: { ...state, article: source, logs: [{ id: "route-log", level: "DEBUG", message: "[PICKER_START]", createdAt: "2026-08-24T00:00:00.000Z" }] },
      activeUrl: "https://main.focussend.com/",
      health: { expectedContext: "focussend", connected: true, frames: [] },
      routeInspector: { pickerSessionId: "picker-1", targetId: null, selectedFrom: null, writeRoutedTo: null, result: "PENDING" },
    });
    const root = (app as unknown as { root: HTMLElement }).root;
    document.body.append(root);
    try {
      (app as unknown as { render: () => void }).render();
      const list = root.querySelector<HTMLElement>(".chunk-list");
      const details = root.querySelector<HTMLDetailsElement>(".advanced-panel");
      expect(list).toBeTruthy();
      expect(details).toBeTruthy();
      list!.scrollTop = 160;
      details!.open = true;

      (app as unknown as { updateRuntimeDiagnostics: () => void }).updateRuntimeDiagnostics();

      expect(root.querySelector(".chunk-list")).toBe(list);
      expect(root.querySelector<HTMLElement>(".chunk-list")?.scrollTop).toBe(160);
      expect(root.querySelector<HTMLDetailsElement>(".advanced-panel")?.open).toBe(true);
      expect(root.querySelector("#frame-route-inspector")?.textContent).toContain("picker-1");
      expect(root.querySelector("#logs-content")?.textContent).toContain("[PICKER_START]");
    } finally {
      root.remove();
    }
  });

  it("accepts a direct placement result and rejects the obsolete wrapper shape", () => {
    const app = appWithState();
    const result = {
      chunkId: "text-chunk-1",
      success: true,
      textPersisted: true,
      richTextStatus: "full" as const,
      warnings: [],
      persist1s: true,
      noCrossWrite: true,
      strategy: "FroalaWriteStrategy",
    };
    const isTextPlacementResult = (app as unknown as { isTextPlacementResult: (value: unknown) => boolean }).isTextPlacementResult;
    expect(isTextPlacementResult.call(app, result)).toBe(true);
    expect(isTextPlacementResult.call(app, { accepted: true, placement: result })).toBe(false);
  });

  it("keeps a successful write current when the same Focussend tab changes SPA URL", async () => {
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: { tabs: { query: async () => [{ id: 7, url: "https://main.focussend.com/editor?draft=2" }] } },
    });
    try {
      const app = appWithState();
      const generation = (app as unknown as { tabOperationGeneration: { next: () => number } }).tabOperationGeneration.next();
      const isCurrentTabIdentity = (app as unknown as { isCurrentTabIdentity: (tabId: number, pageUrl: string, operation: number, allowFocussendUrlChange: boolean) => Promise<boolean> }).isCurrentTabIdentity;
      expect(await isCurrentTabIdentity.call(app, 7, "https://main.focussend.com/editor?draft=1", generation, true)).toBe(true);
      expect(await isCurrentTabIdentity.call(app, 7, "https://main.focussend.com/editor?draft=1", generation, false)).toBe(false);
    } finally {
      Reflect.deleteProperty(globalThis, "chrome");
    }
  });

  it("runs the visible refresh action and reports a completed connection check", async () => {
    const app = appWithState();
    let refreshCalls = 0;
    Object.assign(app as unknown as Record<string, unknown>, {
      refresh: async () => { refreshCalls += 1; },
    });
    const root = (app as unknown as { root: HTMLElement }).root;
    document.body.append(root);
    try {
      (app as unknown as { render: () => void }).render();
      (root.querySelector("#refresh") as HTMLButtonElement).click();
      await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
      expect(refreshCalls).toBe(1);
      expect(root.querySelector("#app-feedback")?.textContent).toContain("已重新检测当前页面的连接和 Frame 状态");
      expect((root.querySelector("#refresh") as HTMLButtonElement).disabled).toBe(false);
    } finally {
      root.remove();
    }
  });
});

describe("side panel import and download feedback", () => {
  it("opens one shared file input from both import buttons in the empty state", () => {
    const root = document.createElement("div");
    const app = new AssistantApp(root);
    (app as unknown as { render: () => void }).render();
    const inputs = root.querySelectorAll<HTMLInputElement>("input[type=file]");
    expect(inputs).toHaveLength(1);
    const click = vi.spyOn(inputs[0]!, "click").mockImplementation(() => undefined);
    const buttons = [...root.querySelectorAll("button")].filter((button) => button.textContent?.includes("导入"));
    expect(buttons).toHaveLength(2);
    for (const button of buttons) button.click();
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("reports confirmed downloads instead of started tasks", () => {
    const app = appWithState() as unknown as { downloadFeedback: (report: BatchImageDownloadReport) => { message: string } };
    const { message } = app.downloadFeedback({
      total: 2, started: 2, warnings: [],
      succeeded: [{ imageId: "one", filename: "01.jpg", downloadId: 1 }],
      failed: [{ filename: "02.jpg", message: "interrupted" }],
    });
    expect(message).toContain("下载完成：1 张");
    expect(message).toContain("02.jpg：interrupted");
  });
});
