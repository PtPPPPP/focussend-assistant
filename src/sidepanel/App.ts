import { addSelector, DEFAULT_FOCUSSEND_SELECTORS } from "../config/focussendSelectors";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../config/emailStylePreset";
import { downloadImages, getActiveTab, getFrameInjectionDiagnostics, getFrameRouteInspector, pingContentScript, placeTextChunk, runRoutedFroalaTest, runRoutedSmokeTest, sendToTab, setTextTargetPicker } from "../shared/messaging";
import { clearLogs, loadStoredState, saveArticle, saveStoredState } from "../shared/storage";
import { buildImageDownloadPlan } from "../shared/imageDownloads";
import { logger } from "../shared/logger";
import { getChunk, getChunkState, selectChunk, setChunkPlacementState, syncLayoutSession } from "../focussend/layoutSession";
import type { ArticleBlock, ChunkPlacementStatus, ContentScriptPing, ExactWriteTargetInfo, ExactWriteTargetPickFailure, FrameInjectionDiagnostic, FrameRouteInspector, LayoutSession, ModuleChunk, ParsedArticle, RuntimeResponse, RuntimeEvent, SelectorPick, StoredState, TextPlacementResult } from "../shared/types";
import type { AppError } from "../shared/errors";
import { groupBlocksIntoModuleChunks, moduleChunkStats } from "../focussend/moduleChunker";
import { isFocussendUrl, isQdChinaNewsDetailUrl } from "../shared/pageSupport";
import { GenerationGate } from "../shared/generation";

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] ?? character);
}

function safeHttpUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function isQdPage(url: string): boolean {
  return isQdChinaNewsDetailUrl(url);
}

function isFocussendPage(url: string): boolean {
  return isFocussendUrl(url);
}

type ChunkFilter = "all" | "unplaced" | "placed" | "text" | "image";

interface ContentScriptHealth {
  expectedContext: "qd-china" | "focussend";
  connected: boolean;
  ping?: ContentScriptPing;
  frames: FrameInjectionDiagnostic[];
}

type FeedbackKind = "success" | "warning" | "error";

interface Feedback {
  kind: FeedbackKind;
  message: string;
}

export class AssistantApp {
  private readonly root: HTMLElement;
  private state: StoredState = {
    schemaVersion: 3,
    layoutSession: null,
    selectors: DEFAULT_FOCUSSEND_SELECTORS,
    stylePreset: DEFAULT_EMAIL_STYLE_PRESET,
    logs: [],
  };
  private currentTab: chrome.tabs.Tab | null = null;
  private activeUrl = "";
  private pickingRichTextTarget = false;
  private pickingTextTarget = false;
  private textTarget: ExactWriteTargetInfo | null = null;
  private richTextTarget: ExactWriteTargetInfo | null = null;
  private pendingTextTarget: ExactWriteTargetPickFailure | null = null;
  private testingTargetLocation = false;
  private targetTestOutput: unknown = null;
  private targetLocked = false;
  private health: ContentScriptHealth | null = null;
  private pickerSessionId: string | null = null;
  private smokeTestPending = false;
  private placementChunkId: string | null = null;
  private chunkFilter: ChunkFilter = "all";
  private routeInspector: FrameRouteInspector | null = null;
  private frameRouteLogQueue: Promise<void> = Promise.resolve();
  private batchImageDownloadPending = false;
  private batchImageDownloadStatus: string | null = null;
  private textCopyStatus: string | null = null;
  private feedback: Feedback | null = null;
  private refreshing = false;
  private mounted = false;
  private readonly refreshGeneration = new GenerationGate();
  private readonly tabOperationGeneration = new GenerationGate();

