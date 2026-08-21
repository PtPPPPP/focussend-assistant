import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPersistedTargetRoutes, mutatePersistedTargetRoutes, resetRoutePersistenceForTests, TARGET_ROUTE_TTL_MS } from "../src/background/routePersistence";
import type { ActiveTargetRoute } from "../src/shared/types";

const STORAGE_KEY = "focussend-active-target-routes";
let storage: Record<string, unknown> = {};

function route(targetId: string, updatedAt = new Date().toISOString()): ActiveTargetRoute {
  return {
    targetId,
    pickerSessionId: "picker-1",
    tabId: 10,
    frameId: 4,
    frameUrl: "https://editor.focussend.com/frame",
    createdAt: updatedAt,
    updatedAt,
  };
}

beforeEach(() => {
  storage = {};
  resetRoutePersistenceForTests();
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: {
        local: {
          get: async () => ({ [STORAGE_KEY]: storage[STORAGE_KEY] }),
          set: async (value: Record<string, unknown>) => { storage = { ...storage, ...value }; },
        },
      },
    },
  });
});

afterEach(() => { Reflect.deleteProperty(globalThis, "chrome"); });

describe("persisted target routes", () => {
  it("filters expired routes and keeps fresh routes", async () => {
    storage[STORAGE_KEY] = [
      route("fresh"),
      route("expired", new Date(Date.now() - TARGET_ROUTE_TTL_MS - 1).toISOString()),
    ];
    const routes = await loadPersistedTargetRoutes();
    expect(routes.map((item) => item.targetId)).toEqual(["fresh"]);
    expect((storage[STORAGE_KEY] as ActiveTargetRoute[]).map((item) => item.targetId)).toEqual(["fresh"]);
  });

  it("serializes mutations so concurrent route updates do not overwrite each other", async () => {
    await Promise.all([
      mutatePersistedTargetRoutes((routes) => [...routes, route("one")]),
      mutatePersistedTargetRoutes((routes) => [...routes, route("two")]),
    ]);
    expect((storage[STORAGE_KEY] as ActiveTargetRoute[]).map((item) => item.targetId)).toEqual(["one", "two"]);
  });
});
