import type { ExactWriteTarget, ExactWriteTargetInfo, ExactWriteTargetPickFailure, FocussendSelectorConfig } from "../shared/types";
import { resolveActiveTarget, toExactWriteTargetInfo } from "./exactWriteTarget";
import { createTextTargetPicker, type TextTargetPicker } from "./textTargetPicker";

export interface TargetSessionCallbacks {
  onPicked: (data: ExactWriteTargetInfo, pickerSessionId: string) => void;
  onInvalidated: (targetId: string | undefined, pickerSessionId?: string) => void;
  onRejected: (failure: ExactWriteTargetPickFailure) => void;
}

export type ActiveTargetResult =
  | { ok: true; target: ExactWriteTarget; element: HTMLElement }
  | { ok: false; code: "TARGET_NOT_SELECTED" | "TARGET_STALE" | "TARGET_NOT_EDITABLE" | "TARGET_NOT_FOUND" | "TARGET_HIDDEN" | "FROALA_NOT_FOUND"; message: string };

export class TextTargetSession {
  private readonly picker: TextTargetPicker;
  private activeTarget: ExactWriteTarget | null = null;
  private pickerSessionId: string | null = null;

  constructor(private readonly document: Document, private readonly callbacks: TargetSessionCallbacks) {
    this.picker = createTextTargetPicker(
      document,
      (target) => this.handlePicked(target),
      (targetId) => callbacks.onInvalidated(targetId, this.pickerSessionId ?? undefined),
      (failure) => callbacks.onRejected({ ...failure, pickerSessionId: this.pickerSessionId ?? "" }),
    );
  }

  startPicker(config: FocussendSelectorConfig, pickerSessionId: string): void {
    this.resetTarget();
    this.pickerSessionId = pickerSessionId;
    this.picker.clearSelection();
    this.picker.start(config);
  }

  stopPicker(pickerSessionId?: string): boolean {
    if (pickerSessionId && this.pickerSessionId !== pickerSessionId) return false;
    this.picker.stop();
    return true;
  }

  clear(pickerSessionId?: string): boolean {
    if (pickerSessionId && this.pickerSessionId !== pickerSessionId) return false;
    this.picker.stop();
    this.picker.clearSelection();
    this.resetTarget();
    this.pickerSessionId = null;
    return true;
  }

  showResult(targetId: string, status: "success" | "error"): boolean {
    if (this.activeTarget?.targetId !== targetId) return false;
    this.picker.showResult(status);
    return true;
  }

  resolve(targetId: string): ActiveTargetResult {
    const target = this.activeTarget;
    if (!target || target.targetId !== targetId) return { ok: false, code: "TARGET_NOT_SELECTED", message: "尚未选择写入位置，请先选择一个 Froala 编辑器。" };
    const resolved = resolveActiveTarget(target);
    if (!resolved.ok) {
      return { ok: false, code: resolved.code, message: resolved.message };
    }
    return { ok: true, target, element: resolved.element };
  }

  consumeTarget(targetId: string): boolean {
    if (this.activeTarget?.targetId !== targetId) return false;
    this.picker.clearSelection();
    this.resetTarget();
    this.pickerSessionId = null;
    return true;
  }

  getTargetInfo(): ExactWriteTargetInfo | null {
    return this.activeTarget ? toExactWriteTargetInfo(this.activeTarget) : null;
  }

  getTargetElement(): HTMLElement | null { return this.activeTarget?.editable ?? null; }

  getPickerSessionId(): string | null { return this.pickerSessionId; }
  isRunning(): boolean { return this.picker.isRunning(); }

  destroy(): void {
    this.picker.destroy();
    this.reset();
  }

  reset(): void {
    this.picker.stop();
    this.picker.clearSelection();
    this.resetTarget();
    this.pickerSessionId = null;
  }

  private handlePicked(target: ExactWriteTarget): void {
    if (!this.pickerSessionId) return;
    this.activeTarget = target;
    this.callbacks.onPicked(toExactWriteTargetInfo(target), this.pickerSessionId);
  }

  private resetTarget(): void { this.activeTarget = null; }
}
