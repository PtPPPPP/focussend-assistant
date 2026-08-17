import { debugArticleRegion, qdChinaAdapter } from "../sites/qdChinaAdapter";
import { toAppError } from "../shared/errors";
import { collectArticleTextModules } from "../shared/articleTextModules";
import type { ContentScriptPing, RuntimeMessage, RuntimeResponse } from "../shared/types";

void chrome.runtime.sendMessage({ type: "CONTENT_SCRIPT_HELLO", context: "qd-china", url: location.href, isTopFrame: window.top === window });

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  if (message.type === "PING") {
    const response: RuntimeResponse<ContentScriptPing> = { ok: true, data: { context: "qd-china", url: location.href, isTopFrame: window.top === window } };
    sendResponse(response);
    return true;
  }
  if (message.type !== "COLLECT_ARTICLE" && message.type !== "DEBUG_ARTICLE_REGION") return false;
  try {
    if (!qdChinaAdapter.canHandle(location.href)) throw new Error("当前页面不是 QD China 中文新闻详情页。");
    if (message.type === "DEBUG_ARTICLE_REGION") {
      const data = debugArticleRegion(document);
      console.debug(data.articleRootSelector ? "[QD Helper] Article container found" : "[QD Helper] Article container not found");
      const response: RuntimeResponse = { ok: true, data };
      sendResponse(response);
    } else {
      const data = qdChinaAdapter.extractArticle(document);
      const modules = collectArticleTextModules(data.blocks);
      console.debug("[QD Helper] Article container found");
      console.debug(`[QD Helper] text modules = ${modules.length}`);
      console.debug(`[QD Helper] center modules = ${modules.filter((module) => module.alignment === "center").length}`);
      console.debug(`[QD Helper] normal modules = ${modules.filter((module) => module.alignment === "normal").length}`);
      const response: RuntimeResponse = { ok: true, data };
      sendResponse(response);
    }
  } catch (error) {
    console.debug("[QD Helper] Article container not found");
    sendResponse({ ok: false, error: toAppError(error, "文章采集失败。", "ARTICLE_EXTRACTION_FAILED") });
  }
  return true;
});
