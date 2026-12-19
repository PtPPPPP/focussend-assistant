import { afterEach, describe, expect, it, vi } from "vitest";
import { browserDownloads, waitForDownload } from "../src/background/downloadStatus";

const path = "QD推送图片/主题/01.png";
const completed = {
  id: 7, state: "complete", exists: true, byExtensionId: "assistant",
  filename: "C:\\Downloads\\QD推送图片\\主题\\01 (1).png",
};

function mockDownloads() {
  const downloads = { search: vi.fn(), removeFile: vi.fn() };
  vi.stubGlobal("chrome", { runtime: { id: "assistant" }, downloads });
  return downloads;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("browser download confirmation", () => {
  it("handles immediate completion and stores the actual relative filename", async () => {
    const { search } = mockDownloads();
    search.mockResolvedValue([completed]);
    await expect(waitForDownload(7, path)).resolves.toBe("QD推送图片/主题/01 (1).png");
    expect(search).toHaveBeenCalledWith({ id: 7 });
  });

  it("waits for the browser to report completion", async () => {
    vi.useFakeTimers();
    const { search } = mockDownloads();
    search.mockResolvedValueOnce([{ state: "in_progress" }]).mockResolvedValueOnce([completed]);
    const result = waitForDownload(7, path);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toContain("01 (1).png");
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("times out without treating a paused task as complete", async () => {
    vi.useFakeTimers();
    mockDownloads().search.mockResolvedValue([{ state: "in_progress" }]);
    const result = expect(waitForDownload(7, path)).rejects.toThrow("超时");
    await vi.advanceTimersByTimeAsync(60_000);
    await result;
  });

  it("rejects missing, interrupted, removed and redirected files", async () => {
    const { search } = mockDownloads();
    search.mockResolvedValueOnce([]).mockResolvedValueOnce([{ state: "interrupted", error: "USER_CANCELED" }])
      .mockResolvedValueOnce([{ ...completed, exists: false }]).mockResolvedValueOnce([{ ...completed, filename: "/other/01.png" }]);
    for (const reason of ["记录已丢失", "USER_CANCELED", "已不存在", "保存位置发生变化"]) {
      await expect(waitForDownload(7, path)).rejects.toThrow(reason);
    }
  });

  it("requires matching ownership and path before removing a file", async () => {
    const { search, removeFile } = mockDownloads();
    const actualPath = "QD推送图片/主题/01 (1).png";
    search.mockResolvedValueOnce([{ ...completed, byExtensionId: "other" }]).mockResolvedValue([completed]);
    await expect(browserDownloads.removeFile(7, actualPath)).rejects.toThrow("跳过清理");
    await expect(browserDownloads.removeFile(7, path)).rejects.toThrow("跳过清理");
    expect(removeFile).not.toHaveBeenCalled();
    await browserDownloads.removeFile(7, actualPath);
    expect(removeFile).toHaveBeenCalledWith(7);
  });
});
