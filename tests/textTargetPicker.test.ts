/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { createTextTargetPicker } from "../src/focussend/textTargetPicker";
import type { ExactWriteTarget, ExactWriteTargetPickFailure, FocussendSelectorConfig } from "../src/shared/types";

const config = { moduleContainer: [".module"], editableArea: ["[contenteditable='true']"] } as FocussendSelectorConfig;

afterEach(() => { document.documentElement.innerHTML = "<head></head><body></body>"; });

function giveLayout(): void {
  document.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    Object.defineProperty(element, "getBoundingClientRect", { configurable: true, value: () => ({ x: index, y: index, width: 120, height: 24, top: index, left: index, right: index + 120, bottom: index + 24, toJSON: () => ({}) }) });
  });
}

describe("TextTargetPicker", () => {
  it("does not intercept page clicks while inactive", () => {
    document.body.innerHTML = "<button id='native'>原生按钮</button>";
    const picker = createTextTargetPicker(document, () => undefined);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.querySelector("#native")?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    picker.destroy();
  });

  it("returns the exact editable containing a clicked span", () => {
    document.body.innerHTML = "<section class='module'><div contenteditable='true'><span>First</span></div></section>";
    giveLayout();
    const picks: ExactWriteTarget[] = [];
    const picker = createTextTargetPicker(document, (target) => picks.push(target));
    const span = document.querySelector("span") as HTMLSpanElement;
    picker.start(config);
    span.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 20, clientY: 20 }));
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    span.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(picks).toHaveLength(1);
    expect(picks[0]?.editable).toBe(document.querySelector("[contenteditable='true']"));
    expect(picks[0]?.module).toBe(document.querySelector(".module"));
    expect(picker.isRunning()).toBe(false);
    picker.destroy();
  });

  it("keeps two editables isolated", () => {
    document.body.innerHTML = "<section class='module'><div contenteditable='true'><span>A</span></div><div contenteditable='true'><span>B</span></div></section>";
    giveLayout();
    const picks: ExactWriteTarget[] = [];
    const picker = createTextTargetPicker(document, (target) => picks.push(target));
    picker.start(config);
    (document.querySelectorAll("span")[1] as HTMLSpanElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(picks).toHaveLength(1);
    expect(picks[0]?.editable.textContent).toBe("B");
    picker.destroy();
  });

  it("rejects an ambiguous blank module", () => {
    document.body.innerHTML = "<section class='module'><div contenteditable='true'>A</div><div contenteditable='true'>B</div></section>";
    giveLayout();
    const failures: ExactWriteTargetPickFailure[] = [];
    const picker = createTextTargetPicker(document, () => undefined, undefined, (failure) => failures.push(failure));
    picker.start(config);
    (document.querySelector(".module") as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(failures).toHaveLength(1);
    expect(picker.isRunning()).toBe(false);
    picker.destroy();
  });

  it("cancels cleanly and can be started again", () => {
    document.body.innerHTML = "<section class='module'>target</section>";
    const picker = createTextTargetPicker(document, () => undefined);
    expect(picker.isObserverActive()).toBe(false);
    picker.start(config);
    expect(picker.isObserverActive()).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(picker.isRunning()).toBe(false);
    expect(picker.isObserverActive()).toBe(false);
    picker.start(config);
    expect(picker.isObserverActive()).toBe(true);
    expect(picker.isRunning()).toBe(true);
    picker.stop();
    expect(picker.isRunning()).toBe(false);
    expect(picker.isObserverActive()).toBe(false);
    picker.destroy();
  });

  it("positions the blue overlay from the editable, not the module", () => {
    document.body.innerHTML = "<section class='module'><div id='editable' contenteditable='true'><span>Target</span></div></section>";
    const module = document.querySelector(".module") as HTMLElement;
    const editable = document.querySelector("#editable") as HTMLElement;
    const span = document.querySelector("span") as HTMLSpanElement;
    Object.defineProperty(module, "getBoundingClientRect", { configurable: true, value: () => ({ x: 10, y: 10, width: 500, height: 200, top: 10, left: 10, right: 510, bottom: 210, toJSON: () => ({}) }) });
    Object.defineProperty(editable, "getBoundingClientRect", { configurable: true, value: () => ({ x: 30, y: 40, width: 280, height: 32, top: 40, left: 30, right: 310, bottom: 72, toJSON: () => ({}) }) });
    Object.defineProperty(span, "getBoundingClientRect", { configurable: true, value: () => ({ x: 35, y: 45, width: 80, height: 20, top: 45, left: 35, right: 115, bottom: 65, toJSON: () => ({}) }) });
    const picker = createTextTargetPicker(document, () => undefined);
    picker.start(config);
    span.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 40, clientY: 50 }));
    const overlay = [...document.querySelectorAll<HTMLDivElement>("div")].find((element) => element.style.width === "280px" && element.style.height === "32px" && element.style.display === "block");
    expect(overlay?.style.left).toBe("30px");
    picker.destroy();
  });
});
