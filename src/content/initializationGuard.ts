export function claimInitializationSlot(scope: Record<PropertyKey, unknown>, key: string): boolean {
  const marker = Symbol.for(key);
  if (scope[marker]) return false;
  Object.defineProperty(scope, marker, { configurable: false, enumerable: false, value: true, writable: false });
  return true;
}
