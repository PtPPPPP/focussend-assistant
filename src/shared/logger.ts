import { appendLogs } from "./storage";
import type { AppError } from "./errors";
import type { LogEntry } from "./types";

function createEntry(level: LogEntry["level"], message: string): LogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    level,
    message,
    createdAt: new Date().toISOString(),
  };
}

export async function log(level: LogEntry["level"], message: string): Promise<void> {
  const entry = createEntry(level, message);
  console[level === "ERROR" ? "error" : level === "WARN" ? "warn" : "log"](`[${level}] ${message}`);
  await appendLogs([entry]);
}

export const logger = {
  info: (message: string) => log("INFO", message),
  warn: (message: string) => log("WARN", message),
  error: (error: string | AppError) => log("ERROR", typeof error === "string" ? error : `[${error.code}] ${error.userMessage}`),
  debug: (message: string) => log("DEBUG", message),
};
