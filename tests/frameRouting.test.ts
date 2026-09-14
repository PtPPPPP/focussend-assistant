import { describe, expect, it, vi } from "vitest";
import { assertTargetRouteConnected, FrameRouteRegistry, sendToTargetRoute } from "../src/background/frameRouting";

function select(registry: FrameRouteRegistry, pickerSessionId: string, targetId: string, frameId: number, tabId = 10) {
  return registry.selectTarget({ pickerSessionId, targetId, tabId, senderFrameId: frameId, senderUrl: `https://editor.focussend.com/frame-${frameId}` });
}

describe("Background frame routing", () => {
  it("creates a route only from the frame id supplied by the message sender", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-a");
    const result = select(registry, "picker-a", "target-a", 3);
    expect(result.ok).toBe(true);
    expect(registry.getRoute("target-a")?.frameId).toBe(3);
  });

  it("ignores a frame id self-reported by the content script", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-a");
    const untrustedMessage = { pickerSessionId: "picker-a", targetId: "target-a", tabId: 10, senderFrameId: 3, senderUrl: "https://editor.focussend.com/", frameId: 99 };
    const result = registry.selectTarget(untrustedMessage);
    expect(result.ok).toBe(true);
    expect(registry.getRoute("target-a")?.frameId).toBe(3);
  });

  it("routes PING and WRITE to the exact selected frame without broadcasting", async () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-a");
    const selected = select(registry, "picker-a", "target-a", 7);
    if (!selected.ok) throw new Error("selection failed");
    const send = vi.fn().mockResolvedValue({ ok: true });
    await sendToTargetRoute(send, selected.route, { type: "PING" });
    await sendToTargetRoute(send, selected.route, { type: "TEST_FROALA_WRITE", targetId: "target-a" });
    expect(send).toHaveBeenNthCalledWith(1, 10, { type: "PING" }, { frameId: 7 });
    expect(send).toHaveBeenNthCalledWith(2, 10, { type: "TEST_FROALA_WRITE", targetId: "target-a" }, { frameId: 7 });
  });

  it("returns a connection error when the exact-frame PING has no receiver", async () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-a");
    const selected = select(registry, "picker-a", "target-a", 8);
    if (!selected.ok) throw new Error("selection failed");
    const send = vi.fn().mockRejectedValue(new Error("Receiving end does not exist"));
    await expect(assertTargetRouteConnected(send, selected.route)).rejects.toMatchObject({ code: "FRAME_GONE" });
    expect(send).toHaveBeenCalledWith(10, { type: "PING" }, { frameId: 8 });
  });

  it("accepts only the first picker result across frames", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-a");
    expect(select(registry, "picker-a", "target-first", 1).ok).toBe(true);
    expect(select(registry, "picker-a", "target-second", 4)).toEqual({ ok: false, reason: "STALE_PICKER_SESSION" });
    expect(registry.getRoute("target-second")).toBeNull();
  });

  it("deletes the one-shot route after every terminal result", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-pass");
    select(registry, "picker-pass", "target-pass", 2);
    registry.finishRoute("target-pass", "PASS");
    expect(registry.getRoute("target-pass")).toBeNull();

    registry.startPicker(10, "picker-fail");
    select(registry, "picker-fail", "target-fail", 5);
    registry.finishRoute("target-fail", "FAIL", "disconnected");
    expect(registry.getRoute("target-fail")).toBeNull();
  });

  it("invalidates old targets when a new picker session starts", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-old");
    select(registry, "picker-old", "target-old", 1);
    registry.startPicker(10, "picker-new");
    expect(registry.getRoute("target-old")).toBeNull();
    expect(select(registry, "picker-old", "late-target", 1)).toEqual({ ok: false, reason: "STALE_PICKER_SESSION" });
    expect(select(registry, "picker-new", "target-new", 4).ok).toBe(true);
  });

  it("supports repeated placements that move between different frames", () => {
    const registry = new FrameRouteRegistry();
    const sequence = [
      { picker: "p1", target: "chunk-5-a", frame: 3 },
      { picker: "p2", target: "chunk-1", frame: 1 },
      { picker: "p3", target: "chunk-5-b", frame: 4 },
    ];
    for (const item of sequence) {
      registry.startPicker(10, item.picker);
      select(registry, item.picker, item.target, item.frame);
      expect(registry.beginWrite(item.target)?.frameId).toBe(item.frame);
      registry.finishRoute(item.target, "PASS");
      expect(registry.getRoute(item.target)).toBeNull();
    }
  });

  it("restores a lightweight route after the in-memory registry is recreated", async () => {
    const original = new FrameRouteRegistry();
    original.startPicker(10, "picker-recover");
    const selected = select(original, "picker-recover", "target-recover", 6);
    if (!selected.ok) throw new Error("selection failed");

    const restarted = new FrameRouteRegistry();
    expect(restarted.restoreRoute(selected.route)).toBe(true);
    const send = vi.fn().mockResolvedValue({ ok: true, data: { context: "focussend", url: selected.route.frameUrl, isTopFrame: false } });
    await assertTargetRouteConnected(send, restarted.getRoute("target-recover")!);
    expect(restarted.beginWrite("target-recover")?.frameId).toBe(6);
  });

  it("rejects an expired persisted route", () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-expired");
    const selected = select(registry, "picker-expired", "target-expired", 6);
    if (!selected.ok) throw new Error("selection failed");
    const expired = { ...selected.route, updatedAt: new Date(Date.now() - 20 * 60 * 1000).toISOString() };
    expect(new FrameRouteRegistry().restoreRoute(expired)).toBe(false);
  });

  it("reports route recovery failure when the frame navigated to another origin", async () => {
    const registry = new FrameRouteRegistry();
    registry.startPicker(10, "picker-origin");
    const selected = select(registry, "picker-origin", "target-origin", 6);
    if (!selected.ok) throw new Error("selection failed");
    const send = vi.fn().mockResolvedValue({ ok: true, data: { context: "focussend", url: "https://other.example/editor", isTopFrame: false } });
    await expect(assertTargetRouteConnected(send, selected.route)).rejects.toMatchObject({ code: "ROUTE_RECOVERY_FAILED" });
  });
});
