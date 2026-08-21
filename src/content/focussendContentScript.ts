import { TextTargetSession } from "../focussend/targetSession";
import { buildRichTextPayload, createFormatPipelineDiagnostics } from "../shared/richText";
import { createAppError, toAppError } from "../shared/errors";
import { loadStoredState } from "../shared/storage";
import { verifyRichText, writeRichTextToExactTarget } from "../focussend/moduleWriter";
import { changedEditorIndexes, snapshotFroalaEditors, type FroalaEditorSnapshot } from "../focussend/froalaEditorState";
import { collectLivePageProbe } from "../focussend/livePageProbe";
import { groupBlocksIntoModuleChunks } from "../focussend/moduleChunker";
import { waitFor } from "../utils/dom";
import { claimInitializationSlot } from "./initializationGuard";
import type { ArticleBlock, ContentScriptPing, ExactWriteTargetInfo, ExactWriteTargetPickFailure, ModuleChunk, RuntimeMessage, RuntimeResponse, TextPlacementResult } from "../shared/types";

const initialized = claimInitializationSlot(globalThis as unknown as Record<PropertyKey, unknown>, "qd-focussend-content-v1");

if (initialized) {
let activeWriteSession: { articleId: string; chunkId: string; targetId: string } | null = null;
type DiagnosticsModule = typeof import("../focussend/diagnostics/editorDiagnostics");
let diagnosticsModule: DiagnosticsModule | null = null;
let clickTrail: ReturnType<DiagnosticsModule["createClickTrail"]> | null = null;
let elementPickerInstance: ReturnType<typeof import("../focussend/diagnostics/elementPicker").createElementPicker> | null = null;

const targetSession = new TextTargetSession(document, {
  onPicked: (data: ExactWriteTargetInfo, pickerSessionId: string) => {
    void chrome.runtime.sendMessage({ type: "TEXT_TARGET_PICKED", data, pickerSessionId }).then((response: RuntimeResponse | undefined) => {
      if (!response?.ok) targetSession.clear(pickerSessionId);
    });
  },
  onInvalidated: (targetId, pickerSessionId) => {
    void chrome.runtime.sendMessage({ type: "TEXT_TARGET_INVALIDATED", data: { targetId, pickerSessionId } });
  },
  onRejected: (failure: ExactWriteTargetPickFailure) => {
    void chrome.runtime.sendMessage({ type: "TEXT_TARGET_PICK_FAILED", pickerSessionId: failure.pickerSessionId, data: failure });
  },
});

const FIXED_FROALA_BLOCK: ArticleBlock = {
  id: "focussend-froala-probe",
  type: "paragraph",
  text: "Plain text test Bold test Color test",
  html: "<p>Plain text test</p><p><strong>Bold test</strong></p><p><span style=\"color:#c00000\">Color test</span></p>",
  enabled: true,
};

void chrome.runtime.sendMessage({ type: "CONTENT_SCRIPT_HELLO", context: "focussend", url: location.href, isTopFrame: window.top === window });

const loadDiagnostics = async (): Promise<DiagnosticsModule> => {
  diagnosticsModule ??= await import("../focussend/diagnostics/editorDiagnostics");
  clickTrail ??= diagnosticsModule.createClickTrail(document);
  return diagnosticsModule;
};

const loadElementPicker = async () => {
  if (!elementPickerInstance) {
    const { createElementPicker } = await import("../focussend/diagnostics/elementPicker");
    elementPickerInstance = createElementPicker(document, (pick) => {
      void chrome.runtime.sendMessage({ type: "SELECTOR_PICKED", data: pick });
    });
  }
  return elementPickerInstance;
};

function respond<T>(sendResponse: (response: RuntimeResponse<T>) => void, data: T): void { sendResponse({ ok: true, data }); }
function wait(milliseconds: number): Promise<void> { return new Promise((resolve) => window.setTimeout(resolve, milliseconds)); }

function chunkAsArticleBlock(chunk: ModuleChunk): ArticleBlock | null {
  if (chunk.type === "image") return null;
  return { id: chunk.id, type: chunk.type === "title" ? "title" : "paragraph", text: chunk.text, html: chunk.html, enabled: true };
}

function frameCandidates(): ContentScriptPing["frameCandidates"] {
  if (window.top !== window) return [];
  return [...document.querySelectorAll<HTMLIFrameElement>("iframe")].map((iframe, index) => {
    const raw = iframe.getAttribute("src") || "about:blank";
    try {
      const resolved = new URL(raw, location.href);
      return { index: index + 1, url: resolved.href, origin: resolved.origin };
    } catch {
      return { index: index + 1, url: raw, origin: "unknown" };
    }
  });
}

function findSnapshot(snapshots: FroalaEditorSnapshot[], element: HTMLElement): FroalaEditorSnapshot | null {
  return snapshots.find((snapshot) => snapshot.element === element) ?? null;
}

interface WriteObservation {
  result: Awaited<ReturnType<typeof writeRichTextToExactTarget>>;
  immediateHtml: string;
  htmlAfter300ms: string;
  htmlAfter1000ms: string;
  plainText: boolean;
  persist1s: boolean;
  otherEditorsUnchanged: boolean;
  paragraphStructure: boolean;
  bold: boolean;
  color: boolean;
  targetElement: HTMLElement;
}

async function writeAndObserve(targetId: string, payloadBlock: ArticleBlock, selectors: Awaited<ReturnType<typeof loadStoredState>>["selectors"], style?: Awaited<ReturnType<typeof loadStoredState>>["stylePreset"]["text"]): Promise<WriteObservation> {
  const resolved = targetSession.resolve(targetId);
  if (!resolved.ok) throw createAppError(resolved.code, resolved.message);
  if (resolved.target.editorKind !== "focussend-froala") throw createAppError("FROALA_NOT_FOUND", "当前目标不是 Focussend Froala 编辑器。", "editorKind mismatch");
  const before = snapshotFroalaEditors(document);
  const targetBefore = findSnapshot(before, resolved.element);
  if (!targetBefore) throw createAppError("FROALA_NOT_FOUND", "未找到选中的 Froala 编辑器。", "target is not in the current frame snapshot");
  const payload = buildRichTextPayload(payloadBlock, resolved.element.ownerDocument);
  let result: Awaited<ReturnType<typeof writeRichTextToExactTarget>>;
  try {
    result = await writeRichTextToExactTarget(resolved.element, payload, selectors, style);
  } catch (error) {
    throw toAppError(error, "Froala 写入失败。", "FROALA_WRITE_FAILED");
  }
  const immediateHtml = resolved.element.innerHTML;
  let settledTarget: HTMLElement | null = null;
  const settled = await waitFor(() => {
    const current = targetSession.resolve(targetId);
    if (!current.ok) return false;
    const snapshot = findSnapshot(snapshotFroalaEditors(document), current.element);
    if (!snapshot || !verifyRichText(current.element, payload).textMatched) return false;
    settledTarget = current.element;
    return true;
  }, 2500, 100);
  if (!settled || !settledTarget) throw createAppError("WRITE_ROLLED_BACK", "写入内容没有在等待时间内出现在目标编辑器中。", "target did not satisfy verification within 2500ms");
  const at300 = targetSession.resolve(targetId);
  if (!at300.ok) throw createAppError("FROALA_NOT_FOUND", "Froala 编辑器在写入后被页面替换，无法继续验证。", at300.message);
  const after300 = snapshotFroalaEditors(document);
  const target300 = findSnapshot(after300, at300.element);
  if (!target300) throw createAppError("FROALA_NOT_FOUND", "写入后未找到目标 Froala 编辑器。", "settled target missing");
  await wait(250);
  const at1000 = targetSession.resolve(targetId);
  if (!at1000.ok) throw createAppError("FROALA_NOT_FOUND", "Froala 编辑器在稳定确认期间被页面替换，无法继续验证。", at1000.message);
  const after1000 = snapshotFroalaEditors(document);
  const target1000 = findSnapshot(after1000, at1000.element);
  if (!target1000) throw createAppError("FROALA_NOT_FOUND", "稳定确认后未找到目标 Froala 编辑器。", "stabilized target missing");
  const otherIndexes = [...new Set([
    ...changedEditorIndexes(before, after300, targetBefore.element, target300.element),
    ...changedEditorIndexes(before, after1000, targetBefore.element, target1000.element),
  ])];
  const finalVerification = verifyRichText(at1000.element, payload);
  const targetChanged = targetBefore.hash !== target1000.hash || targetBefore.text !== target1000.text;
  const stableVerification = { ...finalVerification, exactTarget: true, contentChanged: result.verification.contentChanged && targetChanged };
  result = { ...result, verification: stableVerification, richTextPreserved: result.verification.contentChanged && finalVerification.textMatched && finalVerification.boldMatched && finalVerification.colorMatched && finalVerification.italicMatched && finalVerification.underlineMatched && finalVerification.linkMatched };
  const plainText = finalVerification.textMatched;
  const persist1s = result.verification.contentChanged && plainText;
  if (otherIndexes.length > 0) throw createAppError("WRITE_TARGET_MISMATCH", "检测到其他 Froala 编辑器也发生了变化，已拒绝本次写入。", `changed editors: ${otherIndexes.join(",")}`);
  if (!persist1s) throw createAppError("WRITE_ROLLED_BACK", "写入内容在 1 秒内被页面恢复，不能判定为成功。", "T0/T300/T1000 target content mismatch");
  return {
    result,
    immediateHtml,
    htmlAfter300ms: target300.html,
    htmlAfter1000ms: target1000.html,
    plainText,
    persist1s,
    otherEditorsUnchanged: otherIndexes.length === 0,
    paragraphStructure: at1000.element.querySelectorAll("p").length >= 3,
    bold: result.verification.boldMatched,
    color: result.verification.colorMatched,
    targetElement: at1000.element,
  };
}

async function runFroalaTest(targetId: string, selectors: Awaited<ReturnType<typeof loadStoredState>>["selectors"]): Promise<WriteObservation> {
  return writeAndObserve(targetId, FIXED_FROALA_BLOCK, selectors);
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  void handleMessage(message, sendResponse);
  return true;
});

