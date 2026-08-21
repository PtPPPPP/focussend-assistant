import type { ActiveTargetRoute } from "../shared/types";

export const TARGET_ROUTE_TTL_MS = 15 * 60 * 1000;
const STORAGE_KEY = "focussend-active-target-routes";

function storageArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || !chrome.storage) return null;
  return chrome.storage.session ?? chrome.storage.local ?? null;
}

function isRoute(value: unknown): value is ActiveTargetRoute {
  if (!value || typeof value !== "object") return false;
  const route = value as Partial<ActiveTargetRoute>;
  return typeof route.targetId === "string"
    && typeof route.pickerSessionId === "string"
    && typeof route.tabId === "number"
    && typeof route.frameId === "number"
    && typeof route.frameUrl === "string"
    && typeof route.createdAt === "string"
    && typeof route.updatedAt === "string";
}

function isFresh(route: ActiveTargetRoute, now: number): boolean {
  const updatedAt = Date.parse(route.updatedAt);
  return Number.isFinite(updatedAt) && now - updatedAt <= TARGET_ROUTE_TTL_MS;
}

async function readRoutes(): Promise<ActiveTargetRoute[]> {
  const area = storageArea();
  if (!area) return [];
  const result = await area.get(STORAGE_KEY) as Record<string, unknown>;
  const value = result[STORAGE_KEY];
  return Array.isArray(value) ? value.filter(isRoute) : [];
}

async function writeRoutes(routes: ActiveTargetRoute[]): Promise<void> {
  const area = storageArea();
  if (area) await area.set({ [STORAGE_KEY]: routes });
}

let writeQueue: Promise<void> = Promise.resolve();

export async function loadPersistedTargetRoutes(now = Date.now()): Promise<ActiveTargetRoute[]> {
  const routes = await readRoutes();
  const fresh = routes.filter((route) => isFresh(route, now));
  if (fresh.length !== routes.length) await writeRoutes(fresh);
  return fresh;
}

export function mutatePersistedTargetRoutes(mutator: (routes: ActiveTargetRoute[]) => ActiveTargetRoute[]): Promise<ActiveTargetRoute[]> {
  const operation = writeQueue.then(async () => {
    const current = await loadPersistedTargetRoutes();
    const next = mutator(current);
    await writeRoutes(next);
    return next;
  });
  writeQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export function resetRoutePersistenceForTests(): void {
  writeQueue = Promise.resolve();
}
