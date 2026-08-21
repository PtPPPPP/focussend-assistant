import { assertTargetRouteConnected, FrameRouteRegistry, sendToTargetRoute, type ExactFrameSender } from "./frameRouting";
import { loadPersistedTargetRoutes, mutatePersistedTargetRoutes, TARGET_ROUTE_TTL_MS } from "./routePersistence";
import { downloadManagedArticleImages } from "./imageDownloader";
import { createAppError, toAppError } from "../shared/errors";
import { loadManagedArticleDownloads, saveManagedArticleDownloads } from "../shared/managedDownloads";
import { isFocussendUrl, isSupportedExtensionPage } from "../shared/pageSupport";
import type { FrameInjectionDiagnostic, RuntimeMessage, RuntimeResponse } from "../shared/types";

type PickerCommand = "start" | "stop" | "clear";

const BUILD_ID = "20260809-frame-routing-v1";
const STORAGE_SCHEMA = 3;
const frameRecords = new Map<number, Map<number, FrameInjectionDiagnostic>>();
const routeRegistry = new FrameRouteRegistry();
const managedDownloadStore = {
  load: loadManagedArticleDownloads,
  save: saveManagedArticleDownloads,
};
const downloadCleanupApi = {
  removeFile: async (downloadId: number): Promise<void> => {
    if (typeof chrome.downloads.removeFile !== "function") throw new Error("浏览器不支持删除下载文件。");
    await chrome.downloads.removeFile(downloadId);
  },
  erase: async (query: chrome.downloads.DownloadQuery): Promise<number[]> => {
    if (typeof chrome.downloads.erase !== "function") throw new Error("浏览器不支持清理下载记录。");
    return chrome.downloads.erase(query);
  },
};

const exactFrameSender: ExactFrameSender = async <T>(tabId: number, message: RuntimeMessage, options: { frameId: number }): Promise<T> => {
  return chrome.tabs.sendMessage(tabId, message, options) as Promise<T>;
};

function supportedPage(url?: string): boolean {
  return isSupportedExtensionPage(url);
}

async function updateSidePanel(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  await chrome.sidePanel.setOptions({ tabId: tab.id, path: "index.html", enabled: supportedPage(tab.url) });
}

async function updateActiveSidePanel(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) await updateSidePanel(tab);
}

function routeLog(message: string): void {
  void chrome.runtime.sendMessage({ type: "FRAME_ROUTE_LOG", message }).catch(() => undefined);
}

async function persistTargetRoute(route: import("../shared/types").ActiveTargetRoute): Promise<void> {
  await mutatePersistedTargetRoutes((routes) => [...routes.filter((item) => item.targetId !== route.targetId), route]);
}

async function removePersistedTargetRoute(targetId: string): Promise<void> {
  await mutatePersistedTargetRoutes((routes) => routes.filter((route) => route.targetId !== targetId));
}

async function safeRemovePersistedTargetRoute(targetId: string): Promise<void> {
  try {
    await removePersistedTargetRoute(targetId);
  } catch (error) {
    routeLog("[ROUTE_REMOVE_WARNING] " + (error instanceof Error ? error.message : String(error)));
  }
}

async function clearPersistedRoutesForTab(tabId: number): Promise<void> {
  await mutatePersistedTargetRoutes((routes) => routes.filter((route) => route.tabId !== tabId));
}

async function restoreTargetRoute(targetId: string): Promise<import("../shared/types").ActiveTargetRoute | null> {
  const routes = await loadPersistedTargetRoutes();
  const route = routes.find((item) => item.targetId === targetId) ?? null;
  if (!route || !routeRegistry.restoreRoute(route, Date.now(), TARGET_ROUTE_TTL_MS)) {
    if (route) await removePersistedTargetRoute(targetId);
    return null;
  }
  return route;
}

function diagnosticReasonForUrl(url: string): { reason: import("../shared/types").FrameInjectionDiagnostic["reason"]; certainty: import("../shared/types").FrameInjectionDiagnostic["certainty"] } {
  if (url.startsWith("about:")) return { reason: "About blank / inherited origin", certainty: "likely" };
  if (!isFocussendUrl(url)) return { reason: "Unsupported URL", certainty: "known" };
  return { reason: "Content script error / unknown", certainty: "unknown" };
}