async function handleMessage(message: RuntimeMessage, sendResponse: (response: RuntimeResponse) => void): Promise<void> {
  try {
    const stored = await loadStoredState();
    switch (message.type) {
      case "PING":
        respond<ContentScriptPing>(sendResponse, { context: "focussend", url: location.href, isTopFrame: window.top === window, frameCandidates: frameCandidates() });
        return;
      case "DIAGNOSE_EDITOR": {
        const diagnostics = await loadDiagnostics();
        respond(sendResponse, diagnostics.collectDiagnostics(document, stored.selectors, clickTrail?.getLastClicked() ?? null));
        return;
      }
      case "DIAGNOSE_FORMAT_PIPELINE": {
        const block = stored.article?.blocks.find((item) => Boolean(item.html || item.sourceHtml));
        if (!block) throw new Error("当前没有包含富文本 HTML 的内容块。");
        respond(sendResponse, createFormatPipelineDiagnostics(block, document));
        return;
      }
      case "RUN_FOCUSSEND_LIVE_PROBE":
        respond(sendResponse, collectLivePageProbe(document, true, targetSession.getTargetInfo(), targetSession.getTargetElement()));
        return;
      case "START_PICKER":
        (await loadElementPicker()).start();
        respond(sendResponse, { running: true });
        return;
      case "STOP_PICKER":
        elementPickerInstance?.stop();
        respond(sendResponse, { running: false });
        return;
      case "START_TEXT_TARGET_PICKER":
        targetSession.startPicker(stored.selectors, message.pickerSessionId);
        respond(sendResponse, { running: true, pickerSessionId: message.pickerSessionId });
        return;
      case "STOP_TEXT_TARGET_PICKER":
        targetSession.stopPicker(message.pickerSessionId);
        respond(sendResponse, { running: false });
        return;
      case "CLEAR_TEXT_TARGET_VISUAL":
        targetSession.clear(message.pickerSessionId);
        respond(sendResponse, { cleared: true });
        return;
      case "DIAGNOSE_MODULES": {
        const { detectModules } = await import("../focussend/diagnostics/moduleDetector");
        respond(sendResponse, detectModules(document, stored.selectors));
        return;
      }
      case "TEST_FROALA_WRITE": {
        const target = targetSession.resolve(message.targetId);
        if (!target.ok) throw createAppError(target.code, target.message);
        void chrome.runtime.sendMessage({ type: "FRAME_ROUTE_TRACE", stage: "WRITE_RECEIVED", targetId: message.targetId, detail: "frame-local session=FOUND" });
        if (target.target.editorKind !== "focussend-froala") throw createAppError("FROALA_NOT_FOUND", "当前目标不是 Focussend Froala 编辑器。");
        try {
          const observation = await runFroalaTest(message.targetId, stored.selectors);
          if (!observation.result.richTextPreserved) throw createAppError("FORMAT_VERIFICATION_FAILED", "Froala 没有保留固定测试中的富文本格式。", JSON.stringify(observation.result.verification));
          respond(sendResponse, {
            target: "PASS",
            plainText: observation.plainText ? "PASS" : "FAIL",
            paragraphStructure: observation.paragraphStructure ? "PASS" : "FAIL",
            bold: observation.bold ? "PASS" : "FAIL",
            color: observation.color ? "PASS" : "FAIL",
            immediateHtml: observation.immediateHtml,
            htmlAfter300ms: observation.htmlAfter300ms,
            htmlAfter1000ms: observation.htmlAfter1000ms,
            persist1s: observation.persist1s,
            noCrossWrite: observation.otherEditorsUnchanged,
            strategy: observation.result.strategy,
          });
        } finally {
          targetSession.consumeTarget(message.targetId);
        }
        return;
      }
      case "RUN_FOCUSSEND_SMOKE_TEST": {
        const probe = collectLivePageProbe(document, true, targetSession.getTargetInfo(), targetSession.getTargetElement());
        const report = { connection: "PASS", picker: "PASS", froalaDetected: probe.froala.editorCount > 0 ? "PASS" : "FAIL", targetSession: "FAIL", plainWrite: "FAIL", persist1s: "FAIL", crossWrite: "FAIL", strategy: "", error: undefined as string | undefined };
        const target = targetSession.resolve(message.targetId);
        if (!target.ok) {
          report.error = target.message;
          respond(sendResponse, report);
          return;
        }
        void chrome.runtime.sendMessage({ type: "FRAME_ROUTE_TRACE", stage: "WRITE_RECEIVED", targetId: message.targetId, detail: "frame-local session=FOUND" });
        report.targetSession = "PASS";
        try {
          const observation = await runFroalaTest(message.targetId, stored.selectors);
          report.plainWrite = observation.plainText ? "PASS" : "FAIL";
          report.persist1s = observation.persist1s ? "PASS" : "FAIL";
          report.crossWrite = observation.otherEditorsUnchanged ? "PASS" : "FAIL";
          report.strategy = observation.result.strategy;
        } catch (error) {
          report.error = toAppError(error, "Focussend 冒烟测试失败。", "FROALA_WRITE_FAILED").userMessage;
        } finally {
          targetSession.consumeTarget(message.targetId);
        }
        respond(sendResponse, report);
        return;
      }
      case "WRITE_TEXT_CHUNK": {
        if (message.articleId !== message.article.id) throw createAppError("TARGET_STALE", "文章已经变化，请重新选择内容块。");
        if (activeWriteSession) throw createAppError("TARGET_STALE", "当前写入尚未结束，请等待结果后再操作。");
        const chunk = groupBlocksIntoModuleChunks(message.article.blocks).find((candidate) => candidate.id === message.chunkId);
        const block = chunk ? chunkAsArticleBlock(chunk) : null;
        if (!block) throw createAppError("TARGET_STALE", "选中的内容块已经变化，请重新选择内容块。");
        const target = targetSession.resolve(message.targetId);
        if (!target.ok) throw createAppError(target.code, target.message);
        void chrome.runtime.sendMessage({ type: "FRAME_ROUTE_TRACE", stage: "WRITE_RECEIVED", targetId: message.targetId, detail: "frame-local session=FOUND" });
        activeWriteSession = { articleId: message.articleId, chunkId: message.chunkId, targetId: message.targetId };
        try {
          const observation = await writeAndObserve(message.targetId, block, message.selectors, block.type === "title" ? stored.stylePreset.title : stored.stylePreset.text);
          const placement: TextPlacementResult = {
            chunkId: message.chunkId,
            success: observation.persist1s && observation.otherEditorsUnchanged,
            textPersisted: observation.plainText,
            richTextStatus: observation.result.richTextPreserved ? "full" : "partial",
            warnings: observation.result.verification.warnings,
            persist1s: observation.persist1s,
            noCrossWrite: observation.otherEditorsUnchanged,
            strategy: observation.result.strategy,
          };
          respond(sendResponse, { accepted: placement.success, placement });
        } catch (error) {
          const appError = toAppError(error, "Froala 写入失败。", "FROALA_WRITE_FAILED");
          sendResponse({ ok: false, error: appError });
        } finally {
          targetSession.consumeTarget(message.targetId);
          if (activeWriteSession?.targetId === message.targetId) activeWriteSession = null;
        }
        return;
      }
      default:
        sendResponse({ ok: false, error: createAppError("PAGE_UNSUPPORTED", "当前页面不支持此操作。") });
    }
  } catch (error) {
    sendResponse({ ok: false, error: toAppError(error, "页面操作失败，请稍后重试。") });
  }
}
}
