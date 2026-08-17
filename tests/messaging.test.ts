import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pingContentScript, sendToTab } from "../src/shared/messaging";

describe("tab messaging", () => {
  const sendMessage = vi.fn();
  const executeScript = vi.fn();

  beforeEach(() => {
    sendMessage.mockReset();
    executeScript.mockReset();
    Object.defineProperty(globalThis, "chrome", {
      configurable: true,
      value: {
        tabs: { sendMessage },
        scripting: { executeScript },
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "chrome");
  });

  it("sends directly when a content script is already available", async () => {
    sendMessage.mockResolvedValue({ ok: true, data: { title: "文章" } });
    const response = await sendToTab(12, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js");
    expect(response.ok).toBe(true);
    expect(executeScript).not.toHaveBeenCalled();
  });

  it("injects the required script and retries after a missing receiver error", async () => {
    sendMessage.mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."));
    sendMessage.mockResolvedValueOnce({ ok: true, data: { title: "文章" } });
    executeScript.mockResolvedValue([]);
    const response = await sendToTab(12, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js");
    expect(response.ok).toBe(true);
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 12 }, files: ["qdChinaContent.js"] });
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it("uses PING without injecting a missing content script", async () => {
    sendMessage.mockRejectedValue(new Error("Could not establish connection. Receiving end does not exist."));
    const response = await pingContentScript(12);
    expect(response.ok).toBe(false);
    expect(response.error?.userMessage).toContain("刷新页面");
    expect(executeScript).not.toHaveBeenCalled();
  });

});
