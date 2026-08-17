/** @vitest-environment jsdom */
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";
import { collectArticleTextModules, copyRichText } from "../src/shared/articleTextModules";
import { qdChinaAdapter } from "../src/sites/qdChinaAdapter";

function extract(body: string, css = ""): ReturnType<typeof qdChinaAdapter.extractArticle> {
  const dom = new JSDOM(`<!doctype html><style>${css}</style><article><h1>用于测试的新闻文章标题</h1><div>发布日期：2026-08-12</div>${body}<h3>相关产品</h3></article>`, {
    url: "https://www.qd-china.com/zh/news/detail/text-groups",
  });
  return qdChinaAdapter.extractArticle(dom.window.document);
}

const LONG_TEXT = "这是一段用于验证正文采集质量的普通文字，包含足够多的有效字符，确保正文识别不会因为内容过短而拒绝本次测试。";

describe("QD 有序文字模块", () => {
  it("按直接样式和继承后的 computed text-align 识别居中", () => {
    const article = extract(`<p style="text-align:center">直接居中</p><div class="center"><p>继承居中</p></div><p>${LONG_TEXT}</p>`, ".center{text-align:center}");
    const modules = collectArticleTextModules(article.blocks);
    expect(modules.map((module) => module.alignment)).toEqual(["center", "normal"]);
    expect(modules[0]?.blocks.map((block) => block.text)).toEqual(["直接居中", "继承居中"]);
    expect(modules[1]?.blocks.map((block) => block.text)).toEqual([LONG_TEXT]);
    expect(modules[0]?.html.match(/text-align:center/g)).toHaveLength(2);
  });

  it("保持两组内部 DOM 顺序并避免嵌套父子重复", () => {
    const article = extract(`<div><p>正文1</p><p style="text-align:center">标题1</p><p>正文2</p><p style="text-align:center">标题2</p><p>正文3 ${LONG_TEXT}</p></div>`);
    const modules = collectArticleTextModules(article.blocks);
    expect(modules.map((module) => module.alignment)).toEqual(["normal", "center", "normal", "center", "normal"]);
    expect(modules.map((module) => module.blocks.map((block) => block.text))).toEqual([["正文1"], ["标题1"], ["正文2"], ["标题2"], [`正文3 ${LONG_TEXT}`]]);
    expect(article.blocks.filter((block) => block.text.includes("正文1")).length).toBe(1);
  });

  it("图片保持为文字模块边界但不进入文字模块列表", () => {
    const article = extract(`<p>图片前正文</p><img src="https://example.com/article.jpg" width="600" height="400"><p>图片后正文 ${LONG_TEXT}</p>`);
    const modules = collectArticleTextModules(article.blocks);
    expect(modules.map((module) => module.blocks.map((block) => block.text))).toEqual([["图片前正文"], [`图片后正文 ${LONG_TEXT}`]]);
    expect(article.images).toHaveLength(1);
  });

  it("保留居中、颜色、加粗及非居中的原始对齐和链接", () => {
    const article = extract(`<p style="text-align:center;color:red"><strong>红色加粗居中文字</strong></p><p style="text-align:justify"><a href="https://example.com">链接正文</a> ${LONG_TEXT}</p>`);
    const modules = collectArticleTextModules(article.blocks);
    expect(modules[0]?.html).toContain("text-align:center");
    expect(modules[0]?.html).toContain("color:rgb(255, 0, 0)");
    expect(modules[0]?.html).toContain("<strong>红色加粗居中文字</strong>");
    expect(modules[1]?.html).toContain("text-align:justify");
    expect(modules[1]?.html).toContain('href="https://example.com"');
  });

  it("过滤隐藏和空内容，但不因 opacity 过滤文字", () => {
    const article = extract(`<p style="display:none">隐藏1</p><p style="visibility:hidden">隐藏2</p><p aria-hidden="true">隐藏3</p><p>&nbsp;</p><p style="opacity:0">透明但应采集</p><p>${LONG_TEXT}</p>`);
    const text = collectArticleTextModules(article.blocks).map((module) => module.plainText).join("\n");
    expect(text).not.toContain("隐藏");
    expect(text).toContain("透明但应采集");
  });

  it("复制时同时写入 text/html 与 text/plain，并支持纯文本 fallback", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    class FakeClipboardItem {
      constructor(readonly data: Record<string, Blob>) {}
    }
    const richResult = await copyRichText("<p>内容</p>", "内容", { write, writeText }, FakeClipboardItem as unknown as typeof ClipboardItem);
    expect(richResult).toBe("rich");
    expect(write).toHaveBeenCalledOnce();
    const item = write.mock.calls[0]?.[0]?.[0] as FakeClipboardItem;
    expect(Object.keys(item.data).sort()).toEqual(["text/html", "text/plain"]);

    const plainResult = await copyRichText("<p>内容</p>", "内容", { write, writeText }, undefined);
    expect(plainResult).toBe("plain");
    expect(writeText).toHaveBeenCalledWith("内容");

    write.mockRejectedValueOnce(new Error("HTML clipboard unavailable"));
    const rejectedRichResult = await copyRichText("<p>备用</p>", "备用", { write, writeText }, FakeClipboardItem as unknown as typeof ClipboardItem);
    expect(rejectedRichResult).toBe("plain");
    expect(writeText).toHaveBeenCalledWith("备用");
  });
});