function diagnosticReasonForError(error: unknown): { reason: import("../shared/types").FrameInjectionDiagnostic["reason"]; certainty: import("../shared/types").FrameInjectionDiagnostic["certainty"] } {
  const message = error instanceof Error ? error.message : String(error);
  if (/permission|cannot access|host permission/i.test(message)) return { reason: "Permission mismatch", certainty: "likely" };
  if (/frame.*(gone|removed|not found)|no frame/i.test(message)) return { reason: "Frame disappeared", certainty: "likely" };
  if (/receiving end|message port/i.test(message)) return { reason: "No receiver", certainty: "known" };
  return { reason: "Content script error / unknown", certainty: "unknown" };
}

async function probeFrameDiagnostics(tabId: number): Promise<FrameInjectionDiagnostic[]> {
  const injectedAt = new Date().toISOString();
  let topPing: RuntimeResponse<import("../shared/types").ContentScriptPing> | null = null;
  try {
    topPing = await chrome.tabs.sendMessage(tabId, { type: "PING" }, { frameId: 0 }) as RuntimeResponse<import("../shared/types").ContentScriptPing>;
  } catch {
    topPing = null;
  }

  type FrameProbe = { url: string; isTopFrame: boolean };
  let probes: Array<{ frameId: number; result?: FrameProbe }> = [];
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (): FrameProbe => ({ url: location.href, isTopFrame: window.top === window }),
    });
    probes = results.map((result) => ({ frameId: result.frameId, result: result.result as FrameProbe | undefined }));
  } catch (error) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const url = tab?.url ?? topPing?.data?.url ?? "";
    const reason = diagnosticReasonForError(error);
    const fallback: FrameInjectionDiagnostic = { frameId: 0, url, isTopFrame: true, injectedAt, status: "NO", reason: reason.reason ?? "Content script error / unknown", certainty: reason.certainty ?? "unknown", source: "probe" };
    const candidates = (topPing?.data?.frameCandidates ?? []).map((candidate) => {
      const candidateReason = diagnosticReasonForUrl(candidate.url);
      return { frameId: null, url: candidate.url, isTopFrame: false, injectedAt, status: "NO" as const, reason: candidateReason.reason, certainty: candidateReason.certainty, source: "probe" as const };
    });
    const fallbackRecords = [fallback, ...candidates];
    frameRecords.set(tabId, new Map(fallbackRecords.map((record, index) => [record.frameId ?? -index - 1, record])));
    routeLog("[FRAME_PROBE_ERROR] " + (error instanceof Error ? error.message : String(error)));
    return fallbackRecords;
  }

  const records: FrameInjectionDiagnostic[] = [];
  for (const probe of probes) {
    const url = probe.result?.url ?? "";
    const isTopFrame = Boolean(probe.result?.isTopFrame || probe.frameId === 0);
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: "PING" }, { frameId: probe.frameId }) as RuntimeResponse<import("../shared/types").ContentScriptPing> | undefined;
      if (response?.ok && response.data?.context === "focussend") {
        records.push({ frameId: probe.frameId, context: "focussend", url: response.data.url || url, isTopFrame: response.data.isTopFrame, injectedAt, status: "YES", source: "probe" });
      } else {
        records.push({ frameId: probe.frameId, url, isTopFrame, injectedAt, status: "NO", reason: "Content script error / unknown", certainty: "known", source: "probe" });
      }
    } catch (error) {
      const reason = diagnosticReasonForError(error);
      records.push({ frameId: probe.frameId, url, isTopFrame, injectedAt, status: "NO", reason: reason.reason, certainty: reason.certainty, source: "probe" });
    }
  }

  const candidateUrls = topPing?.data?.frameCandidates ?? [];
  const knownUrlCounts = new Map<string, number>();
  for (const record of records) knownUrlCounts.set(record.url, (knownUrlCounts.get(record.url) ?? 0) + 1);
  for (const candidate of candidateUrls) {
    const count = knownUrlCounts.get(candidate.url) ?? 0;
    if (count > 0) {
      knownUrlCounts.set(candidate.url, count - 1);
      continue;
    }
    const reason = diagnosticReasonForUrl(candidate.url);
    records.push({ frameId: null, url: candidate.url, isTopFrame: false, injectedAt, status: "NO", reason: reason.reason, certainty: reason.certainty, source: "probe" });
  }
  frameRecords.set(tabId, new Map(records.map((record, index) => [record.frameId ?? -index - 1, record])));
  return records;
}

async function broadcastPickerCommand(tabId: number, command: PickerCommand, pickerSessionId: string): Promise<void> {
  const message: RuntimeMessage = command === "start"
    ? { type: "START_TEXT_TARGET_PICKER", pickerSessionId }
    : command === "clear"
      ? { type: "CLEAR_TEXT_TARGET_VISUAL", pickerSessionId }
      : { type: "STOP_TEXT_TARGET_PICKER", pickerSessionId };
  await chrome.tabs.sendMessage(tabId, message);
}

