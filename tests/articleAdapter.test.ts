/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { isParsedArticle } from "../src/shared/articleImport";
import { assessArticleQuality, filterArticleTextFromHtml, qdChinaAdapter, resolveImageUrl } from "../src/sites/qdChinaAdapter";

function fixture(name: string): string {
  return readFileSync(resolve(__dirname, "fixtures", name), "utf8");
}

function newsDocument(): Document {
  const dom = new JSDOM(fixture("qd-news-realistic.html"), { url: "https://www.qd-china.com/zh/news/detail/2604112059766" });
  const nav = dom.window.document.querySelector("#global-nav");
  for (let index = 0; index < 300; index += 1) {
    const link = dom.window.document.createElement("a");
    link.textContent = `导航产品 ${index + 1}`;
    nav?.append(link);
  }
  return dom.window.document;
}

describe("qdChinaAdapter", () => {
  it("只处理 QD China 中文新闻详情路径，不回退到 body", () => {
    const dom = new JSDOM(fixture("qd-news-realistic.html"), { url: "https://www.qd-china.com/zh/products/detail/1" });
    expect(qdChinaAdapter.canHandle(dom.window.location.href)).toBe(false);
    expect(qdChinaAdapter.locateArticleRoot(dom.window.document)).toBeNull();
    expect(() => qdChinaAdapter.extractArticle(dom.window.document)).toThrow("当前页面不是 QD China 中文新闻详情页。");
  });

  it("从标题和发布日期之后开始，按 DOM 顺序提取正文", () => {
    const article = qdChinaAdapter.extractArticle(newsDocument());
    expect(article.title).toBe("量子材料技术服务升级");
    expect(article.publishedAt).toBe("2026-04-11");
    expect(article.blocks.map((block) => block.type)).toEqual(["title", "date", "paragraph", "paragraph", "image", "caption", "heading", "paragraph", "image"]);
    expect(article.blocks[2]?.text).toContain("本次升级");
    expect(article.blocks[2]?.paragraphStyle).toBe("text-indent:2em;margin-left:12px");
    expect(article.blocks.some((block) => block.text.includes("发布日期"))).toBe(false);
    expect(article.blocks.some((block) => block.text.includes("导航产品 300"))).toBe(false);
  });

  it("在相关产品、上一篇和下一篇之前停止", () => {
    const article = qdChinaAdapter.extractArticle(newsDocument());
    const text = article.blocks.map((block) => block.text).join(" ");
    expect(text).not.toContain("相关产品");
    expect(text).not.toContain("上一篇");
    expect(text).not.toContain("下一篇");
    expect(text).not.toContain("按分类");
  });

  it("保留正文图片顺序，过滤二维码和页面装饰", () => {
    const article = qdChinaAdapter.extractArticle(newsDocument());
    expect(article.images.map((image) => image.src)).toEqual([
      "https://www.qd-china.com/assets/article-first.jpg",
      "https://www.qd-china.com/assets/article-second.jpg",
    ]);
    expect(article.images.some((image) => image.src.includes("qrcode"))).toBe(false);
    expect(article.images.some((image) => image.src.includes("logo"))).toBe(false);
  });

  it("保留短小标题且不重复采集外层 div 与 p", () => {
    const article = qdChinaAdapter.extractArticle(newsDocument());
    expect(article.blocks.some((block) => block.type === "heading" && block.text === "核心优势")).toBe(true);
    expect(article.blocks.filter((block) => block.text.includes("新服务覆盖从需求沟通")).length).toBe(1);
  });

  it("质量守卫识别导航词和过高链接比例", () => {
    const quality = assessArticleQuality([
      { id: "1", type: "paragraph", text: "QD产品 材料科学 生命科学 技术支持 公司 联系我们", enabled: true },
    ], "新闻标题", "2026-04-11", 30);
    expect(quality.reliable).toBe(false);
    expect(quality.warnings.join(" ")).toContain("导航词");
    expect(quality.qualityScore).toBeLessThan(60);
  });

  it("使用图片 URL 优先级和最大 srcset", () => {
    const dom = new JSDOM("<img srcset='/small.jpg 320w, /large.jpg 1280w' src='/fallback.jpg'>", { url: "https://www.qd-china.com/" });
    const image = dom.window.document.querySelector("img") as HTMLImageElement;
    expect(resolveImageUrl(image, dom.window.location.href)).toBe("https://www.qd-china.com/large.jpg");
    image.setAttribute("data-original", "/original.jpg");
    expect(resolveImageUrl(image, dom.window.location.href)).toBe("https://www.qd-china.com/original.jpg");
  });

  it("清理不安全内联 HTML，同时保留文本", () => {
    expect(filterArticleTextFromHtml("<strong>重点</strong><script>alert(1)</script>")).toBe("重点");
  });

  it("采集列表项时记录有序或无序列表语义", () => {
    const dom = new JSDOM(`
      <main>
        <h1>列表格式测试文章</h1>
        <p>发布日期：2026-04-11</p>
        <ul><li>无序项目一包含足够长的说明文字，以满足正文质量检查的最小长度要求。</li><li>无序项目二继续补充说明文字，确保列表正文可以被可靠地识别和采集。</li></ul>
        <ol><li>有序步骤一。</li><li>有序步骤二。</li></ol>
      </main>
    `, { url: "https://www.qd-china.com/zh/news/detail/list" });
    const article = qdChinaAdapter.extractArticle(dom.window.document);
    const listBlocks = article.blocks.filter((block) => block.listType);
    expect(listBlocks.map((block) => block.listType)).toEqual(["unordered", "unordered", "ordered", "ordered"]);
  });
});

describe("article JSON import", () => {
  it("accepts exported QD articles and rejects malformed metadata or nested content", () => {
    const article = qdChinaAdapter.extractArticle(newsDocument());
    expect(isParsedArticle(JSON.parse(JSON.stringify(article)))).toBe(true);
    expect(isParsedArticle({ version: 1, blocks: [], images: [] })).toBe(false);
    const block = article.blocks[0]!;
    const image = article.images[0]!;
    for (const changes of [
      { id: "" }, { title: null }, { url: "file:///tmp/article" }, { collectedAt: "invalid" },
      { blocks: [null] }, { blocks: [block, block] }, { blocks: [{ ...block, type: "unknown" }] },
      { blocks: [{ ...block, html: 42 }] }, { blocks: [{ ...block, text: {} }] },
      { images: [null] }, { images: [{ ...image, src: "data:text/html,test" }], blocks: [block] },
      { images: [{ ...image, handled: 1 }], blocks: [block] }, { images: [] },
    ]) expect(isParsedArticle({ ...article, ...changes })).toBe(false);
  });
});
