# QD / Focussend Module Assistant

一个可以本地加载到 Chrome 或 Edge 的 Manifest V3 扩展，用于：

```text
QD China 文章采集
→ 按原文顺序生成 ModuleChunk
→ 在侧边栏选择内容块
→ 在 Focussend 中选择具体 Froala 编辑区域
→ 将文字模块写入选中的位置
```

## 当前功能

- 识别 QD China 中文新闻详情页的标题、发布日期和正文区域。
- 按正文 DOM 顺序扫描正文图片，过滤 Logo、二维码、占位图和装饰图。
- 保留正文图片顺序、预览和图片前后文字上下文。
- 将连续普通文字合并为普通文字模块。
- 将连续居中文字合并为居中文字模块。
- 保留有序列表和无序列表；放置到 Focussend 后继续显示编号或项目符号。
- 普通文字、居中文字和图片按原文顺序形成内容块。
- 在 Focussend 页面中通过目标拾取器选择具体文字编辑区域。
- 将文字内容和允许的富文本样式写入 Focussend Froala 编辑器。
- 对写入后的文字、段落、颜色、加粗和其他格式进行校验。
- 支持 Focussend iframe，并通过 Background Service Worker 路由到实际选择的 frame。
- 提供 Content Script 健康检查、正文识别诊断、编辑器诊断和 frame 信息。
- 支持单张下载和一键下载全部正文图片。

## 页面范围

QD China：

```text
https://www.qd-china.com/*
https://qd-china.com/*
```

实际采集入口为中文新闻详情页：

```text
https://www.qd-china.com/zh/news/detail/...
```

Focussend：

```text
https://main.focussend.com/*
https://*.focussend.com/*
```

Focussend Content Script 配置了 `all_frames`、`match_about_blank` 和 `match_origin_as_fallback`，用于处理编辑器位于 iframe 的页面。

## 安装和构建

需要安装 Node.js 和 npm。

```powershell
git clone https://github.com/PtPPPPP/focussend-assistant.git
cd focussend-assistant
npm install
npm run build
```

构建完成后会生成 `dist` 文件夹。浏览器加载的是 `dist`，不是项目根目录。

在 Edge 中：

1. 打开 `edge://extensions/`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”。
4. 选择项目中的 `dist` 文件夹。

Chrome 的入口是 `chrome://extensions/`，操作步骤相同。

扩展重新构建或重新加载后，已经打开的 QD China 和 Focussend 页面需要刷新一次，才能加载最新 Content Script。

## 使用流程

### 1. 采集 QD China 文章

1. 打开一篇 QD China 中文新闻详情页。
2. 刷新页面，确保页面已经加载最新 Content Script。
3. 打开扩展侧边栏。
4. 确认侧边栏显示“QD China 已连接”。
5. 点击“采集文章”。

采集后，侧边栏会显示文章标题、正文块、预期 ModuleChunk 数量和图片清单。

如果采集失败，可以在“高级设置与诊断”中点击“正文识别详情”，查看标题、发布日期、正文容器、结束边界和质量评分。

### 2. 在 Focussend 中自由排版

1. 打开 `https://main.focussend.com/` 或其他 Focussend 编辑器页面。
2. 打开扩展侧边栏。
3. 确认显示“Focussend 已连接”。
4. 在“自由排版”中选择一个标题或文字内容块。
5. 点击“放置到 Focussend”。
6. 回到页面，点击要写入的具体 Froala 文字编辑区域。
7. 等待写入和持久化校验完成。

每次放置都需要用户明确选择一个目标编辑区域。扩展不会自动创建模块，也不会自动移动、复制或删除 Focussend 模块。

图片内容块需要在 Focussend 中手动插入。扩展不再记录或显示内容块的放置状态，请直接以 Focussend 页面中的实际结果为准。

### 3. 下载正文图片

采集文章后，侧边栏主界面会直接显示“一键下载全部图片”，不需要展开高级设置。

图片下载路径为：

```text
浏览器默认 Downloads/
└─ QD推送图片/
   └─ <清理后的文章标题>/
      ├─ 01.jpg
      ├─ 02.png
      └─ 03.webp
```

文件名只使用英文数字编号和图片扩展名，不使用中文文件名。图片编号按照正文扫描顺序生成，并且保持：

```text
扫描顺序 = 预览顺序 = 下载编号顺序
```

标题目录会清理 Windows 非法字符、首尾空格、尾部句点，并限制长度。标题为空或清理后为空时使用“未命名推送”。

再次下载同一篇文章时，扩展只会尝试清理此前由扩展记录的图片下载任务。它不能删除用户手动添加、手动移动、手动重命名或浏览器已经失去记录的文件；这类情况会显示 warning，并继续下载当前图片。

批量下载和单张下载使用相同的文件名规划和后台下载流程，默认不会为每张图片弹出保存对话框。

下载结果会在侧边栏显示：

```text
下载完成：7 张
失败：1 张
03.jpg：浏览器下载失败
```

### 4. Content Script 健康检查

在 QD China 页面，侧边栏检查 QD China Content Script。

在 Focussend 页面，侧边栏检查 Focussend Content Script，并显示当前页面和已记录的 frame 信息。

如果显示未连接：

1. 确认当前标签页是 QD China 文章页或 Focussend 页面。
2. 刷新页面。
3. 如果扩展刚重新构建或重新加载，先在扩展管理页点击“重新加载”。
4. 再次刷新网页并重新打开侧边栏。

## 开发检查

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

## 当前架构

```text
QD 页面 DOM
  → qdChinaContentScript
  → qdChinaAdapter
  → ParsedArticle
  → chrome.storage.local
  → Side Panel
  → ModuleChunk
  → 用户选择 Focussend 目标
  → Focussend Content Script
  → Background frame routing
  → Froala writer
```

图片下载链路为：

```text
ParsedArticle
  → ArticleImageDownloadPlan
  → Side Panel messaging
  → Background imageDownloader
  → chrome.downloads.download
  → managedArticleDownloads
```

`ArticleImageDownloadPlan` 是图片标题目录、文件名、相对路径和图片顺序的唯一来源。`managedArticleDownloads` 只记录扩展自己成功创建的下载任务，用于下一次下载同一文章时做可解释的旧文件清理。

持久化到浏览器扩展存储的内容包括：

- 当前采集文章
- 当前选中的 ModuleChunk
- Focussend 选择器
- 邮件文字样式预设
- 操作日志
- 扩展管理的图片下载记录

当前主要保存在 Background Service Worker 内存中、同时可以通过主动探针重建的内容包括：

- frame 注入记录
- frame 诊断缓存
- 选中目标到 frame 的快速路由缓存

已经选中的目标路由会保存轻量元数据，并在 service worker 重启后通过 exact-frame PING 尝试恢复。路由有 15 分钟有效期；如果页面或 iframe 已经导航、销毁或替换，扩展会清理旧路由并要求重新选择。正在进行中的 picker session 不会被强行恢复。

## 当前明确不包含的功能

- 独立的“文字采集”列表。
- ClipboardItem 富文本复制按钮。
- 自动创建 Focussend 模块。
- 自动插入 Focussend 图片。
- 自动上传图片。
- 自动保存或发送邮件。
