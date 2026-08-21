# 架构说明

```text
QD China 页面 DOM
  → qdChinaContentScript
  → qdChinaAdapter
  → ParsedArticle（标题、图片、正文块、textModules）
  → chrome.storage.local
  → QD 推送助手侧边栏
  → 图片下载 / 文字模块复制
```

## 文字模块

`ArticleTextModule` 是文字功能的唯一来源：

```text
ArticleBlock（原始 DOM 顺序）
  → collectArticleTextModules
  → normal / center 状态变化切分
  → textModules
  → storage
  → 模块列表与复制按钮
```

图片是文字模块边界，但不进入文字模块本身。连续普通文字合并；连续居中文字合并。

## 富文本复制

QD 适配器把正文最终计算样式转换为允许的内联 HTML。复制时优先写入 `text/html` 与 `text/plain`；浏览器不支持时再使用兼容复制或纯文本回退。

## 域名边界

内容脚本只匹配 QD China 域名。项目不包含 Focussend 内容脚本、编辑器写入、iframe 路由或自动插入功能。
