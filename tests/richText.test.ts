/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { qdChinaAdapter } from "../src/sites/qdChinaAdapter";
import { buildRichTextPayload, createFormatPipelineDiagnostics, parseRichTextDocument, sanitizeRichTextHtml } from "../src/shared/richText";
import { loadStoredState, resetStoredStateForTests, saveStoredState } from "../src/shared/storage";
import { verifyRichText, withPersistentFontSize, writeRichTextToExactTarget } from "../src/focussend/moduleWriter";
import { DEFAULT_FOCUSSEND_SELECTORS } from "../src/config/focussendSelectors";
import { DEFAULT_EMAIL_STYLE_PRESET } from "../src/config/emailStylePreset";

function fixture(name: string): string { return readFileSync(resolve(__dirname, "fixtures", name), "utf8"); }

const block = {
  id: "rich-1", type: "paragraph" as const, text: "普通文字 加粗文字 红色文字 产品链接 斜体文字 下划线文字",
  html: "普通文字 <strong>加粗文字</strong> <span style='color:#c00000;position:relative'>红色文字</span> <a href='https://example.com'>产品链接</a> <em>斜体文字</em> <u>下划线文字</u>", enabled: true,
};

describe("rich text pipeline", () => {
  it("采集 QD 正文时保留允许的 inline HTML", () => {
    const dom = new JSDOM(fixture("qd-rich-text.html"), { url: "https://www.qd-china.com/zh/news/detail/2608071" });
    const article = qdChinaAdapter.extractArticle(dom.window.document);
    const html = article.blocks.find((item) => item.type === "paragraph")?.html ?? "";
    expect(html).toContain("<strong>加粗文字</strong>");
    expect(html).toContain("color:#c00000");
    expect(html).toContain("href=\"https://example.com\"");
    expect(html).toContain("<em>斜体文字</em>");
    expect(html).toContain("<u>下划线文字</u>");
  });

  it("清洗只移除危险和布局样式，AST 保留五种 mark", () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const html = sanitizeRichTextHtml(`${block.html}<script>alert(1)</script>`, dom.window.document);
    expect(html).not.toContain("position");
    expect(html).not.toContain("script");
    const document = parseRichTextDocument(html, dom.window.document);
    expect(document.spans.flatMap((span) => span.marks.map((mark) => mark.type))).toEqual(expect.arrayContaining(["bold", "color", "link", "italic", "underline"]));
  });

  it("保留段落边界和安全缩进样式", () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const html = sanitizeRichTextHtml('<p style="text-indent:2em;margin-left:12px;position:absolute">第一段</p><p>第二段</p>', dom.window.document);
    expect(html).toBe('<p style="text-indent:2em;margin-left:12px">第一段</p><p>第二段</p>');
    const payload = buildRichTextPayload({ id: "paragraphs", type: "paragraph", text: "第一段\n\n第二段", html, enabled: true }, dom.window.document);
    expect(payload.text).toBe("第一段\n\n第二段");
    expect(payload.html).toContain("</p><p>");
  });

  it("保留有序和无序列表的 HTML 语义", () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const html = sanitizeRichTextHtml("<ul><li>项目一</li><li><strong>项目二</strong></li></ul><ol><li>步骤一</li></ol>", dom.window.document);
    expect(html).toContain("<ul><li>项目一</li><li><strong>项目二</strong></li></ul>");
    expect(html).toContain("<ol><li>步骤一</li></ol>");
  });

  it("写入 Froala 后仍保留多段结构和首行缩进", async () => {
    const dom = new JSDOM(fixture("focussend-rich-editor.html"), { url: "https://main.focussend.com/editor" });
    const editable = dom.window.document.querySelector<HTMLElement>(".fr-element.fr-view") as HTMLElement;
    const payload = buildRichTextPayload({ id: "paragraphs", type: "paragraph", text: "第一段\n\n第二段", html: '<p style="text-indent:2em">第一段</p><p>第二段</p>', enabled: true }, dom.window.document);
    const result = await writeRichTextToExactTarget(editable, payload, DEFAULT_FOCUSSEND_SELECTORS);
    expect(result.verification.textMatched).toBe(true);
    expect(editable.querySelectorAll("p")).toHaveLength(2);
    expect(editable.querySelector("p")?.getAttribute("style")).toBe("text-indent:2em");
  });

  it("将正文 12px 写入最终 HTML，并移除会覆盖它的旧局部字号", async () => {
    const dom = new JSDOM(fixture("focussend-rich-editor.html"), { url: "https://main.focussend.com/editor" });
    const editable = dom.window.document.querySelector<HTMLElement>(".fr-element.fr-view") as HTMLElement;
    const payload = buildRichTextPayload({ id: "font", type: "paragraph", text: "红色加粗正文", html: '<p><span style="font-size:18px;color:#c00000"><strong>红色加粗正文</strong></span></p>', enabled: true }, dom.window.document);
    const result = await writeRichTextToExactTarget(editable, payload, DEFAULT_FOCUSSEND_SELECTORS, DEFAULT_EMAIL_STYLE_PRESET.text);
    const savedHtml = editable.innerHTML;
    const reloaded = dom.window.document.createElement("div");
    reloaded.innerHTML = savedHtml;
    expect(result.htmlInserted).toContain("font-size: 12px");
    expect(reloaded.querySelector<HTMLElement>("p")?.style.fontSize).toBe("12px");
    expect(reloaded.querySelector<HTMLElement>("span")?.style.fontSize).toBe("");
    expect(reloaded.querySelector<HTMLElement>("span")?.style.color).toBe("rgb(192, 0, 0)");
    expect(reloaded.querySelector("strong")?.textContent).toBe("红色加粗正文");
  });

  it("将没有块级标签的标题包装为持久化的 24px 段落", () => {
    const dom = new JSDOM("<!doctype html><body></body>");
    const payload = buildRichTextPayload({ id: "title", type: "title", text: "文章标题", html: "文章标题", enabled: true }, dom.window.document);
    const styled = withPersistentFontSize(payload, DEFAULT_EMAIL_STYLE_PRESET.title.fontSize, dom.window.document);
    const template = dom.window.document.createElement("template");
    template.innerHTML = styled.html;
    expect(template.content.querySelector<HTMLElement>("p")?.style.fontSize).toBe("24px");
  });

  it("storage roundtrip 和格式链路诊断不丢失 html", async () => {
    await resetStoredStateForTests();
    const state = await loadStoredState();
    state.article = { version: 1, id: "rich", title: "测试", publishedAt: "", url: "https://example.com", collectedAt: new Date().toISOString(), blocks: [{ ...block, sourceHtml: block.html }], images: [] };
    await saveStoredState(state);
    const restored = await loadStoredState();
    expect(restored.article?.blocks[0]?.html).toContain("strong");
    const dom = new JSDOM("<!doctype html><body></body>");
    expect(createFormatPipelineDiagnostics(restored.article?.blocks[0] as typeof block, dom.window.document).firstLossLayer).toBe("none");
  });

  it("通过 Range 插入 HTML 并验证 bold/color/link/italic/underline", async () => {
    const dom = new JSDOM(fixture("focussend-rich-editor.html"), { url: "https://main.focussend.com/editor" });
    const editable = dom.window.document.querySelector<HTMLElement>(".fr-element.fr-view") as HTMLElement;
    const payload = buildRichTextPayload(block, dom.window.document);
    const result = await writeRichTextToExactTarget(editable, payload, DEFAULT_FOCUSSEND_SELECTORS);
    expect(result.strategy).toBe("FroalaWriteStrategy");
    expect(result.richTextPreserved).toBe(true);
    expect(verifyRichText(editable, payload).warnings).toEqual([]);
  });

  it("编辑器清洗 HTML 时不把纯文本误报为富文本成功", async () => {
    const dom = new JSDOM(fixture("focussend-rich-editor.html"), { url: "https://main.focussend.com/editor" });
    const editable = dom.window.document.querySelector<HTMLElement>(".fr-element.fr-view") as HTMLElement;
    editable.addEventListener("input", () => { editable.textContent = editable.textContent; });
    const result = await writeRichTextToExactTarget(editable, buildRichTextPayload(block, dom.window.document), DEFAULT_FOCUSSEND_SELECTORS);
    expect(result.verification.textMatched).toBe(true);
    expect(result.richTextPreserved).toBe(false);
  });

  it("does not treat unchanged identical target content as a successful write", async () => {
    const dom = new JSDOM(fixture("focussend-rich-editor.html"), { url: "https://main.focussend.com/editor" });
    const editable = dom.window.document.querySelector<HTMLElement>(".fr-element.fr-view") as HTMLElement;
    const payload = buildRichTextPayload(block, dom.window.document);
    editable.innerHTML = payload.html;
    const result = await writeRichTextToExactTarget(editable, payload, DEFAULT_FOCUSSEND_SELECTORS);
    expect(result.verification.exactTarget).toBe(true);
    expect(result.verification.textMatched).toBe(true);
    expect(result.verification.contentChanged).toBe(false);
    expect(result.richTextPreserved).toBe(false);
  });

  it("verifies only the supplied exact target instead of matching identical text elsewhere", () => {
    const dom = new JSDOM("<div id='other'>目标文字</div><div id='target'>旧内容</div>", { url: "https://main.focussend.com/editor" });
    const target = dom.window.document.querySelector<HTMLElement>("#target") as HTMLElement;
    const payload = buildRichTextPayload({ id: "target", type: "paragraph", text: "目标文字", html: "<p>目标文字</p>", enabled: true }, dom.window.document);
    const verification = verifyRichText(target, payload, { html: target.innerHTML, text: target.textContent ?? "" });
    expect(verification.exactTarget).toBe(true);
    expect(verification.textMatched).toBe(false);
    expect(verification.contentChanged).toBe(false);
  });
});
