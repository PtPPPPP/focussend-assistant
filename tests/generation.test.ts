import { describe, expect, it } from "vitest";
import { GenerationGate } from "../src/shared/generation";

describe("async generation guard", () => {
  it("accepts the newest request and rejects a late older response", () => {
    const gate = new GenerationGate();
    const requestA = gate.next();
    const requestB = gate.next();
    expect(gate.isCurrent(requestB)).toBe(true);
    expect(gate.isCurrent(requestA)).toBe(false);
  });
});
