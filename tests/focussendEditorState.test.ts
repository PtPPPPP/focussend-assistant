/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { changedEditorIndexes, snapshotFroalaEditors } from "../src/focussend/froalaEditorState";

describe("Focussend editor write safety", () => {
  it("detects a sibling editor change and ignores only the selected editor", () => {
    document.body.innerHTML = `<div class="fr-element fr-view" contenteditable="true">A</div><div class="fr-element fr-view" contenteditable="true">B</div>`;
    const before = snapshotFroalaEditors(document);
    const target = before[0]!.element;
    target.innerHTML = "written";
    (document.querySelectorAll(".fr-element")[1] as HTMLElement).innerHTML = "unexpected";
    const after = snapshotFroalaEditors(document);
    expect(changedEditorIndexes(before, after, target, target)).toEqual([1]);
  });
});
