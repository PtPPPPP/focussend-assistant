# Focussend 排版助手

**简体中文** · [English](README.en.md)

在 Chrome 或 Edge 的侧边栏采集 QD China 中文新闻，再把标题和正文逐块放进已有的 Focussend 邮件模板。你可以按模板需要调整放置顺序，图片则按原文顺序预览和下载。

**点击目标会替换该文字区域的全部内容。** 首次使用建议在模板副本上试放一段文字。扩展不会自动创建模块、上传或插入图片，也不会替你保存或发送邮件。

## 安装

准备好 Git、Node.js（推荐 24.x）和 npm。浏览器可使用 Chrome 116 及以上版本，或支持扩展侧边栏的 Microsoft Edge。

~~~sh
git clone https://github.com/PtPPPPP/focussend-assistant.git
cd focussend-assistant
npm ci
npm run build
~~~

1. 在地址栏打开 `chrome://extensions/` 或 `edge://extensions/`。
2. 开启「开发者模式」，点击「加载已解压的扩展程序」，选择项目下的 **`dist/`** 目录。
3. 刷新已打开的 QD China 和 Focussend 页面。在支持的页面点击浏览器工具栏中的扩展图标，打开侧边栏。

更新源码后，重新运行 `npm run build`，在扩展管理页点击「重新加载」，再刷新两个网站的标签页。

## 从文章到邮件草稿

### 1. 采集并核对文章

打开 [QD China](https://www.qd-china.com/) 的中文新闻详情页，网址路径应为 `/zh/news/detail/<文章标识>`。侧边栏显示「QD China 已连接」后，点击「采集文章」或「重新采集」，核对标题、内容块和图片数量。

扩展按原文顺序整理内容。标题和图片各自成块，对齐方式相同的连续段落会合并，遇到图片或从普通段落切换到居中段落时会分块。例如，两段普通正文、一张图片和一段居中图注会生成三个内容块。

侧边栏只保留当前文章。换文章前，可在「高级设置与诊断 → 文章与数据」中点击「导出 JSON」备份。要恢复文章，空白首页用「导入文章 JSON」，已有文章时用高级设置中的「导入 JSON」。建议仅导入自己导出的文件。

### 2. 放置标题和正文

1. 在 [Focussend](https://main.focussend.com/) 打开含有可编辑文字模块的邮件模板，确认侧边栏显示「Focussend 已连接」。
2. 在「自由排版」中选择标题或文字块，检查预览，再点击「放置到 Focussend」。
3. 点击页面中要替换的 Froala 文字区域。选定前可点击「取消放置」。每次放置都要重新选择目标，包括位于 iframe 中的编辑器。
4. 检查文字、列表、链接、颜色和加粗效果。若提示部分格式未保留，可在编辑器中调整，或用「复制纯文本」手动粘贴。
5. 重复以上步骤，按需插入图片，最后在 Focussend 中预览并保存草稿。

写入校验只检查当前页面中目标编辑器的内容和格式，并检查同一 frame 中其他编辑器是否变化。请在 Focussend 中确认草稿已保存。

### 3. 下载并手动插入图片

点击「一键下载全部图片」，或在「自由排版」中选择图片块，查看上下文并点击「下载图片」或「复制 URL」。单张下载沿用原文编号。批量下载会跳过重复地址和无效地址，因此编号可能不连续。

~~~text
浏览器下载目录/
└── QD推送图片/
    └── 文章标题/
        ├── 01.jpg
        └── 02.png
~~~

- 目录名会清理特殊字符，最多保留 100 个字符，空标题使用「未命名推送」。
- **重下前请将需要保留的文件备份到其他目录。** 扩展会先尝试删除自己记录的旧图，整篇重下清理该篇的记录，单张重下只清理匹配项。即使新下载失败，旧图也可能已被删除。同一目录下的同名文件可能被覆盖。
- 侧边栏的「下载完成」统计的是浏览器已创建的下载任务。请在浏览器下载记录中确认文件已保存，再到 Focussend 手动上传和插入。

## 常见问题

| 现象 | 操作 |
| --- | --- |
| 侧边栏未连接 | 确认当前网址在支持范围内，刷新网页，再点击侧边栏的 ↻。该按钮只重新检测连接。 |
| 采集结果缺段或多出无关内容 | 在文章页打开「高级设置与诊断 → 正文识别详情」，查看正文容器、起止边界和质量评分。 |
| 找不到文字区域或点击后校验失败 | 先检查实际内容，再用「诊断编辑器」和「Frame Route Inspector」查看目标。页面刷新、iframe 被替换或目标路由超过 15 分钟后，请重新选择。 |
| 想测试写入 | 「测试 Froala 写入」和「测试 Focussend 放置链路」可能改动编辑器内容，请使用模板副本。 |

## 权限与数据

[Manifest V3 配置](public/manifest.json) 限定了站点权限。QD China 支持 `qd-china.com` 和 `www.qd-china.com` 的 HTTP 与 HTTPS 页面，采集仅适用于上述中文新闻详情页。Focussend 使用 `https://*.focussend.com/*`，包括匹配的 iframe。

| 权限 | 用途 |
| --- | --- |
| `sidePanel`、`tabs` | 根据当前标签页启用侧边栏，识别文章页和编辑页。 |
| `scripting` | 探测可访问的 frame，必要时重新注入内容脚本。 |
| `storage` | 在本机保存当前文章、选中的内容块、选择器、样式预设、日志和图片下载记录。目标路由优先保存在会话存储中。 |
| `downloads` | 启动图片下载，清理扩展记录的旧文件及其下载记录。 |

图片预览和下载会访问图片源站。文章 JSON 和日志可能包含原文、网址或编辑器信息，分享前请检查内容。

## 开发与验证

~~~sh
npm run lint
npm run typecheck
npm test
npm run build
~~~

`npm run dev` 只启动 Vite 开发服务器。完整构建还会通过 [esbuild 脚本](scripts/build-extension.mjs) 打包后台服务和两个内容脚本。用 `npm run test:watch` 持续运行测试。

| 入口 | 职责 |
| --- | --- |
| [文章适配器](src/sites/qdChinaAdapter.ts) | 识别正文边界，按 DOM 顺序提取文字和图片。 |
| [内容分块](src/focussend/moduleChunker.ts) · [侧边栏](src/sidepanel/App.ts) | 生成内容块，处理预览、选择和放置。 |
| [后台服务](src/background/serviceWorker.ts) · [编辑器写入](src/focussend/moduleWriter.ts) | 将请求发往目标 frame，写入并校验富文本。 |
| [下载计划](src/shared/imageDownloads.ts) · [下载执行](src/background/imageDownloader.ts) | 生成图片路径、清理旧记录并启动下载。 |

更多实现细节见[架构说明](docs/ARCHITECTURE.md)（英文）。[自动化测试](tests/) 使用 Vitest 和 jsdom。修改编辑器逻辑后，建议在真实浏览器的模板副本中放置两个不同的文字块，确认其他区域未变，再保存并重新打开草稿核对。
