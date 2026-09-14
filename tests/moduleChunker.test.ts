/** @vitest-environment jsdom */
import { groupBlocksIntoModuleChunks, moduleChunkStats } from "../src/focussend/moduleChunker";
import type { ArticleBlock } from "../src/shared/types";

function text(id: string, value: string, type: ArticleBlock["type"] = "paragraph", html = value): ArticleBlock {
  return { id, type, text: value, html, enabled: true };
}

function image(id: string): ArticleBlock {
  return { id, type: "image", text: "", src: `https://example.com/${id}.jpg`, alt: id, caption: id, enabled: true };
}

describe("groupBlocksIntoModuleChunks", () => {
  it("合并连续段落", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "第一段"), text("p2", "第二段"), text("p3", "第三段")]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["text"]);
    expect(chunks[0]?.type === "text" && chunks[0].text).toBe("第一段\n\n第二段\n\n第三段");
    expect(chunks[0]?.type === "text" && (chunks[0].html.match(/<p/g) ?? []).length).toBe(3);
  });

  it("保留原段落的首行和左侧缩进", () => {
    const first = { ...text("p1", "第一段"), paragraphStyle: "text-indent:2em;margin-left:12px" };
    const chunks = groupBlocksIntoModuleChunks([first, text("p2", "第二段")]);
    expect(chunks[0]?.type === "text" && chunks[0].html).toContain('<p style="text-indent:2em;margin-left:12px">第一段</p>');
    expect(chunks[0]?.type === "text" && chunks[0].html).toContain("<p>第二段</p>");
  });

  it("保留原段落的上下间距", () => {
    const block = { ...text("p1", "第一段"), paragraphStyle: "margin-top:8px;margin-bottom:12px" };
    const chunks = groupBlocksIntoModuleChunks([block]);
    expect(chunks[0]?.type === "text" && chunks[0].html).toContain('<p style="margin-top:8px;margin-bottom:12px">第一段</p>');
  });

  it("小标题不切分文字模块", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "第一段"), text("h", "特点", "heading", "特点"), text("p2", "第二段")]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.type === "text" && chunks[0].html).toContain("<h3>特点</h3>");
  });

  it("图片是文字模块的硬分界", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "第一段"), text("p2", "第二段"), image("image1"), text("p3", "第三段")]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["text", "image", "text"]);
  });

  it("按 normal → center → normal 状态变化切分并合并连续同类文字", () => {
    const normalA = { ...text("p1", "正文 A"), textAlignment: "normal" as const };
    const normalB = { ...text("p2", "正文 B"), textAlignment: "normal" as const };
    const centerA = { ...text("c1", "图 1 实验装置"), textAlignment: "centered" as const, paragraphStyle: "text-align:center" };
    const centerB = { ...text("c2", "Quantum Design"), textAlignment: "centered" as const, paragraphStyle: "text-align:center" };
    const normalC = { ...text("p3", "正文 C"), textAlignment: "normal" as const };
    const chunks = groupBlocksIntoModuleChunks([normalA, normalB, centerA, centerB, normalC]);
    expect(chunks.map((chunk) => chunk.type === "text" ? chunk.alignment : chunk.type)).toEqual(["normal", "center", "normal"]);
    expect(chunks.map((chunk) => chunk.type === "text" ? chunk.blocks.map((block) => block.text) : [])).toEqual([["正文 A", "正文 B"], ["图 1 实验装置", "Quantum Design"], ["正文 C"]]);
    expect(chunks[1]?.type === "text" && chunks[1].html.match(/text-align:center/g)).toHaveLength(2);
  });

  it("对齐切分不改变图片节点的顺序和数量", () => {
    const chunks = groupBlocksIntoModuleChunks([
      { ...text("p1", "正文 A"), textAlignment: "normal" },
      { ...text("c1", "居中 A"), textAlignment: "centered" },
      image("image1"),
      { ...text("p2", "正文 B"), textAlignment: "normal" },
    ]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["text", "text", "image", "text"]);
    expect(chunks.filter((chunk) => chunk.type === "image")).toHaveLength(1);
    expect(chunks[1]?.type === "text" && chunks[1].alignment).toBe("center");
  });

  it("连续图片保持独立且不产生空文字模块", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "第一段"), image("image1"), image("image2"), text("p2", "第二段")]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["text", "image", "image", "text"]);
    expect(chunks.filter((chunk) => chunk.type === "text")).toHaveLength(2);
  });

  it("合并后保留加粗和颜色 HTML", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "AB", "paragraph", "A<strong>B</strong>"), text("p2", "CD", "paragraph", "C<span style='color:#c00000'>D</span>")]);
    const html = chunks[0]?.type === "text" ? chunks[0].html : "";
    expect(html).toContain("<strong>B</strong>");
    expect(html).toContain("color:#c00000");
  });

  it("合并后保留链接", () => {
    const chunks = groupBlocksIntoModuleChunks([text("p1", "链接", "paragraph", "<a href='https://example.com'>链接</a>"), text("p2", "正文")]);
    expect(chunks[0]?.type === "text" && chunks[0].html).toContain("https://example.com");
  });

  it("将连续列表项包装为真实列表，并在纯文本中保留分点符号", () => {
    const unorderedA = { ...text("li-1", "第一项"), listType: "unordered" as const };
    const unorderedB = { ...text("li-2", "第二项"), listType: "unordered" as const };
    const orderedA = { ...text("ol-1", "第一步"), listType: "ordered" as const };
    const orderedB = { ...text("ol-2", "第二步"), listType: "ordered" as const };
    const chunks = groupBlocksIntoModuleChunks([unorderedA, unorderedB, orderedA, orderedB]);
    const chunk = chunks[0];
    expect(chunk?.type).toBe("text");
    if (chunk?.type !== "text") return;
    expect(chunk.html).toContain("<ul>\n<li>第一项</li>\n<li>第二项</li>\n</ul>");
    expect(chunk.html).toContain("<ol>\n<li>第一步</li>\n<li>第二步</li>\n</ol>");
    expect(chunk.text).toBe("• 第一项\n\n• 第二项\n\n1. 第一步\n\n2. 第二步");
  });

  it("标题独立，日期并入第一组文字", () => {
    const chunks = groupBlocksIntoModuleChunks([text("title", "文章标题", "title"), text("date", "2026-08-07", "date"), text("p1", "第一段")]);
    expect(chunks.map((chunk) => chunk.type)).toEqual(["title", "text"]);
    expect(chunks[1]?.type === "text" && chunks[1].text).toContain("2026-08-07");
  });

  it("统计最终模块数量", () => {
    const stats = moduleChunkStats([text("title", "文章标题", "title"), text("p1", "第一段"), image("image1"), text("p2", "第二段")]);
    expect(stats).toEqual({ sourceBlockCount: 4, titleModuleCount: 1, textModuleCount: 2, imageModuleCount: 1, totalModuleCount: 4 });
  });
});
