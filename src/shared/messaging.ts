import type { ArticleImageDownloadPlan, BatchImageDownloadReport, ContentScriptPing, DownloadCleanupScope, FrameInjectionDiagnostic, FrameRouteInspector, RuntimeMessage, RuntimeResponse } from "./types";
import { createAppError, toAppError } from "./errors";

export type ContentScriptFile = "qdChinaContent.js" | "focussendContent.js";

function normalizeResponse<T>(response: RuntimeResponse<T> | undefined, fallback: string): RuntimeResponse<T> {
  if (!response) return { ok: false, error: createAppError("FOCUSSEND_NOT_CONNECTED", fallback) };
  if (response.ok || !response.error) return response;
  return { ...response, error: toAppError(response.error, fallback) };
}

async function deliver<T>(tabId: number, message: RuntimeMessage): Promise<RuntimeResponse<T>> {
  const response = await chrome.tabs.sendMessage(tabId, message) as RuntimeResponse<T> | undefined;
  return normalizeResponse(response, "内容脚本没有返回结果，请刷新页面后重试。");
}

export async function setTextTargetPicker(tabId: number, command: "start" | "stop" | "clear", pickerSessionId?: string): Promise<RuntimeResponse> {
  try {
    const response = await chrome.runtime.sendMessage({ type: "TEXT_TARGET_PICKER_CONTROL", tabId, command, ...(pickerSessionId ? { pickerSessionId } : {}) }) as RuntimeResponse | undefined;
    return normalizeResponse(response, "文字位置选择器没有返回结果。");
  } catch (error) {
    return { ok: false, error: toAppError(error, "无法启动文字位置选择器。", "FOCUSSEND_NOT_CONNECTED") };
  }
}

async function sendToBackground<T>(message: RuntimeMessage | { type: "GET_FRAME_ROUTE_INSPECTOR"; tabId: number }, fallback = "后台没有返回结果，请重试。"): Promise<RuntimeResponse<T>> {
  try {
    const response = await chrome.runtime.sendMessage(message) as RuntimeResponse<T> | undefined;
    return normalizeResponse(response, fallback);
  } catch (error) {
    return { ok: false, error: toAppError(error, fallback) };
  }
}

export function placeTextChunk(message: Extract<RuntimeMessage, { type: "PLACE_TEXT_CHUNK" }>): Promise<RuntimeResponse> {
  return sendToBackground(message);
}

export function runRoutedFroalaTest(targetId: string): Promise<RuntimeResponse> {
  return sendToBackground({ type: "RUN_ROUTED_FROALA_TEST", targetId });
}

export function runRoutedSmokeTest(targetId: string): Promise<RuntimeResponse> {
  return sendToBackground({ type: "RUN_ROUTED_SMOKE_TEST", targetId });
}

export function downloadImages(plan: ArticleImageDownloadPlan, cleanupScope: DownloadCleanupScope): Promise<RuntimeResponse<BatchImageDownloadReport>> {
  return sendToBackground({ type: "DOWNLOAD_IMAGES", plan, cleanupScope }, "图片下载任务没有返回结果，请重试。");
}

export async function getFrameRouteInspector(tabId: number): Promise<FrameRouteInspector | null> {
  const response = await sendToBackground<FrameRouteInspector | null>({ type: "GET_FRAME_ROUTE_INSPECTOR", tabId });
  return response.ok ? response.data ?? null : null;
}

export async function sendToTab<T = unknown>(
  tabId: number,
  message: RuntimeMessage,
  fallbackScript?: ContentScriptFile,
): Promise<RuntimeResponse<T>> {
  try {
    return await deliver<T>(tabId, message);
  } catch (firstError) {
    if (!fallbackScript) {
      return { ok: false, error: toAppError(firstError, "无法连接当前页面，请刷新页面后重试。", "FOCUSSEND_NOT_CONNECTED") };
    }
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [fallbackScript] });
      return await deliver<T>(tabId, message);
    } catch (secondError) {
      return { ok: false, error: toAppError(secondError, "内容脚本未连接，请刷新页面后重试。", "FOCUSSEND_NOT_CONNECTED") };
    }
  }
}

export async function pingContentScript(tabId: number): Promise<RuntimeResponse<ContentScriptPing>> {
  try {
    return await deliver<ContentScriptPing>(tabId, { type: "PING" });
  } catch {
    return { ok: false, error: createAppError("FOCUSSEND_NOT_CONNECTED", "未连接。请刷新页面；若扩展刚更新，请先重新加载扩展再刷新页面。") };
  }
}

export async function getFrameInjectionDiagnostics(tabId: number): Promise<FrameInjectionDiagnostic[]> {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_FRAME_DIAGNOSTICS", tabId }) as RuntimeResponse<FrameInjectionDiagnostic[]> | undefined;
    return response?.ok && response.data ? response.data : [];
  } catch {
    return [];
  }
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  } catch {
    return null;
  }
}