async function controlTextTargetPicker(tabId: number, command: PickerCommand, pickerSessionId?: string): Promise<void> {
  if (command === "start") {
    if (!pickerSessionId) throw new Error("pickerSessionId is required");
    await clearPersistedRoutesForTab(tabId);
    routeRegistry.startPicker(tabId, pickerSessionId);
    routeLog(`=== Focussend Module Assistant ===\nBuild: ${BUILD_ID}\nSchema: ${STORAGE_SCHEMA}\nSession: ${pickerSessionId}`);
    routeLog(`[PICKER_START] session=${pickerSessionId} tab=${tabId}`);
    await broadcastPickerCommand(tabId, "start", pickerSessionId);
    return;
  }
  const activeSessionId = routeRegistry.getPickerSessionId(tabId);
  const sessionId = pickerSessionId ?? activeSessionId;
  if (!sessionId || activeSessionId && pickerSessionId && activeSessionId !== pickerSessionId) return;
  await broadcastPickerCommand(tabId, command, sessionId);
  routeRegistry.cancelPicker(tabId, sessionId);
  await clearPersistedRoutesForTab(tabId);
  routeLog(`[PICKER_${command.toUpperCase()}] session=${sessionId} tab=${tabId}`);
}

async function clearFrameLocalTarget(targetId: string): Promise<void> {
  const route = routeRegistry.getRoute(targetId);
  if (!route) return;
  try {
    await sendToTargetRoute(exactFrameSender, route, { type: "CLEAR_TEXT_TARGET_VISUAL", pickerSessionId: route.pickerSessionId });
  } catch {
    // The route is deleted even if the selected frame has already disappeared.
  }
}

async function routeTargetCommand<T>(targetId: string, command: RuntimeMessage): Promise<RuntimeResponse<T>> {
  let route: import("../shared/types").ActiveTargetRoute | null;
  try {
    route = routeRegistry.getRoute(targetId);
    if (route) {
      const updatedAt = Date.parse(route.updatedAt);
      if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > TARGET_ROUTE_TTL_MS) {
        routeRegistry.finishRoute(targetId, "FAIL", "Target route expired");
        await safeRemovePersistedTargetRoute(targetId);
        route = null;
      }
    }
    if (!route) route = await restoreTargetRoute(targetId);
  } catch (error) {
    return { ok: false, error: toAppError(error, "无法恢复 Focussend 目标位置，请重新选择。", "ROUTE_RECOVERY_FAILED") };
  }
  route = route ? routeRegistry.beginWrite(targetId) : null;
  if (!route) return { ok: false, error: createAppError("TARGET_STALE", "所选文字位置已经失效，请重新选择。") };
  try {
    await persistTargetRoute(route);
  } catch (error) {
    routeLog("[ROUTE_TOUCH_WARNING] " + (error instanceof Error ? error.message : String(error)));
  }
  routeLog(`[WRITE_ROUTE] target=${targetId} tab=${route.tabId} frame=${route.frameId}`);
  try {
    routeLog(`[PING_ROUTE] target=${targetId} tab=${route.tabId} frame=${route.frameId}`);
    await assertTargetRouteConnected(exactFrameSender, route);
    const response = await sendToTargetRoute<RuntimeResponse<T>>(exactFrameSender, route, command);
    const success = Boolean(response?.ok);
    if (!response) await clearFrameLocalTarget(targetId);
    routeRegistry.finishRoute(targetId, success ? "PASS" : "FAIL", response?.error?.userMessage);
    await safeRemovePersistedTargetRoute(targetId);
    routeLog(`[WRITE_RESULT] target=${targetId} ${success ? "success" : `failure=${response?.error?.code ?? "UNKNOWN"}`}`);
    return response ?? { ok: false, error: createAppError("FRAME_GONE", "目标 frame 没有返回写入结果，请重新选择位置。") };
  } catch (error) {
    const appError = toAppError(error, "Focussend 页面连接已失效，请刷新页面后重新选择位置。", "FRAME_GONE");
    await clearFrameLocalTarget(targetId);
    routeRegistry.finishRoute(targetId, "FAIL", appError.userMessage);
    await safeRemovePersistedTargetRoute(targetId);
    routeLog(`[WRITE_RESULT] target=${targetId} failure=${appError.code}`);
    return { ok: false, error: appError };
  }
}

