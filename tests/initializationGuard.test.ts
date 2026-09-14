import { describe, expect, it } from "vitest";
import { claimInitializationSlot } from "../src/content/initializationGuard";

describe("content script initialization guard", () => {
  it("allows one initialization per global marker", () => {
    const scope: Record<PropertyKey, unknown> = {};
    expect(claimInitializationSlot(scope, "test-content-v1")).toBe(true);
    expect(claimInitializationSlot(scope, "test-content-v1")).toBe(false);
    expect(claimInitializationSlot(scope, "another-content-v1")).toBe(true);
  });
});