  constructor(root: HTMLElement) { this.root = root; }

  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    void this.refresh();
    chrome.runtime.onMessage.addListener((message: unknown) => {
      if (!message || typeof message !== "object") return;
      const candidate = message as RuntimeEvent | { type?: unknown; data?: unknown };
      if (candidate.type === "SELECTOR_PICKED" && this.isSelectorPick(candidate.data)) void this.handlePickedElement(candidate.data);
      if (candidate.type === "TEXT_TARGET_PICKED" && this.isExactWriteTarget(candidate.data) && "pickerSessionId" in candidate && candidate.pickerSessionId === this.pickerSessionId) void this.handleTextTargetPicked(candidate.data);
      if (candidate.type === "TEXT_TARGET_PICK_FAILED" && this.isTargetPickFailure(candidate.data)) {
        void this.handleTextTargetPickFailure(candidate.data);
      }
      if (candidate.type === "TEXT_TARGET_INVALIDATED" && this.isTargetInvalidation(candidate.data) && (!candidate.data.targetId || this.textTarget?.targetId === candidate.data.targetId)) {
        this.clearTextTarget(false);
      }
      if (candidate.type === "FRAME_ROUTE_LOG" && "message" in candidate && typeof candidate.message === "string") {
        this.frameRouteLogQueue = this.frameRouteLogQueue.then(() => this.handleFrameRouteLog(candidate.message));
      }
    });
    chrome.tabs.onActivated.addListener(() => void this.refresh(true));
    chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
      if (tab.active && (changeInfo.url || changeInfo.status === "complete")) void this.refresh(true);
    });
  }

  private async refresh(invalidateTextTarget = false): Promise<void> {
    const generation = this.refreshGeneration.next();
    if (invalidateTextTarget) this.tabOperationGeneration.next();
    if (invalidateTextTarget) this.clearTextTarget(false);
    const state = await loadStoredState();
    if (!this.refreshGeneration.isCurrent(generation)) return;
    const currentTab = await getActiveTab();
    if (!this.refreshGeneration.isCurrent(generation)) return;
    const activeUrl = currentTab?.url ?? "";
    const health = await this.checkContentScriptHealth(currentTab, activeUrl);
    if (!this.refreshGeneration.isCurrent(generation)) return;
    const routeInspector = currentTab?.id ? await getFrameRouteInspector(currentTab.id) : null;
    if (!this.refreshGeneration.isCurrent(generation)) return;
    this.state = state;
    this.currentTab = currentTab;
    this.activeUrl = activeUrl;
    this.health = health;
    this.routeInspector = routeInspector;
    this.render();
  }

  private render(): void {
    const article = this.state.article;
    const qd = isQdPage(this.activeUrl);
    const focussend = isFocussendPage(this.activeUrl);
    this.root.innerHTML = `
      <header class="app-header">
        <div><p class="eyebrow">FOCUSSEND ASSISTANT</p><h1>Focussend 排版助手</h1></div>
        <button id="refresh" class="icon-button" title="重新检测当前页面" aria-label="重新检测当前页面" ${this.refreshing ? "disabled" : ""}>${this.refreshing ? "…" : "↻"}</button>
      </header>
      ${this.renderConnectionStatus(qd, focussend)}
      <div id="app-feedback">${this.renderFeedback()}</div>
      ${this.renderArticleHome(article, qd, focussend)}
      ${this.renderTaskWorkspace(article, focussend)}
      ${this.renderAdvancedSettings(article, qd, focussend)}
    `;
    this.bindEvents();
  }

  private renderFeedback(): string {
    if (!this.feedback) return "";
    return `<div class="feedback feedback-${this.feedback.kind}" role="status">${escapeHtml(this.feedback.message)}</div>`;
  }

  private setFeedback(feedback: Feedback): void {
    this.feedback = feedback;
    const container = this.root.querySelector<HTMLElement>("#app-feedback");
    if (container) container.innerHTML = this.renderFeedback();
    else this.render();
  }

  private updateRefreshButton(): void {
    const button = this.root.querySelector<HTMLButtonElement>("#refresh");
    if (!button) return;
    button.disabled = this.refreshing;
    button.textContent = this.refreshing ? "…" : "↻";
    button.title = this.refreshing ? "正在重新检测…" : "重新检测当前页面";
  }

  private async refreshFromButton(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    this.updateRefreshButton();
    try {
      await this.refresh();
      this.setFeedback({ kind: "success", message: "已重新检测当前页面的连接和 Frame 状态；网页本身没有重新加载。" });
    } catch (error) {
      this.setFeedback({ kind: "error", message: error instanceof Error ? `重新检测失败：${error.message}` : "重新检测失败，请重试。" });
    } finally {
      this.refreshing = false;
      this.updateRefreshButton();
    }
  }

  private renderConnectionStatus(qd: boolean, focussend: boolean): string {
    if (!qd && !focussend) return `<div class="notice notice-warn">请打开 QD China 文章页，或打开 Focussend 编辑器。</div>`;
    if (!this.health?.connected) return `<div class="notice notice-error"><strong>${focussend ? "无法连接 Focussend" : "页面尚未连接"}</strong><button id="retry-health" class="secondary">重新检测</button></div>`;
    return `<div class="connection-pill"><span class="connection-dot"></span>${focussend ? "Focussend 已连接" : "QD China 已连接"}</div>`;
  }

  private renderArticleHome(article: ParsedArticle | undefined, qd: boolean, _focussend: boolean): string {
    if (!article) return `<section class="card article-card article-empty"><div class="eyebrow">第一步</div><h2>先准备一篇文章</h2><p>${qd ? "从当前 QD China 文章页采集内容。" : "请先在 QD China 文章页采集内容。"}</p><div class="button-row"><button id="collect" ${qd ? "" : "disabled"}>采集文章</button><button id="import" class="secondary">导入文章 JSON</button><input id="file-input" type="file" accept="application/json" hidden /></div></section>`;
    const enabled = article.blocks.filter((block) => block.enabled);
    return `<section class="card article-card"><div class="article-card-head"><div><div class="eyebrow">文章</div><h2>${escapeHtml(article.title)}</h2></div><span class="success-mark">✓ 已采集</span></div>
      <p class="article-source">${escapeHtml(article.url)}</p><div class="summary-grid compact-summary"><div><strong>${enabled.filter((block) => block.type !== "image").length}</strong><small>文字块</small></div><div><strong>${article.images.length}</strong><small>图片</small></div><div><strong>${groupBlocksIntoModuleChunks(article.blocks).length}</strong><small>内容块</small></div></div>
      ${qd ? '<div class="button-row article-actions"><button id="recollect" class="secondary">重新采集</button></div>' : ""}</section>`;
  }

  private renderTaskWorkspace(article: ParsedArticle | undefined, focussend: boolean): string {
    if (!focussend) return article ? `<section class="card next-step-card"><h2>下一步</h2><p>打开 Focussend 邮件模板后，就可以选择内容块开始排版。</p></section>` : "";
    if (!article) return `<section class="card next-step-card"><h2>准备好后开始排版</h2><p>采集文章后，这里会显示文字和图片任务。</p></section>`;
    const session = this.sessionFor(article);
    const placedCount = session.chunks.filter((chunk) => getChunkState(session, chunk.id).status === "placed").length;
    const visibleChunks = session.chunks.filter((chunk) => this.matchesChunkFilter(chunk, getChunkState(session, chunk.id).status));
    const selected = getChunk(session, session.selectedChunkId);
    return `<section class="card task-card"><div class="section-title"><div><div class="eyebrow">自由排版</div><h2>选择内容块</h2></div><span>${placedCount}/${session.chunks.length} 已放置</span></div>
      <div class="progress"><div style="width:${session.chunks.length ? Math.round((placedCount / session.chunks.length) * 100) : 0}%"></div></div>
      <div class="chunk-filters">${this.renderChunkFilter("all", "全部")}${this.renderChunkFilter("unplaced", "未放置")}${this.renderChunkFilter("placed", "已放置")}${this.renderChunkFilter("text", "文字")}${this.renderChunkFilter("image", "图片")}</div>
      <div class="chunk-list">${visibleChunks.map((chunk) => this.renderChunkCard(chunk, session)).join("") || "<p class=\"empty\">当前筛选没有内容块。</p>"}</div>
      <div id="selected-chunk-panel">${selected ? this.renderSelectedChunk(selected, session) : `<p class="empty">点击上面的任意内容块查看详情。</p>`}</div>
      <div id="placement-notices">${this.renderPlacementNotices()}</div></section>`;
  }

  private renderPlacementNotices(): string {
    const pending = this.pendingTextTarget ? `<div class="notice notice-warn inline-notice">${escapeHtml(this.pendingTextTarget.message)}<button id="reselect-selected-text" class="secondary">重新选择</button></div>` : "";
    const lockNotice = this.targetLocked || this.pickingTextTarget ? `<div class="notice inline-notice">正在为所选内容块选择 Focussend 位置。<button id="cancel-placement" class="secondary">取消放置</button></div>` : "";
    return `${lockNotice}${pending}`;
  }

  private sessionFor(article: ParsedArticle): LayoutSession {
    return this.state.layoutSession?.articleId === article.id ? this.state.layoutSession : syncLayoutSession(article, this.state.layoutSession);
  }

  private matchesChunkFilter(chunk: ModuleChunk, status: ChunkPlacementStatus): boolean {
    if (this.chunkFilter === "all") return true;
    if (this.chunkFilter === "text") return chunk.type !== "image";
    if (this.chunkFilter === "image") return chunk.type === "image";
    return status === this.chunkFilter;
  }

  private renderChunkFilter(filter: ChunkFilter, label: string): string {
    return `<button class="filter-button ${this.chunkFilter === filter ? "is-active" : ""}" data-chunk-filter="${filter}">${label}</button>`;
  }

  private renderChunkCard(chunk: ModuleChunk, session: LayoutSession): string {
    const state = getChunkState(session, chunk.id);
    const label = chunk.type === "image" ? `图片 ${chunk.imageBlock.imageIndex ?? ""}` : chunk.type === "title" ? "标题" : chunk.alignment === "center" ? "居中文字" : "普通文字";
    const preview = chunk.type === "image" ? chunk.imageBlock.alt || chunk.imageBlock.caption || "图片内容" : chunk.text;
    const selected = session.selectedChunkId === chunk.id;
    return `<button class="chunk-card ${selected ? "is-selected" : ""}" data-chunk-select="${escapeHtml(chunk.id)}" aria-pressed="${selected}"><span class="chunk-card-icon">${chunk.type === "image" ? "▧" : "▤"}</span><span class="chunk-card-copy"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(preview.slice(0, 100))}</small></span><span class="chunk-status chunk-status-${state.status}">${this.chunkStatusLabel(state.status)}</span></button>`;
  }

  private renderSelectedChunk(chunk: ModuleChunk, session: LayoutSession): string {
    const state = getChunkState(session, chunk.id);
    if (chunk.type === "image") {
      const image = chunk.imageBlock;
      const source = safeHttpUrl(image.src ?? "");
      const context = [image.previousText, image.alt || image.caption, image.nextText].filter(Boolean).join(" → ");
      return `<div class="selected-chunk" data-selected-chunk-id="${escapeHtml(chunk.id)}"><div class="section-title"><h3>图片详情</h3><span data-selected-chunk-status class="chunk-status chunk-status-${state.status}">${this.chunkStatusLabel(state.status)}</span></div>${source ? `<img class="selected-image-preview" src="${escapeHtml(source)}" alt="${escapeHtml(image.alt || "图片预览")}" />` : ""}<p>${escapeHtml(context || "未提供图片说明")}</p><small>来源：${escapeHtml(source || image.src || "未提供 URL")}</small><div class="button-row"><button data-selected-image-action="copy">复制 URL</button><button data-selected-image-action="download" class="secondary">下载图片</button><button id="mark-selected-placed" class="secondary">标记为已放置</button><button id="skip-selected-chunk" class="text-button">标记跳过</button></div></div>`;
    }
    const paragraphCount = chunk.blocks.filter((block) => block.type === "paragraph").length;
    const headingCount = chunk.blocks.filter((block) => block.type === "heading").length;
    const boldCount = (chunk.html.match(/<(?:strong|b)\b/gi) ?? []).length;
    const linkCount = (chunk.html.match(/<a\b/gi) ?? []).length;
    const placeLabel = this.pickingTextTarget ? "正在选择位置…" : state.status === "placed" ? "再次放置" : "放置到 Focussend";
    return `<div class="selected-chunk" data-selected-chunk-id="${escapeHtml(chunk.id)}"><div class="section-title"><h3>${chunk.type === "title" ? "标题内容" : "文字内容"}</h3><span data-selected-chunk-status class="chunk-status chunk-status-${state.status}">${this.chunkStatusLabel(state.status)}</span></div><div class="selected-text-preview">${escapeHtml(chunk.text)}</div><p class="chunk-stats">${paragraphCount} 个段落 · ${headingCount} 个小标题 · ${boldCount} 个加粗 · ${linkCount} 个链接 · ${chunk.text.length} 个字符</p><div class="button-row"><button id="place-selected-chunk" data-placement-action="place" class="primary-action" ${this.health?.connected && !this.targetLocked ? "" : "disabled"}>${placeLabel}</button><button id="copy-selected-text" class="secondary">复制纯文本</button><button id="skip-selected-chunk" class="text-button">标记跳过</button></div></div>`;
  }

  private chunkStatusLabel(status: ChunkPlacementStatus): string {
    return ({ unplaced: "未放置", placing: "放置中", placed: "已放置", skipped: "已跳过", error: "需重试" } as Record<ChunkPlacementStatus, string>)[status];
  }

  private renderAdvancedSettings(article: ParsedArticle | undefined, qd: boolean, focussend: boolean): string {
    return `<details class="advanced-panel"><summary>高级设置与诊断</summary><div class="advanced-content">
      <section class="advanced-section"><h3>文章与数据</h3><div class="button-row"><button id="import" class="secondary">导入 JSON</button><button id="export" class="secondary" ${article ? "" : "disabled"}>导出 JSON</button><button id="debug-article" class="secondary" ${qd ? "" : "disabled"}>正文识别详情</button></div><input id="file-input" type="file" accept="application/json" hidden /><pre id="article-diagnostics" class="output" hidden></pre></section>
      <section class="advanced-section"><h3>开发与诊断</h3><div class="button-grid"><button id="diagnose" ${focussend ? "" : "disabled"}>诊断编辑器</button><button id="picker" class="secondary" ${focussend ? "" : "disabled"}>元素拾取</button><button id="modules" class="secondary" ${focussend ? "" : "disabled"}>模块识别</button><button id="test-target-location" class="secondary" ${focussend ? "" : "disabled"}>测试目标定位</button><button id="live-probe" class="secondary" ${focussend ? "" : "disabled"}>运行 Focussend 页面检查</button><button id="smoke-test" class="secondary" ${focussend ? "" : "disabled"}>测试 Focussend 放置链路</button><button id="selectors" class="secondary">选择器配置</button></div><div class="button-row"><button id="pick-rich-target" class="secondary" ${focussend ? "" : "disabled"}>测试文字模块</button><button id="test-rich-text" class="secondary" ${focussend ? "" : "disabled"}>测试 Froala 写入</button><button id="diagnose-format" class="secondary" ${focussend ? "" : "disabled"}>格式链路</button></div><pre id="diagnostics" class="output" hidden></pre><pre class="output target-test-output">${this.targetTestOutput ? escapeHtml(JSON.stringify(this.targetTestOutput, null, 2)) : ""}</pre><h4>Frame Route Inspector</h4><pre id="frame-route-inspector" class="output">${escapeHtml(JSON.stringify(this.routeInspector, null, 2))}</pre></section>
      <section class="advanced-section"><h3>连接详情</h3>${focussend ? this.renderContentScriptHealth() : "<p class=\"empty\">当前页面不是 Focussend。</p>"}</section>
      ${article ? this.renderBlocks(article) : ""}${article ? this.renderModuleChunks(article) : ""}${article ? this.renderImages(article) : ""}${this.renderLogs()}
    </div></details>`;
  }

  private async checkContentScriptHealth(tab: chrome.tabs.Tab | null = this.currentTab, activeUrl = this.activeUrl): Promise<ContentScriptHealth | null> {
    if (!tab?.id) return null;
    const expectedContext = isFocussendPage(activeUrl) ? "focussend" : isQdPage(activeUrl) ? "qd-china" : null;
    if (!expectedContext) return null;
    const response = await pingContentScript(tab.id);
    const frames = expectedContext === "focussend" ? await getFrameInjectionDiagnostics(tab.id) : [];
    return { expectedContext, connected: Boolean(response.ok && response.data?.context === expectedContext), ping: response.data, frames };
  }

  private renderContentScriptHealth(): string {
    if (!this.health) return "";
    const context = this.health.expectedContext === "focussend" ? "Focussend" : "QD China";
    const status = this.health.connected ? "🟢 已连接" : "🔴 未连接";
    const frames = this.health.frames.map((frame) => ({
      frameId: frame.frameId,
      url: frame.url,
      injected: frame.status,
      ...(frame.reason ? { reason: frame.reason, certainty: frame.certainty } : {}),
    }));
    const details = this.health.expectedContext === "focussend" ? `<pre class="output">${escapeHtml(JSON.stringify({ topPage: this.health.ping?.url ?? this.activeUrl, frames }, null, 2))}</pre>` : "";
    const help = this.health.connected ? "" : "<div class=\"error-box\">可能原因：<br>• 页面未刷新<br>• manifest URL 未匹配<br>• content script 未构建<br>• content script 注入失败</div>";
    return `<section class="card"><div class="section-title"><h2>当前页面：${context}</h2><span>${status}</span></div><p>Content Script ${status}</p>${help}${details}</section>`;
  }

  private renderArticleSummary(article?: ParsedArticle): string {
    if (!article) return `<p class="empty">还没有采集内容。请在 qd-china 文章页点击“采集文章”。</p>`;
    const enabled = article.blocks.filter((block) => block.enabled);
    return `<div class="summary-grid">
      <div><strong>${escapeHtml(article.title)}</strong><small>标题</small></div>
      <div><strong>${escapeHtml(article.publishedAt || "未识别")}</strong><small>日期</small></div>
      <div><strong>${enabled.filter((block) => block.type === "paragraph").length}</strong><small>正文段落</small></div>
      <div><strong>${enabled.filter((block) => block.type === "heading").length}</strong><small>小标题</small></div>
      <div><strong>${article.images.length}</strong><small>图片</small></div>
      <div><strong>${enabled.filter((block) => block.html?.includes("<a ")).length}</strong><small>链接块</small></div>
    </div>`;
  }

  private renderBlocks(article?: ParsedArticle): string {
    if (!article) return "";
    return `<section class="card"><div class="section-title"><h2>内容块</h2><span>${article.blocks.length} 个</span></div>
      <div id="blocks" class="blocks">${article.blocks.map((block, index) => this.renderBlock(block, index)).join("")}</div></section>`;
  }

  private renderModuleChunks(article?: ParsedArticle): string {
    if (!article) return "";
    const chunks = groupBlocksIntoModuleChunks(article.blocks);
    const stats = moduleChunkStats(article.blocks);
    return `<section class="card"><div class="section-title"><h2>Focussend 模块结构</h2><span>预计 ${stats.totalModuleCount} 个模块</span></div>
      <p class="empty">原始 ${stats.sourceBlockCount} 块；标题 ${stats.titleModuleCount}；文字 ${stats.textModuleCount}；图片 ${stats.imageModuleCount}</p>
      <div class="blocks">${chunks.map((chunk, index) => {
        const details = chunk.type === "image" ? `Image · ${escapeHtml(chunk.imageBlock.caption || chunk.imageBlock.alt || "图片")}` : chunk.blocks.map((block) => `${block.type}: ${block.text}`).join("\n");
        return `<article class="block"><div class="block-head"><span>#${index + 1} · ${chunk.type}</span></div><pre class="output">${escapeHtml(details)}</pre></article>`;
      }).join("")}</div></section>`;
  }

  private renderBlock(block: ArticleBlock, index: number): string {
    const blockImageUrl = block.src ? safeHttpUrl(block.src) : "";
    return `<article class="block ${block.enabled ? "" : "disabled-block"}" data-block-id="${escapeHtml(block.id)}">
      <div class="block-head"><span>#${index + 1} · ${escapeHtml(block.type)}</span><span class="block-actions">
        <button class="mini" data-action="up" ${index === 0 ? "disabled" : ""}>↑</button>
        <button class="mini" data-action="down" ${this.state.article && index === this.state.article.blocks.length - 1 ? "disabled" : ""}>↓</button>
        <button class="mini danger-text" data-action="delete">删除</button>
      </span></div>
      <select data-field="type"><option value="title" ${block.type === "title" ? "selected" : ""}>title</option><option value="date" ${block.type === "date" ? "selected" : ""}>date</option><option value="heading" ${block.type === "heading" ? "selected" : ""}>heading</option><option value="paragraph" ${block.type === "paragraph" ? "selected" : ""}>paragraph</option><option value="caption" ${block.type === "caption" ? "selected" : ""}>caption</option><option value="image" ${block.type === "image" ? "selected" : ""}>image</option></select>
      <textarea data-field="text" rows="2">${escapeHtml(block.text)}</textarea>
      ${blockImageUrl ? `<a class="image-url" href="${escapeHtml(blockImageUrl)}" target="_blank" rel="noreferrer">${escapeHtml(blockImageUrl)}</a>` : ""}
    </article>`;
  }

  private renderImages(article?: ParsedArticle): string {
    if (!article) return "";
    const disabled = article.images.length === 0 || this.batchImageDownloadPending ? "disabled" : "";
    const label = this.batchImageDownloadPending ? "正在下载…" : "一键下载全部图片";
    return `<section class="card"><div class="section-title"><h2>图片清单</h2><span>${article.images.length} 张</span></div><div class="button-row"><button id="download-all-images" class="secondary" ${disabled}>${label}</button></div>${this.batchImageDownloadStatus ? `<p class="empty">${escapeHtml(this.batchImageDownloadStatus)}</p>` : ""}<div class="images">${article.images.map((image) => `<article class="image-item ${image.handled ? "handled" : ""}" data-image-id="${escapeHtml(image.id)}"><img src="${escapeHtml(safeHttpUrl(image.src))}" alt="${escapeHtml(image.alt)}" loading="lazy"/><div class="image-meta"><strong>图片 ${String(image.index).padStart(2, "0")} ${image.handled ? "· 已处理" : ""}</strong><small>${escapeHtml(image.alt || "无 alt")}</small><small>前：${escapeHtml(image.previousText || "无")}</small><small>后：${escapeHtml(image.nextText || "无")}</small><div class="button-row"><button class="mini" data-image-action="copy">复制 URL</button><button class="mini" data-image-action="download">下载</button><button class="mini" data-image-action="handled">${image.handled ? "取消标记" : "标记已处理"}</button></div></div></article>`).join("")}</div></section>`;
  }

  private renderLogs(): string {
    return `<section class="card"><div class="section-title"><h2>日志</h2><span id="logs-count">${this.state.logs.length} 条</span></div><div class="button-row"><button id="copy-logs" class="secondary">复制日志</button><button id="export-logs" class="secondary">导出日志</button><button id="clear-logs" class="secondary">清空日志</button></div><div id="logs-content" class="logs">${this.renderLogLines()}</div></section>`;
  }

  private renderLogLines(): string {
    return this.state.logs.slice(-30).reverse().map((entry) => `<div class="log-line log-${entry.level.toLowerCase()}"><time>${escapeHtml(new Date(entry.createdAt).toLocaleTimeString())}</time><span>${escapeHtml(entry.message)}</span></div>`).join("") || "<p class=\"empty\">暂无日志。</p>";
  }

  private bindEvents(): void {
    this.root.querySelector("#refresh")?.addEventListener("click", () => void this.refreshFromButton());
    this.root.querySelector("#collect")?.addEventListener("click", () => void this.collect());
    this.root.querySelector("#recollect")?.addEventListener("click", () => void this.collect());
    this.root.querySelector("#debug-article")?.addEventListener("click", () => void this.debugArticle());
    this.root.querySelector("#import")?.addEventListener("click", () => this.root.querySelector<HTMLInputElement>("#file-input")?.click());
    this.root.querySelector<HTMLInputElement>("#file-input")?.addEventListener("change", (event) => void this.importArticle(event));
    this.root.querySelector("#export")?.addEventListener("click", () => this.exportJson("article.json", this.state.article));
    this.root.querySelector("#diagnose")?.addEventListener("click", () => void this.diagnose());
    this.root.querySelector("#pick-rich-target")?.addEventListener("click", () => void this.pickRichTextTarget());
    this.root.querySelector("#test-rich-text")?.addEventListener("click", () => void this.testRichText());
    this.root.querySelector("#live-probe")?.addEventListener("click", () => void this.runLiveProbe());
    this.root.querySelector("#smoke-test")?.addEventListener("click", () => void this.startSmokeTest());
    this.root.querySelector("#diagnose-format")?.addEventListener("click", () => void this.diagnoseFormatPipeline());
    this.root.querySelector("#picker")?.addEventListener("click", () => void this.startPicker());
    this.root.querySelector("#modules")?.addEventListener("click", () => void this.testModules());
    this.root.querySelector("#test-target-location")?.addEventListener("click", () => void this.startTargetLocationTest());
    this.root.querySelector("#retry-health")?.addEventListener("click", () => void this.refresh());
    this.root.querySelectorAll<HTMLElement>("[data-chunk-filter]").forEach((element) => element.addEventListener("click", () => {
      this.chunkFilter = element.dataset.chunkFilter as ChunkFilter;
      this.render();
    }));
    this.root.querySelectorAll<HTMLElement>("[data-chunk-select]").forEach((element) => element.addEventListener("click", () => void this.selectChunk(element.dataset.chunkSelect ?? "")));
    this.bindSelectedChunkEvents(this.root);
    this.root.querySelector("#selectors")?.addEventListener("click", () => this.showSelectors());
    this.root.querySelector("#copy-logs")?.addEventListener("click", () => void navigator.clipboard.writeText(this.logsAsText()));
    this.root.querySelector("#export-logs")?.addEventListener("click", () => this.exportJson("focussend-logs.json", this.state.logs));
    this.root.querySelector("#clear-logs")?.addEventListener("click", () => void this.clearLogs());
    this.root.querySelector("#download-all-images")?.addEventListener("click", () => void this.downloadAllImages());
    this.root.querySelectorAll<HTMLElement>("[data-block-id]").forEach((element) => this.bindBlock(element));
    this.root.querySelectorAll<HTMLElement>("[data-image-id]").forEach((element) => this.bindImage(element));
  }

  private async selectChunk(chunkId: string): Promise<void> {
    if (!this.state.article || !chunkId) return;
    const session = this.sessionFor(this.state.article);
    if (!session.chunkStates[chunkId]) return;
    this.state.layoutSession = selectChunk(session, chunkId);
    await saveStoredState(this.state);
    this.updateChunkSelection(chunkId);
  }

  private updateChunkSelection(nextChunkId: string | null): void {
    this.root.querySelectorAll<HTMLElement>("[data-chunk-select]").forEach((element) => {
      const selected = element.dataset.chunkSelect === nextChunkId;
      element.classList.toggle("is-selected", selected);
      element.setAttribute("aria-pressed", String(selected));
    });

    const panel = this.root.querySelector<HTMLElement>("#selected-chunk-panel");
    if (!panel || !this.state.article) return;
    const session = this.sessionFor(this.state.article);
    const selected = getChunk(session, nextChunkId);
    panel.innerHTML = selected
      ? this.renderSelectedChunk(selected, session)
      : `<p class="empty">点击上面的任意内容块查看详情。</p>`;
    this.bindSelectedChunkEvents(panel);
  }

  private updatePlacementWorkspace(): void {
    if (!this.state.article) return;
    const session = this.sessionFor(this.state.article);
    const selected = getChunk(session, session.selectedChunkId);
    const panel = this.root.querySelector<HTMLElement>("#selected-chunk-panel");
    const currentPanel = panel?.querySelector<HTMLElement>("[data-selected-chunk-id]");
    if (panel && currentPanel?.dataset.selectedChunkId === selected?.id) {
      const state = selected ? getChunkState(session, selected.id) : null;
      const badge = panel.querySelector<HTMLElement>("[data-selected-chunk-status]");
      if (badge && state) {
        badge.className = `chunk-status chunk-status-${state.status}`;
        badge.textContent = this.chunkStatusLabel(state.status);
      }
      const placeButton = panel.querySelector<HTMLButtonElement>("[data-placement-action='place']");
      if (placeButton) {
        placeButton.disabled = !this.health?.connected || this.targetLocked;
        placeButton.textContent = this.pickingTextTarget ? "正在选择位置…" : state?.status === "placed" ? "再次放置" : "放置到 Focussend";
      }
    } else if (panel) {
      panel.innerHTML = selected
        ? this.renderSelectedChunk(selected, session)
        : `<p class="empty">点击上面的任意内容块查看详情。</p>`;
      this.bindSelectedChunkEvents(panel);
    }
    const notices = this.root.querySelector<HTMLElement>("#placement-notices");
    if (notices) {
      notices.innerHTML = this.renderPlacementNotices();
      this.bindSelectedChunkEvents(notices);
    }
    this.root.querySelectorAll<HTMLElement>("[data-chunk-select]").forEach((element) => {
      const state = getChunkState(session, element.dataset.chunkSelect ?? "");
      const badge = element.querySelector<HTMLElement>(".chunk-status");
      if (!badge) return;
      badge.className = `chunk-status chunk-status-${state.status}`;
      badge.textContent = this.chunkStatusLabel(state.status);
    });
  }

  private bindSelectedChunkEvents(scope: ParentNode): void {
    scope.querySelector("#place-selected-chunk")?.addEventListener("click", () => void this.placeSelectedChunk());
    scope.querySelector("#reselect-selected-text")?.addEventListener("click", () => void this.placeSelectedChunk());
    scope.querySelector("#cancel-placement")?.addEventListener("click", () => void this.cancelPlacement());
    scope.querySelector("#copy-selected-text")?.addEventListener("click", () => void this.copySelectedText());
    scope.querySelector("#mark-selected-placed")?.addEventListener("click", () => void this.markSelectedChunk("placed"));
    scope.querySelector("#skip-selected-chunk")?.addEventListener("click", () => void this.markSelectedChunk("skipped"));
    scope.querySelector("[data-selected-image-action='copy']")?.addEventListener("click", () => void this.copySelectedImageUrl());
    scope.querySelector("[data-selected-image-action='download']")?.addEventListener("click", () => void this.downloadSelectedImage());
  }

  private async placeSelectedChunk(): Promise<void> {
    if (!this.state.article) return this.showError("还没有采集文章。");
    if (this.pickingTextTarget) {
      this.setFeedback({ kind: "warning", message: "已经进入位置选择模式，请直接点击 Focussend 中的文字编辑区域，或点击“取消放置”。" });
      return;
    }
    const session = this.sessionFor(this.state.article);
    const chunk = getChunk(session, session.selectedChunkId);
    if (!chunk) return this.showError("请先选择一个内容块。");
    if (chunk.type === "image") return this.showError("图片需要在 Focussend 中手动插入，完成后标记状态即可。");
    if (!await this.ensureFocussendConnection()) return;
    this.placementChunkId = chunk.id;
    this.state.layoutSession = setChunkPlacementState(session, chunk.id, "placing");
    await saveStoredState(this.state);
    await logger.debug(`[PLACE]\nchunkId=${chunk.id}`);
    await this.startTextTargetPicker();
  }

  private async cancelPlacement(): Promise<void> {
    if (this.currentTab?.id && this.pickerSessionId) await setTextTargetPicker(this.currentTab.id, "clear", this.pickerSessionId);
    if (this.placementChunkId && this.state.article) {
      const session = this.sessionFor(this.state.article);
      const previous = getChunkState(session, this.placementChunkId);
      const restoredStatus: "unplaced" | "placed" = previous.placedAt ? "placed" : "unplaced";
      this.state.layoutSession = setChunkPlacementState(session, this.placementChunkId, restoredStatus);
      await saveStoredState(this.state);
    }
    this.placementChunkId = null;
    this.pickerSessionId = null;
    this.textTarget = null;
    this.pendingTextTarget = null;
    this.targetLocked = false;
    this.pickingTextTarget = false;
    this.render();
  }

  private async markSelectedChunk(status: "placed" | "skipped"): Promise<void> {
    if (!this.state.article) return;
    const session = this.sessionFor(this.state.article);
    if (!session.selectedChunkId) return this.showError("请先选择一个内容块。");
    this.state.layoutSession = setChunkPlacementState(session, session.selectedChunkId, status);
    await saveStoredState(this.state);
    await logger.info(status === "placed" ? "内容块已标记为已放置。" : "内容块已标记为跳过。" );
    this.render();
  }

  private async copySelectedText(): Promise<void> {
    if (!this.state.article) return;
    const chunk = getChunk(this.sessionFor(this.state.article), this.state.layoutSession?.selectedChunkId ?? null);
    if (!chunk || chunk.type === "image") return;
    await navigator.clipboard.writeText(chunk.text);
    await logger.info("已复制所选内容块纯文本。" );
  }

  private selectedImage(): ArticleBlock | null {
    if (!this.state.article) return null;
    const chunk = getChunk(this.sessionFor(this.state.article), this.state.layoutSession?.selectedChunkId ?? null);
    return chunk?.type === "image" ? chunk.imageBlock : null;
  }

  private selectedArticleImage(): ParsedArticle["images"][number] | null {
    const imageBlock = this.selectedImage();
    if (!imageBlock || !this.state.article) return null;
    return this.state.article.images.find((image) => image.index === imageBlock.imageIndex) ?? null;
  }

  private async copySelectedImageUrl(): Promise<void> {
    const image = this.selectedImage();
    if (!image?.src) return this.showError("所选图片没有 URL。");
    await navigator.clipboard.writeText(image.src);
    await logger.info("已复制所选图片 URL。" );
  }

  private async downloadSelectedImage(): Promise<void> {
    const image = this.selectedArticleImage();
    if (!image || !this.state.article) return;
    await this.downloadArticleImage(this.state.article, image.id);
  }

  private async downloadAllImages(): Promise<void> {
    if (!this.state.article || this.batchImageDownloadPending) return;
    const plan = buildImageDownloadPlan(this.state.article);
    if (plan.items.length === 0) {
      this.batchImageDownloadStatus = plan.skipped.length > 0 ? "没有有效的图片下载地址。" : "当前文章没有图片。";
      this.feedback = { kind: "warning", message: this.batchImageDownloadStatus };
      this.render();
      return;
    }

    this.batchImageDownloadPending = true;
    this.batchImageDownloadStatus = "正在准备 " + plan.items.length + " 个下载任务…";
    this.render();
    try {
      const response = await downloadImages(plan, "article");
      if (!response.ok || !response.data) {
        const message = this.responseError(response.error, "批量下载图片失败，请重试。");
        this.batchImageDownloadStatus = message;
        this.feedback = { kind: "error", message };
        await logger.error(message);
      } else {
        const feedback = this.downloadFeedback(response.data);
        this.batchImageDownloadStatus = feedback.message.replace(/\n/g, " ");
        this.feedback = feedback;
        if (feedback.kind === "success") await logger.info(this.batchImageDownloadStatus);
        else await logger.warn(this.batchImageDownloadStatus);
      }
    } finally {
      this.state = await loadStoredState();
      this.batchImageDownloadPending = false;
      this.render();
    }
  }

  private async downloadArticleImage(article: ParsedArticle, imageId: string): Promise<void> {
    const plan = buildImageDownloadPlan(article, [imageId]);
    if (plan.items.length === 0) {
      const skipped = plan.skipped[0];
      this.setFeedback({ kind: "error", message: skipped?.message ?? "当前图片没有可下载地址。" });
      return;
    }
    const response = await downloadImages(plan, "item");
    if (!response.ok || !response.data) {
      this.setFeedback({ kind: "error", message: this.responseError(response.error, "图片下载失败，请重试。") });
      return;
    }
    this.setFeedback(this.downloadFeedback(response.data));
  }

  private downloadFeedback(report: { started: number; failed: Array<{ filename: string; message: string }>; warnings: string[] }): Feedback {
    const lines = ["下载完成：" + report.started + " 张"];
    if (report.failed.length) {
      lines.push("失败：" + report.failed.length);
      lines.push(...report.failed.map((failure) => failure.filename + "：" + failure.message));
    }
    if (report.warnings.length) {
      lines.push("清理提醒：" + report.warnings.length);
      lines.push(...report.warnings);
    }
    return {
      kind: report.failed.length ? "error" : report.warnings.length ? "warning" : "success",
      message: lines.join("\n"),
    };
  }

  private bindBlock(element: HTMLElement): void {
    const id = element.dataset.blockId;
    if (!id || !this.state.article) return;
    const block = this.state.article.blocks.find((item) => item.id === id);
    if (!block) return;
    element.querySelector<HTMLSelectElement>("[data-field='type']")?.addEventListener("change", (event) => { block.type = (event.target as HTMLSelectElement).value as ArticleBlock["type"]; void saveArticle(this.state.article as ParsedArticle); });
    element.querySelector<HTMLTextAreaElement>("[data-field='text']")?.addEventListener("change", (event) => { block.text = (event.target as HTMLTextAreaElement).value; void saveArticle(this.state.article as ParsedArticle); });
    element.querySelector("[data-action='delete']")?.addEventListener("click", () => { block.enabled = false; void saveArticle(this.state.article as ParsedArticle).then(() => this.refresh()); });
    element.querySelector("[data-action='up']")?.addEventListener("click", () => void this.moveBlock(id, -1));
    element.querySelector("[data-action='down']")?.addEventListener("click", () => void this.moveBlock(id, 1));
  }

  private async moveBlock(id: string, delta: number): Promise<void> {
    if (!this.state.article) return;
    const index = this.state.article.blocks.findIndex((block) => block.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= this.state.article.blocks.length) return;
    const [block] = this.state.article.blocks.splice(index, 1);
    if (block) this.state.article.blocks.splice(target, 0, block);
    await saveArticle(this.state.article);
    this.render();
  }

  private bindImage(element: HTMLElement): void {
    const id = element.dataset.imageId;
    const image = this.state.article?.images.find((item) => item.id === id);
    if (!image || !this.state.article) return;
    element.querySelector("[data-image-action='copy']")?.addEventListener("click", () => void navigator.clipboard.writeText(image.src));
    element.querySelector("[data-image-action='download']")?.addEventListener("click", () => void this.downloadArticleImage(this.state.article as ParsedArticle, image.id));
    element.querySelector("[data-image-action='handled']")?.addEventListener("click", () => { image.handled = !image.handled; void saveArticle(this.state.article as ParsedArticle).then(() => this.refresh()); });
  }

  private async collect(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    const response = await sendToTab<ParsedArticle>(tabId, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js");
    if (!await this.isCurrentTabIdentity(tabId, pageUrl, operation)) return;
    if (!response.ok || !response.data) return this.showError(this.responseError(response.error, "文章采集失败。"));
    await saveArticle(response.data);
    if (!this.tabOperationGeneration.isCurrent(operation)) return;
    await logger.info(`已采集文章：${response.data.title}，${response.data.blocks.length} 个内容块。`);
    await this.refresh();
  }

  private async debugArticle(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    const response = await sendToTab(tabId, { type: "DEBUG_ARTICLE_REGION" }, "qdChinaContent.js");
    if (!await this.isCurrentTabIdentity(tabId, pageUrl, operation)) return;
    const output = this.root.querySelector<HTMLElement>("#article-diagnostics");
    if (!output) return;
    output.hidden = false;
    output.textContent = JSON.stringify(response.ok ? response.data : { error: response.error }, null, 2);
  }

  private async diagnose(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    if (!await this.ensureFocussendConnection()) return;
    const response = await sendToTab(tabId, { type: "DIAGNOSE_EDITOR" }, "focussendContent.js");
    if (!await this.isCurrentTabIdentity(tabId, pageUrl, operation)) return;
    this.showOutput(response);
  }

  private async isCurrentTabIdentity(tabId: number, pageUrl: string, operation: number, allowFocussendUrlChange = false): Promise<boolean> {
    if (!this.tabOperationGeneration.isCurrent(operation)) return false;
    const tab = await getActiveTab();
    const currentUrl = tab?.url ?? "";
    const samePage = allowFocussendUrlChange ? isFocussendPage(currentUrl) : currentUrl === pageUrl;
    return this.tabOperationGeneration.isCurrent(operation) && tab?.id === tabId && samePage;
  }

  private async ensureFocussendConnection(): Promise<boolean> {
    if (!isFocussendPage(this.activeUrl)) {
      this.showError("当前标签页不是 Focussend 页面。");
      return false;
    }
    this.health = await this.checkContentScriptHealth();
    if (this.health?.connected) return true;
    this.showError("无法连接 Focussend 页面。\n\n请：\n1. 确认当前标签页为 Focussend\n2. 刷新页面\n3. 如果扩展刚刚更新，请重新加载扩展后再次刷新页面");
    return false;
  }

  private async testRichText(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    if (!await this.ensureFocussendConnection()) return;
    if (!this.richTextTarget) return this.showError("请先选择一个测试文字位置。");
    const target = this.richTextTarget;
    const response = await runRoutedFroalaTest(target.targetId);
    this.showOutput(response);
    if (response.ok) this.richTextTarget = null;
  }

  private async runLiveProbe(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    if (!await this.ensureFocussendConnection()) return;
    const response = await sendToTab(tabId, { type: "RUN_FOCUSSEND_LIVE_PROBE" }, "focussendContent.js");
    if (await this.isCurrentTabIdentity(tabId, pageUrl, operation)) this.showOutput(response);
  }

  private async startSmokeTest(): Promise<void> {
    if (this.targetLocked || this.pickingTextTarget) return;
    if (!this.currentTab?.id || !await this.ensureFocussendConnection()) return;
    this.smokeTestPending = true;
    this.targetTestOutput = null;
    await this.startTextTargetPicker();
  }

  private async diagnoseFormatPipeline(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    const response = await sendToTab(tabId, { type: "DIAGNOSE_FORMAT_PIPELINE" }, "focussendContent.js");
    if (await this.isCurrentTabIdentity(tabId, pageUrl, operation)) this.showOutput(response);
  }

  private async testModules(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    const response = await sendToTab(tabId, { type: "DIAGNOSE_MODULES" }, "focussendContent.js");
    if (await this.isCurrentTabIdentity(tabId, pageUrl, operation)) this.showOutput(response);
  }

  private async startPicker(): Promise<void> {
    if (!this.currentTab?.id) return this.showError("没有找到当前标签页。");
    const response = await sendToTab(this.currentTab.id, { type: "START_PICKER" }, "focussendContent.js");
    if (!response.ok) this.showError(this.responseError(response.error, "拾取器启动失败。"));
    else await logger.info("元素拾取器已启动，请在编辑器页面点击目标元素。");
  }

  private async pickRichTextTarget(): Promise<void> {
    this.pickingRichTextTarget = true;
    await this.startTextTargetPicker();
  }

  private async handlePickedElement(pick: SelectorPick): Promise<void> {
    const role = window.prompt("请填写配置类别：editorRoot / moduleContainer / textModules / editableArea / moduleDuplicateButton / moduleDeleteButton / moduleMoveHandle / saveButton / iframeSelectors", "moduleContainer");
    if (!role || !(role in this.state.selectors)) return;
    this.state.selectors = addSelector(this.state.selectors, role as keyof typeof this.state.selectors, pick.selector);
    await saveStoredState(this.state);
    await logger.info(`已将 ${pick.selector} 添加到 ${role}。`);
    this.render();
  }

  private async startTextTargetPicker(): Promise<void> {
    if (this.targetLocked) return;
    if (!this.currentTab?.id || !await this.ensureFocussendConnection()) return;
    const pickerSessionId = this.createPickerSessionId();
    this.pickerSessionId = pickerSessionId;
    this.textTarget = null;
    this.pendingTextTarget = null;
    await setTextTargetPicker(this.currentTab.id, "clear");
    const response = await setTextTargetPicker(this.currentTab.id, "start", pickerSessionId);
    if (!response.ok) {
      this.pickerSessionId = null;
      this.smokeTestPending = false;
      this.pickingRichTextTarget = false;
      return this.showError(this.responseError(response.error, "无法启动文字位置选择器。"));
    }
    this.pickingTextTarget = true;
    this.updatePlacementWorkspace();
  }

  private async stopTextTargetPicker(): Promise<void> {
    if (this.currentTab?.id && this.pickerSessionId) await setTextTargetPicker(this.currentTab.id, "stop", this.pickerSessionId);
    this.pickerSessionId = null;
    this.pickingTextTarget = false;
    this.render();
  }

  private async clearTextTarget(updatePage = true): Promise<void> {
    if (updatePage && this.currentTab?.id) await setTextTargetPicker(this.currentTab.id, "clear", this.pickerSessionId ?? undefined);
    this.textTarget = null;
    this.richTextTarget = null;
    this.pendingTextTarget = null;
    this.pickerSessionId = null;
    this.smokeTestPending = false;
    this.testingTargetLocation = false;
    this.targetLocked = false;
    this.pickingTextTarget = false;
    this.placementChunkId = null;
    this.render();
  }

  private async handleTextTargetPicked(target: ExactWriteTargetInfo): Promise<void> {
    if (!this.currentTab?.id) return;
    if (this.pickingRichTextTarget) {
      this.pickingRichTextTarget = false;
      this.pickingTextTarget = false;
      this.richTextTarget = target;
      this.targetTestOutput = target;
      this.render();
      return;
    }
    if (this.smokeTestPending) {
      this.smokeTestPending = false;
      this.pickingTextTarget = false;
      const response = await runRoutedSmokeTest(target.targetId);
      this.targetTestOutput = response.ok ? response.data : { error: response.error };
      this.pickerSessionId = null;
      this.render();
      return;
    }
    if (this.testingTargetLocation) {
      this.testingTargetLocation = false;
      this.pickingTextTarget = false;
      this.targetTestOutput = target;
      this.render();
      return;
    }
    this.textTarget = target;
    this.pendingTextTarget = null;
    this.targetLocked = true;
    await logger.info(target.editorKind === "focussend-froala" ? "已选择 Focussend Froala 文字区域。" : "已选择文字位置。");
    this.render();
    if (this.placementChunkId) await this.writeSelectedChunk(target, this.placementChunkId);
  }

  private async handleTextTargetPickFailure(failure: ExactWriteTargetPickFailure): Promise<void> {
    this.pickingTextTarget = false;
    this.textTarget = null;
    this.pendingTextTarget = failure;
    this.targetTestOutput = failure;
    this.testingTargetLocation = false;
    if (this.placementChunkId && this.state.article) {
      const session = this.sessionFor(this.state.article);
      this.state.layoutSession = setChunkPlacementState(session, this.placementChunkId, "error", { lastError: failure.message });
      this.placementChunkId = null;
      await saveStoredState(this.state);
    }
    this.render();
  }

  private async startTargetLocationTest(): Promise<void> {
    if (this.targetLocked) return;
    this.testingTargetLocation = true;
    this.targetTestOutput = null;
    await this.startTextTargetPicker();
  }

  private async writeSelectedChunk(target: ExactWriteTargetInfo, chunkId: string): Promise<void> {
    if (!this.currentTab?.id || !this.state.article) return;
    const operation = this.tabOperationGeneration.next();
    const tabId = this.currentTab.id;
    const pageUrl = this.activeUrl;
    const session = this.sessionFor(this.state.article);
    const chunk = getChunk(session, chunkId);
    if (!chunk || chunk.type === "image") return;
    this.pickingTextTarget = false;
    if (this.textTarget?.targetId !== target.targetId) {
      this.targetLocked = false;
      this.render();
      return;
    }
    const response = await placeTextChunk({
      type: "PLACE_TEXT_CHUNK",
      article: this.state.article,
      articleId: this.state.article.id,
      selectors: this.state.selectors,
      stylePreset: this.state.stylePreset,
      targetId: target.targetId,
      chunkId,
    });
    const current = await this.isCurrentTabIdentity(tabId, pageUrl, operation, true);
    const pickerSessionId = this.pickerSessionId ?? "";
    this.textTarget = null;
    this.pendingTextTarget = null;
    this.targetLocked = false;
    await setTextTargetPicker(tabId, "clear", this.pickerSessionId ?? undefined);
    this.pickerSessionId = null;
    if (!current) return;
    if (!response.ok) {
      const error = this.responseError(response.error, "文字写入失败，请重新选择位置。");
      this.state.layoutSession = setChunkPlacementState(session, chunkId, "error", { lastError: error });
      this.pendingTextTarget = { pickerSessionId, message: error };
      await logger.warn(error);
    } else {
      const placement = this.isTextPlacementResult(response.data) ? response.data : null;
      if (!placement?.success) {
        const error = "文字没有通过持久化校验，请重新选择位置。";
        this.state.layoutSession = setChunkPlacementState(session, chunkId, "error", { lastError: error });
        this.pendingTextTarget = { pickerSessionId, message: error };
        await logger.warn(error);
      } else {
        this.state.layoutSession = setChunkPlacementState(session, chunkId, "placed");
        this.state.layoutSession = selectChunk(this.state.layoutSession, null);
        if (placement.richTextStatus === "partial" && placement.warnings.length) await logger.warn(`文字已写入，但部分格式未保留：${placement.warnings.join("、")}`);
        else await logger.info("文字已写入所选 Focussend 位置。" );
      }
    }
    await saveStoredState(this.state);
    this.placementChunkId = null;
    this.render();
  }

  private showSelectors(): void {
    const output = this.root.querySelector<HTMLElement>("#diagnostics");
    if (!output) return;
    output.hidden = false;
    output.textContent = JSON.stringify(this.state.selectors, null, 2);
  }

  private showOutput(response: RuntimeResponse): void {
    const output = this.root.querySelector<HTMLElement>("#diagnostics");
    if (!output) return;
    output.hidden = false;
    output.textContent = JSON.stringify(response.ok ? response.data : { error: response.error }, null, 2);
  }

  private async importArticle(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!this.isArticle(parsed)) throw new Error("JSON 不是有效的采集文章格式。");
      await saveArticle(parsed);
      await logger.info(`已导入文章：${parsed.title}。`);
      await this.refresh();
    } catch (error) {
      this.showError(error instanceof Error ? error.message : "JSON 导入失败。");
    } finally { input.value = ""; }
  }

  private exportJson(filename: string, value: unknown): void {
    if (value === undefined) return;
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
  }

  private responseError(error: AppError | undefined, fallback: string): string { return error?.userMessage ?? fallback; }
  private logsAsText(): string { return this.state.logs.map((entry) => `[${entry.createdAt}] ${entry.level} ${entry.message}`).join("\n"); }
  private async clearLogs(): Promise<void> { this.state = await clearLogs(); this.render(); }
  private async handleFrameRouteLog(message: string): Promise<void> {
    const tabId = this.currentTab?.id;
    const pageUrl = this.activeUrl;
    await logger.debug(message);
    const state = await loadStoredState();
    if (tabId === undefined) return;
    const currentTab = await getActiveTab();
    if (currentTab?.id !== tabId || (currentTab.url ?? "") !== pageUrl) return;
    this.state = state;
    this.routeInspector = await getFrameRouteInspector(tabId);
    this.updateRuntimeDiagnostics();
  }

  private updateRuntimeDiagnostics(): void {
    const inspector = this.root.querySelector<HTMLElement>("#frame-route-inspector");
    if (inspector) inspector.textContent = JSON.stringify(this.routeInspector, null, 2);
    const logCount = this.root.querySelector<HTMLElement>("#logs-count");
    if (logCount) logCount.textContent = `${this.state.logs.length} 条`;
    const logs = this.root.querySelector<HTMLElement>("#logs-content");
    if (logs) logs.innerHTML = this.renderLogLines();
  }
  private showError(message: string): void { void logger.error(message); window.alert(message); }
  private createPickerSessionId(): string {
    const randomUuid = (globalThis.crypto as Crypto | undefined)?.randomUUID;
    return randomUuid ? randomUuid.call(globalThis.crypto) : `picker-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  private isSelectorPick(value: unknown): value is SelectorPick { return Boolean(value && typeof value === "object" && typeof (value as SelectorPick).selector === "string"); }
  private isExactWriteTarget(value: unknown): value is ExactWriteTargetInfo {
    const target = value as Partial<ExactWriteTargetInfo> | null;
    return Boolean(target && typeof target.targetId === "string" && typeof target.previewText === "string" && typeof target.editableOrdinal === "number" && (target.editorKind === "focussend-froala" || target.editorKind === "generic-contenteditable"));
  }
  private isTargetPickFailure(value: unknown): value is ExactWriteTargetPickFailure {
    const failure = value as Partial<ExactWriteTargetPickFailure> | null;
    return Boolean(failure && typeof failure.pickerSessionId === "string" && typeof failure.message === "string");
  }
  private isTargetInvalidation(value: unknown): value is { targetId?: string; pickerSessionId?: string } { return Boolean(value && typeof value === "object"); }
  private isTextPlacementResult(value: unknown): value is TextPlacementResult {
    if (!value || typeof value !== "object") return false;
    const result = value as Partial<TextPlacementResult>;
    return typeof result.chunkId === "string"
      && result.success === true
      && result.textPersisted === true
      && (result.richTextStatus === "full" || result.richTextStatus === "partial")
      && Array.isArray(result.warnings)
      && typeof result.persist1s === "boolean"
      && typeof result.noCrossWrite === "boolean"
      && typeof result.strategy === "string";
  }
  private isArticle(value: unknown): value is ParsedArticle { return Boolean(value && typeof value === "object" && (value as ParsedArticle).version === 1 && Array.isArray((value as ParsedArticle).blocks) && Array.isArray((value as ParsedArticle).images)); }
}