function forwardPickFailure(pickerSessionId: string, message: string): void {
  void chrome.runtime.sendMessage({ type: "TEXT_TARGET_PICK_FAILED", pickerSessionId, data: { pickerSessionId, message } }).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void updateActiveSidePanel();
});

chrome.runtime.onStartup.addListener(() => void updateActiveSidePanel());
chrome.tabs.onActivated.addListener(({ tabId }) => void chrome.tabs.get(tabId).then(updateSidePanel));
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" || changeInfo.url) {
    frameRecords.delete(tabId);
    routeRegistry.clearTab(tabId);
    void clearPersistedRoutesForTab(tabId).catch((error: unknown) => routeLog("[ROUTE_CLEAR_WARNING] " + (error instanceof Error ? error.message : String(error))));
  }
  if (changeInfo.url || changeInfo.status === "complete") void updateSidePanel(tab);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  frameRecords.delete(tabId);
  routeRegistry.clearTab(tabId);
  void clearPersistedRoutesForTab(tabId).catch((error: unknown) => routeLog("[ROUTE_CLEAR_WARNING] " + (error instanceof Error ? error.message : String(error))));
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  const candidate = message as Record<string, unknown>;
  if (candidate.type === "CONTENT_SCRIPT_HELLO" && (candidate.context === "qd-china" || candidate.context === "focussend") && sender.tab?.id !== undefined && typeof sender.frameId === "number") {
    const frames = frameRecords.get(sender.tab.id) ?? new Map<number, FrameInjectionDiagnostic>();
    frames.set(sender.frameId, {
      frameId: sender.frameId,
      context: candidate.context,
      url: typeof candidate.url === "string" ? candidate.url : sender.url ?? "",
      isTopFrame: Boolean(candidate.isTopFrame),
      injectedAt: new Date().toISOString(),
      status: "YES",
      source: "hello",
    });
    frameRecords.set(sender.tab.id, frames);
    return false;
  }
  if (candidate.type === "GET_FRAME_DIAGNOSTICS" && typeof candidate.tabId === "number") {
    void probeFrameDiagnostics(candidate.tabId)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error: unknown) => sendResponse({ ok: false, error: toAppError(error, "Frame 诊断失败。", "OPERATION_FAILED") }));
    return true;
  }
  if (candidate.type === "GET_FRAME_ROUTE_INSPECTOR" && typeof candidate.tabId === "number") {
    sendResponse({ ok: true, data: routeRegistry.getInspector(candidate.tabId) });
    return false;
  }
  if (candidate.type === "TEXT_TARGET_PICKER_CONTROL" && typeof candidate.tabId === "number" && (candidate.command === "start" || candidate.command === "stop" || candidate.command === "clear")) {
    void controlTextTargetPicker(candidate.tabId, candidate.command, typeof candidate.pickerSessionId === "string" ? candidate.pickerSessionId : undefined)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => sendResponse({ ok: false, error: toAppError(error, "文字位置选择器控制失败。", "FOCUSSEND_NOT_CONNECTED") }));
    return true;
  }
  if (candidate.type === "TEXT_TARGET_PICKED" && sender.tab?.id !== undefined && typeof sender.frameId === "number" && typeof candidate.pickerSessionId === "string" && candidate.data && typeof candidate.data === "object") {
    const data = candidate.data as Record<string, unknown>;
    const targetId = typeof data.targetId === "string" ? data.targetId : "";
    const selection = routeRegistry.selectTarget({
      pickerSessionId: candidate.pickerSessionId,
      targetId,
      tabId: sender.tab.id,
      senderFrameId: sender.frameId,
      senderUrl: sender.url ?? "",
    });
    if (!selection.ok) {
      sendResponse({ ok: false, error: createAppError("STALE_PICKER_SESSION", "目标选择会话已经结束。") });
      return false;
    }
    const selected = {
      targetId,
      previewText: typeof data.previewText === "string" ? data.previewText : "",
      editorKind: data.editorKind === "generic-contenteditable" ? "generic-contenteditable" : "focussend-froala",
      editableOrdinal: typeof data.editableOrdinal === "number" ? data.editableOrdinal : 0,
    } as const;
    routeLog(`[TARGET_SELECTED] session=${candidate.pickerSessionId} target=${targetId} sender.frameId=${sender.frameId} sender.url=${sender.url ?? ""}`);
    routeLog(`[ROUTE_CREATED] target=${targetId} tab=${sender.tab.id} frame=${sender.frameId}`);
    void persistTargetRoute(selection.route)
      .catch((error: unknown) => routeLog("[ROUTE_PERSIST_WARNING] " + (error instanceof Error ? error.message : String(error))))
      .then(() => sendResponse({ ok: true }))
      .then(() => broadcastPickerCommand(sender.tab!.id!, "stop", candidate.pickerSessionId as string))
      .then(() => chrome.runtime.sendMessage({ type: "TEXT_TARGET_PICKED", pickerSessionId: candidate.pickerSessionId, data: selected }))
      .catch(() => forwardPickFailure(candidate.pickerSessionId as string, "无法结束其它 frame 的位置选择器，请重新选择。"));
    return true;
  }
  if (candidate.type === "TEXT_TARGET_PICKED" && sender.tab?.id !== undefined) {
    sendResponse({ ok: false, error: createAppError("STALE_PICKER_SESSION", "目标选择会话已经结束。") });
    return false;
  }
  if (candidate.type === "TEXT_TARGET_PICK_FAILED" && sender.tab?.id !== undefined && typeof candidate.pickerSessionId === "string") {
    const activeSessionId = routeRegistry.getPickerSessionId(sender.tab.id);
    if (activeSessionId !== candidate.pickerSessionId) return false;
    const data = candidate.data && typeof candidate.data === "object" ? candidate.data as Record<string, unknown> : {};
    void controlTextTargetPicker(sender.tab.id, "stop", candidate.pickerSessionId);
    forwardPickFailure(candidate.pickerSessionId, typeof data.message === "string" ? data.message : "未找到可写入的编辑区域。");
    return false;
  }
  if (candidate.type === "TEXT_TARGET_INVALIDATED" && sender.tab?.id !== undefined) {
    const data = candidate.data && typeof candidate.data === "object" ? candidate.data as Record<string, unknown> : {};
    const targetId = typeof data.targetId === "string" ? data.targetId : undefined;
    if (targetId) routeRegistry.invalidateTarget(targetId);
    void chrome.runtime.sendMessage({ type: "TEXT_TARGET_INVALIDATED", data: { targetId, pickerSessionId: typeof data.pickerSessionId === "string" ? data.pickerSessionId : undefined } }).catch(() => undefined);
    return false;
  }
  if (candidate.type === "FRAME_ROUTE_TRACE" && sender.tab?.id !== undefined && typeof sender.frameId === "number") {
    routeLog(`[${String(candidate.stage ?? "TRACE")}] target=${String(candidate.targetId ?? "")} sender.frameId=${sender.frameId} ${String(candidate.detail ?? "")}`.trim());
    return false;
  }
  if (candidate.type === "PLACE_TEXT_CHUNK") {
    const request = message as Extract<RuntimeMessage, { type: "PLACE_TEXT_CHUNK" }>;
    void routeTargetCommand(request.targetId, { ...request, type: "WRITE_TEXT_CHUNK" })
      .then(sendResponse);
    return true;
  }
  if (candidate.type === "RUN_ROUTED_FROALA_TEST" && typeof candidate.targetId === "string") {
    void routeTargetCommand(candidate.targetId, { type: "TEST_FROALA_WRITE", targetId: candidate.targetId }).then(sendResponse);
    return true;
  }
  if (candidate.type === "RUN_ROUTED_SMOKE_TEST" && typeof candidate.targetId === "string") {
    const route = routeRegistry.getRoute(candidate.targetId);
    const selectedFrame = route?.frameId ?? null;
    void routeTargetCommand<Record<string, unknown>>(candidate.targetId, { type: "RUN_FOCUSSEND_SMOKE_TEST", targetId: candidate.targetId })
      .then((response) => sendResponse(response.ok ? { ...response, data: { ...response.data, selectedFrame, writeFrame: selectedFrame } } : response));
    return true;
  }
  if (candidate.type === "DOWNLOAD_IMAGES" && candidate.plan && typeof candidate.plan === "object" && (candidate.cleanupScope === "article" || candidate.cleanupScope === "item")) {
    const request = message as Extract<RuntimeMessage, { type: "DOWNLOAD_IMAGES" }>;
    void downloadManagedArticleImages(request.plan, request.cleanupScope, managedDownloadStore, (options) => chrome.downloads.download(options), downloadCleanupApi)
      .then((report) => sendResponse({ ok: true, data: report }))
      .catch((error: unknown) => sendResponse({ ok: false, error: toAppError(error, "批量下载图片失败。", "IMAGE_DOWNLOAD_FAILED") }));
    return true;
  }
  return false;
});
