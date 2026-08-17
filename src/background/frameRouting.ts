import { createAppError } from "../shared/errors";
import type { ActiveTargetRoute, ContentScriptPing, FrameRouteInspector, RuntimeMessage, RuntimeResponse } from "../shared/types";

interface PickerSession {
  id: string;
  tabId: number;
  status: "active" | "selected" | "cancelled";
  winner?: ActiveTargetRoute;
}

export type TargetSelectionResult =
  | { ok: true; route: ActiveTargetRoute }
  | { ok: false; reason: "STALE_PICKER_SESSION" };

export class FrameRouteRegistry {
  private readonly pickerSessions = new Map<number, PickerSession>();
  private readonly routes = new Map<string, ActiveTargetRoute>();
  private readonly inspectors = new Map<number, FrameRouteInspector>();

  startPicker(tabId: number, pickerSessionId: string): PickerSession {
    this.clearRoutesForTab(tabId);
    const session: PickerSession = { id: pickerSessionId, tabId, status: "active" };
    this.pickerSessions.set(tabId, session);
    this.inspectors.set(tabId, {
      pickerSessionId,
      targetId: null,
      selectedFrom: null,
      writeRoutedTo: null,
      result: "PENDING",
    });
    return session;
  }

  selectTarget(input: { pickerSessionId: string; targetId: string; tabId: number; senderFrameId: number; senderUrl: string }): TargetSelectionResult {
    const session = this.pickerSessions.get(input.tabId);
    if (!session || session.id !== input.pickerSessionId || session.status !== "active") return { ok: false, reason: "STALE_PICKER_SESSION" };
    const route: ActiveTargetRoute = {
      targetId: input.targetId,
      pickerSessionId: input.pickerSessionId,
      tabId: input.tabId,
      frameId: input.senderFrameId,
      frameUrl: input.senderUrl,
      createdAt: new Date().toISOString(),
    };
    session.status = "selected";
    session.winner = route;
    this.routes.set(route.targetId, route);
    this.inspectors.set(input.tabId, {
      pickerSessionId: input.pickerSessionId,
      targetId: input.targetId,
      selectedFrom: { tabId: input.tabId, frameId: input.senderFrameId, url: input.senderUrl },
      writeRoutedTo: null,
      result: "PENDING",
    });
    return { ok: true, route };
  }

  getRoute(targetId: string): ActiveTargetRoute | null {
    return this.routes.get(targetId) ?? null;
  }

  beginWrite(targetId: string): ActiveTargetRoute | null {
    const route = this.getRoute(targetId);
    if (!route) return null;
    const inspector = this.inspectors.get(route.tabId);
    if (inspector) {
      this.inspectors.set(route.tabId, {
        ...inspector,
        writeRoutedTo: { tabId: route.tabId, frameId: route.frameId },
        result: "PENDING",
      });
    }
    return route;
  }

  finishRoute(targetId: string, result: "PASS" | "FAIL", detail?: string): ActiveTargetRoute | null {
    const route = this.routes.get(targetId) ?? null;
    if (!route) return null;
    this.routes.delete(targetId);
    const session = this.pickerSessions.get(route.tabId);
    if (session?.winner?.targetId === targetId) this.pickerSessions.delete(route.tabId);
    const inspector = this.inspectors.get(route.tabId);
    if (inspector) this.inspectors.set(route.tabId, { ...inspector, result, ...(detail ? { detail } : {}) });
    return route;
  }

  invalidateTarget(targetId: string): ActiveTargetRoute | null {
    return this.finishRoute(targetId, "FAIL", "Target invalidated");
  }

  cancelPicker(tabId: number, pickerSessionId?: string): void {
    const session = this.pickerSessions.get(tabId);
    if (!session || pickerSessionId && session.id !== pickerSessionId) return;
    session.status = "cancelled";
    if (session.winner) this.routes.delete(session.winner.targetId);
    this.pickerSessions.delete(tabId);
    const inspector = this.inspectors.get(tabId);
    if (inspector) this.inspectors.set(tabId, { ...inspector, result: "CANCELLED" });
  }

  clearTab(tabId: number): void {
    this.clearRoutesForTab(tabId);
    this.pickerSessions.delete(tabId);
    this.inspectors.delete(tabId);
  }

  getPickerSessionId(tabId: number): string | null {
    return this.pickerSessions.get(tabId)?.id ?? null;
  }

  getInspector(tabId: number): FrameRouteInspector | null {
    return this.inspectors.get(tabId) ?? null;
  }

  private clearRoutesForTab(tabId: number): void {
    for (const [targetId, route] of this.routes) {
      if (route.tabId === tabId) this.routes.delete(targetId);
    }
  }
}

export type ExactFrameSender = <T>(tabId: number, message: RuntimeMessage, options: { frameId: number }) => Promise<T>;

export function sendToTargetRoute<T>(send: ExactFrameSender, route: ActiveTargetRoute, message: RuntimeMessage): Promise<T> {
  return send<T>(route.tabId, message, { frameId: route.frameId });
}

export async function assertTargetRouteConnected(send: ExactFrameSender, route: ActiveTargetRoute): Promise<void> {
  try {
    const ping = await sendToTargetRoute<RuntimeResponse<ContentScriptPing>>(send, route, { type: "PING" });
    if (ping?.ok && ping.data?.context === "focussend") return;
  } catch {
    // Normalize browser receiver errors to the route-layer connection error below.
  }
  throw createAppError("FOCUSSEND_FRAME_DISCONNECTED", "Focussend 页面连接已失效，请刷新页面后重新选择位置。");
}
