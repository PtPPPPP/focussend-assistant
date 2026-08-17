# Focussend Module Assistant

一个可本地加载的 Chrome / Edge Manifest V3 扩展。

它把 QD China 文章整理成内容块，帮助用户在 Focussend 编辑器中自由选择内容和目标完成排版。

## 当前 MVP

默认流程：

```text
QD China 采集
  → ArticleBlock
  → RichText 规范化
  → ModuleChunk
  → 选择任意内容块
  → 选择任意 Focussend 目标
  → 写入 Froala .fr-element.fr-view
  → 校验结果
  → 更新该内容块状态
```

- 连续同类文字会合并为一个文字模块；遇到居中文字或图片时会按原文顺序切分，居中文字会保留居中格式。
- 图片是人工处理边界，不自动下载、上传、插入或发送。
- 图片清单支持一键下载全部文章图片，使用 `01-image.jpg` 形式的纯英文数字文件名，保存到“下载/focussend/article-images”目录；不会自动上传或插入。
- 已放置内容块仍可重新选择、重新放置；图片状态不会阻塞文字块。
- 每次写入都必须由用户选择目标，目标只在当前操作期间有效。
- Focussend 页面只使用 Froala 适配器；不会静默退回通用 contenteditable 适配器。
- 不自动复制模块，不自动填满模板，不自动保存，不自动发送。

## 使用方式

1. 在 QD China 文章页采集文章。
2. 打开 Focussend，在侧边栏选择任意文字块或图片块。
3. 文字块点击“放置到 Focussend”，再在页面中点击目标编辑器。
4. 图片由用户在 Focussend 中手动插入，随后在侧边栏标记已放置或跳过。
   如需保存原图，可在“图片清单”点击“一键下载全部图片”。
5. 按需要继续选择其它内容块；已放置的文字块也可以再次放置。

## 支持页面

- `https://www.qd-china.com/*`
- `https://qd-china.com/*`
- `https://main.focussend.com/*`
- `https://*.focussend.com/*`

Focussend content script 使用 `all_frames`、`match_about_blank` 和 `match_origin_as_fallback`，侧边栏会显示当前页面连接状态及 iframe 注入情况。

## 本地加载

```powershell
npm install
npm run build
```

然后在 Chrome 或 Edge 打开扩展管理页：

1. 开启“开发者模式”。
2. 点击“加载解压缩的扩展”。
3. 选择项目生成的 `dist` 目录。
4. 打开 QD China 文章页或 Focussend 编辑器，刷新页面后打开侧边栏。

扩展更新后，需要重新加载扩展并刷新已经打开的页面。首次打开 Focussend 时，先确认侧边栏显示“Focussend 已连接”。

## 开发检查

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

架构说明见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。
