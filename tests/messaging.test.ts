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
    sendMessage.mockRejectedValueOnce(new Error("Could not establish connection. Receiving end does not exist."));
    sendMessage.mockResolvedValueOnce({ ok: true, data: { context: "qd-china" } });
    sendMessage.mockResolvedValueOnce({ ok: true, data: { title: "文章" } });
    executeScript.mockResolvedValue([]);
    const response = await sendToTab(12, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js");
    expect(response.ok).toBe(true);
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 12 }, files: ["qdChinaContent.js"] });
    expect(sendMessage).toHaveBeenCalledTimes(4);
    expect(sendMessage.mock.calls[1]?.[1]).toEqual({ type: "PING" });
    expect(sendMessage.mock.calls[2]?.[1]).toEqual({ type: "PING" });
  });

  it("uses PING without injecting a missing content script", async () => {
    sendMessage.mockRejectedValue(new Error("Could not establish connection. Receiving end does not exist."));
    const response = await pingContentScript(12);
    expect(response.ok).toBe(false);
    expect(response.error?.userMessage).toContain("刷新页面");
    expect(executeScript).not.toHaveBeenCalled();
  });

  it("serializes concurrent fallback injections for the same tab and script", async () => {
    let injected = false;
    sendMessage.mockImplementation(async (_tabId: number, message: { type: string }) => {
      if (!injected && message.type !== "PING") throw new Error("Receiving end does not exist");
      if (!injected && message.type === "PING") throw new Error("Receiving end does not exist");
      return message.type === "PING" ? { ok: true, data: { context: "qd-china" } } : { ok: true, data: { title: "文章" } };
    });
    executeScript.mockImplementation(async () => { injected = true; return []; });
    const responses = await Promise.all([
      sendToTab(99, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js"),
      sendToTab(99, { type: "COLLECT_ARTICLE" }, "qdChinaContent.js"),
    ]);
    expect(responses.every((response) => response.ok)).toBe(true);
    expect(executeScript).toHaveBeenCalledTimes(1);
  });

});
