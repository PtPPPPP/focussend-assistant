export type AppErrorCode =
  | "FOCUSSEND_NOT_CONNECTED"
  | "CONTENT_SCRIPT_UNAVAILABLE"
  | "FOCUSSEND_FRAME_DISCONNECTED"
  | "FRAME_GONE"
  | "ROUTE_RECOVERY_FAILED"
  | "ARTICLE_EXTRACTION_FAILED"
  | "TARGET_NOT_FOUND"
  | "TARGET_NOT_EDITABLE"
  | "TARGET_HIDDEN"
  | "TARGET_STALE"
  | "WRITE_FAILED"
  | "WRITE_VERIFICATION_FAILED"
  | "IMAGE_DOWNLOAD_FAILED"
  | "PAGE_UNSUPPORTED"
  | "TARGET_NOT_SELECTED"
  | "FROALA_NOT_FOUND"
  | "FROALA_WRITE_FAILED"
  | "WRITE_ROLLED_BACK"
  | "WRITE_TARGET_MISMATCH"
  | "FORMAT_VERIFICATION_FAILED"
  | "PICKER_SESSION_STALE"
  | "STALE_PICKER_SESSION"
  | "OPERATION_FAILED";

export interface AppError {
  code: AppErrorCode;
  userMessage: string;
  debugMessage?: string;
}

export function createAppError(code: AppErrorCode, userMessage: string, debugMessage?: string): AppError {
  return { code, userMessage, ...(debugMessage ? { debugMessage } : {}) };
}

export function toAppError(error: unknown, fallback = "页面操作失败，请稍后重试。", code: AppErrorCode = "OPERATION_FAILED"): AppError {
  if (isAppError(error)) return error;
  const debugMessage = error instanceof Error ? error.message : String(error);
  return createAppError(code, fallback, debugMessage);
}

export function isAppError(value: unknown): value is AppError {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AppError>;
  return typeof candidate.code === "string" && typeof candidate.userMessage === "string";
}
