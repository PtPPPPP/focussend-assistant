import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../src");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

describe("architecture boundaries", () => {
  it("keeps the production content script independent from removed automation and diagnostics", () => {
    const contentScript = read("content/focussendContentScript.ts");
    expect(contentScript).not.toContain("experimental");
    expect(contentScript).not.toMatch(/import\s+.*from\s+["']\.\.\/focussend\/diagnostics/);
  });

  it("keeps the default workflow free of module duplication and persisted snapshots", () => {
    const production = ["content", "focussend", "shared", "sidepanel"].flatMap((directory) => {
      const files = directory === "focussend" ? ["focussend/exactWriteTarget.ts", "focussend/layoutSession.ts", "focussend/moduleWriter.ts"] : [];
      return files;
    }).map(read).join("\n");
    expect(production).not.toContain("duplicateFromSelectedModule");
    const storage = read("shared/storage.ts");
    const types = read("shared/types.ts");
    expect(storage).not.toContain("saveSnapshot");
    expect(types).not.toContain("ElementSnapshot");
    expect(types).not.toContain("taskMode");
    expect(types).not.toContain("currentIndex");
    expect(types).not.toContain("NEXT_CHUNK");
    expect(types).not.toContain("ADVANCE_TASK");
  });

  it("does not use a global Froala selector as an implicit target", () => {
    expect(read("focussend/exactWriteTarget.ts")).not.toContain("document.querySelector(\".fr-element.fr-view\")");
  });

  it("keeps target ownership in the content-script frame", () => {
    const types = read("shared/types.ts");
    const contentScript = read("content/focussendContentScript.ts");
    expect(types).toContain('export interface FrameLocalTarget');
    const frameLocalTarget = types.match(/interface FrameLocalTarget \{([^}]*)\}/)?.[1] ?? "";
    const targetInfo = types.match(/interface ExactWriteTargetInfo \{([^}]*)\}/)?.[1] ?? "";
    expect(frameLocalTarget).not.toContain("frameId");
    expect(frameLocalTarget).not.toContain("frameUrl");
    expect(targetInfo).not.toContain("frameId");
    expect(targetInfo).not.toContain("frameUrl");
    expect(types).not.toContain('target: ExactWriteTarget; articleId');
    expect(contentScript).not.toContain("validateExactWriteTarget");
    expect(read("focussend/targetSession.ts")).toContain("HTMLElement");
  });

  it("keeps text placement results in the direct shape consumed by the side panel", () => {
    const contentScript = read("content/focussendContentScript.ts");
    expect(contentScript).toContain("respond(sendResponse, placement);");
    expect(contentScript).not.toContain("accepted: placement.success");
  });

  it("keeps frame routing exclusively in the background", () => {
    const sidePanel = read("sidepanel/App.ts");
    const contentScript = read("content/focussendContentScript.ts");
    const background = read("background/serviceWorker.ts");
    expect(sidePanel).not.toContain("sendToFrame");
    expect(sidePanel).not.toContain("target.frameId");
    expect(contentScript).not.toContain("frameId: 0");
    expect(contentScript).not.toContain("FRAME_MISMATCH");
    expect(background).toContain("sender.frameId");
    expect(background).toContain("sendToTargetRoute");
    expect(background).toContain("assertTargetRouteConnected");
    expect(background).toContain("sendToTargetRoute");
    expect(read("background/frameRouting.ts")).toContain("{ frameId: route.frameId }");
  });
});
