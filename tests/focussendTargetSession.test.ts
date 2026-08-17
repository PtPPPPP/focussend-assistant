/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { TextTargetSession } from "../src/focussend/targetSession";
import type { ExactWriteTargetInfo, ExactWriteTargetPickFailure, FocussendSelectorConfig } from "../src/shared/types";

const config = { moduleContainer: [".module"], editableArea: ["[contenteditable='true']"] } as FocussendSelectorConfig;

function layout(): void {
  document.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    Object.defineProperty(element, "getBoundingClientRect", { configurable: true, value: () => ({ x: index, y: index, width: 100, height: 24, top: index, left: index, right: index + 100, bottom: index + 24, toJSON: () => ({}) }) });
  });
}

function createSession(picks: ExactWriteTargetInfo[]): TextTargetSession {
  return new TextTargetSession(document, {
    onPicked: (target) => picks.push(target),
    onInvalidated: () => undefined,
    onRejected: (_failure: ExactWriteTargetPickFailure) => undefined,
  });
}

afterEach(() => { document.documentElement.innerHTML = "<head></head><body></body>"; });

describe("TextTargetSession", () => {
  it("keeps the HTMLElement local and exposes no frame identity", () => {
    document.body.innerHTML = "<section class='module'><div id='target' contenteditable='true'>A</div></section>";
    layout();
    const picks: ExactWriteTargetInfo[] = [];
    const session = createSession(picks);
    session.startPicker(config, "session-a");
    (document.querySelector("#target") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(picks).toHaveLength(1);
    expect((picks[0] as unknown as Record<string, unknown>).editable).toBeUndefined();
    expect("frameId" in picks[0]!).toBe(false);
    const resolved = session.resolve(picks[0]!.targetId);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.element.id).toBe("target");
    session.consumeTarget(picks[0]!.targetId);
    expect(session.getTargetInfo()).toBeNull();
    session.destroy();
  });

  it("rejects an unknown target id without performing frame checks", () => {
    document.body.innerHTML = "<section class='module'><div id='target' contenteditable='true'>A</div></section>";
    layout();
    const picks: ExactWriteTargetInfo[] = [];
    const session = createSession(picks);
    session.startPicker(config, "session-old");
    (document.querySelector("#target") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    const target = picks[0]!;
    const mismatch = session.resolve(`${target.targetId}-stale`);
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe("TARGET_NOT_SELECTED");
    session.destroy();
  });

  it("supports five pick/consume cycles without reusing a target", () => {
    document.body.innerHTML = "<section class='module'><div id='one' contenteditable='true'>A</div><div id='two' contenteditable='true'>B</div></section>";
    layout();
    const picks: ExactWriteTargetInfo[] = [];
    const session = createSession(picks);
    for (let index = 0; index < 5; index += 1) {
      const id = index % 2 === 0 ? "one" : "two";
      session.startPicker(config, `session-${index}`);
      (document.querySelector(`#${id}`) as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      const picked = picks[index]!;
      expect(session.resolve(picked.targetId).ok).toBe(true);
      expect(session.consumeTarget(picked.targetId)).toBe(true);
    }
    expect(new Set(picks.map((item) => item.targetId)).size).toBe(5);
    expect(session.getTargetInfo()).toBeNull();
    session.destroy();
  });
});
