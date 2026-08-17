/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { AssistantApp } from "../src/sidepanel/App";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../src/config/emailStylePreset";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { createLayoutSession, selectChunk } from "../src/focussend/layoutSession";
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

  it("renders ordered text modules with rich and plain copy actions", () => {
    const source = article([
      { id: "normal", type: "paragraph", text: "正文", textAlignment: "normal", enabled: true },
      { id: "centered", type: "paragraph", text: "居中", textAlignment: "centered", enabled: true },
      { id: "normal-2", type: "paragraph", text: "正文 2", textAlignment: "normal", enabled: true },
    ]);
    const app = appWithState(source);
    const state = (app as unknown as { state: StoredState }).state;
    state.article = source;
    const html = (app as unknown as { renderTextCollection: (article: ParsedArticle) => string }).renderTextCollection(source);
    expect(html).toContain("发现 3 个文字模块");
    expect(html).toContain("模块 1");
    expect(html).toContain("普通文字 · 共 1 段");
    expect(html).toContain("居中文字 · 共 1 段");
    expect(html.match(/data-text-module-action="rich"/g)).toHaveLength(3);
    expect(html.match(/data-text-module-action="plain"/g)).toHaveLength(3);
  });

  it("does not expose the removed auto-fill workflow", () => {
    const advanced = (appWithState() as unknown as { renderAdvancedSettings: (article: ParsedArticle | undefined, qd: boolean, focussend: boolean) => string }).renderAdvancedSettings(undefined, false, true);
    expect(advanced).not.toContain("自动复制模块");
    expect(advanced).not.toContain("实验性自动填充");
  });
});
