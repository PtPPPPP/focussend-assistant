# Focussend Module Assistant

一个可本地加载到 Chrome 或 Edge 的 Manifest V3 浏览器扩展，用于把 QD China 新闻文章整理为按原文顺序排列的文字、居中文字和图片内容块，方便手动排入 Focussend 邮件模板。

## 它能做什么

- 在 QD China 中文新闻详情页采集标题、日期、正文、图片和图片说明。
- 按正文实际显示效果识别居中文字；连续普通文字合并，遇到居中文字或图片时切分模块，保持原文顺序。
- 复制单个文字模块的带格式内容或纯文本。带格式复制会尽量保留颜色、加粗、斜体、下划线、字号、行高、段落间距和链接。
- 下载当前文章的全部正文图片到浏览器下载目录下的 `focussend/article-images` 文件夹，文件名使用 `01-image.jpg` 这类英文数字格式。
- 在 Focussend 页面中，由用户选择一个具体文字编辑区域后，把选中的文字模块写入该位置。

扩展不会自动上传图片、自动插入图片、自动保存邮件或自动发送邮件。

## 支持页面

- QD China：`https://www.qd-china.com/*`、`https://qd-china.com/*`
- Focussend：`https://main.focussend.com/*`、`https://*.focussend.com/*`

QD China 的采集入口仅适用于中文新闻详情页，地址通常类似：

```text
https://www.qd-china.com/zh/news/detail/...
```

## 第一次安装

### 1. 获取并构建项目

```powershell
git clone https://github.com/PtPPPPP/focussend-assistant.git
cd focussend-assistant
npm install
npm run build
```

构建成功后会生成 `dist` 文件夹。浏览器加载的是这个文件夹，不是项目根目录。

### 2. 在 Edge 或 Chrome 中加载扩展

1. 打开扩展管理页面：
   - Edge：`edge://extensions/`
   - Chrome：`chrome://extensions/`
2. 开启右上角的“开发人员模式”。
3. 点击“加载解压缩的扩展”。
4. 选择本项目的 `dist` 文件夹。
5. 建议将扩展固定到浏览器工具栏，方便打开侧边栏。

## 日常使用流程

### 一、从 QD China 采集文章

1. 打开一篇 QD China 中文新闻详情页。
2. 刷新一次页面，确保扩展的内容脚本已加载。
3. 点击浏览器工具栏中的扩展图标，打开侧边栏。
4. 确认侧边栏显示“QD China 已连接”。
5. 点击“采集文章”。

采集完成后，侧边栏会显示文章标题、正文图片数量，以及“文字采集”区域。

### 二、查看并复制文字模块

“文字采集”会按原文顺序显示模块，例如：

```text
模块 1：普通文字
模块 2：居中文字
模块 3：普通文字
```

每个模块都有以下操作：

- “预览”：查看该模块的纯文本内容。
- “复制带格式”：复制 HTML 和纯文本两种格式；粘贴到支持富文本的编辑器时会尽量保留原格式。
- “复制纯文本”：只复制文字内容。

居中文字会明确带上 `text-align:center`，普通文字不会被强制改成左对齐。图片会作为文字模块的边界，因此图片前后的文字不会被错误合并。

### 三、下载文章图片

在侧边栏的“图片清单”中点击“一键下载全部图片”。

图片会下载到浏览器默认下载目录中的：

```text
focussend/article-images/
```

文件名示例：

```text
01-image.jpg
02-image.png
```

图片不会自动上传到 Focussend，也不会自动插入到邮件中。请在 Focussend 中按文章顺序手动插入图片。

### 四、把文字模块放入 Focussend

1. 打开 `https://main.focussend.com/`，进入需要编辑的邮件模板。
2. 刷新页面后打开扩展侧边栏。
3. 确认侧边栏显示“Focussend 已连接”。
4. 在“自由排版”区域选择要放入的文字模块。
5. 点击“放置到 Focussend”。
6. 扩展会提示你在页面中点击一个具体的文字编辑区域。
7. 点击目标区域后，等待写入结果和状态提示。

每次写入都必须由你重新选择目标区域。已放置的模块仍可再次放置；图片模块需要手动插入后，再在侧边栏标记为“已放置”或“已跳过”。

## 常见问题

### 侧边栏显示“未连接”或按钮无法使用

请按顺序检查：

1. 当前标签页是否为 QD China 新闻详情页或 Focussend 页面。
2. 扩展加载或更新后，是否刷新了该网页。
3. 是否在扩展管理页重新加载了扩展。
4. 是否重新打开侧边栏。

扩展刚更新后，通常需要“重新加载扩展 + 刷新页面”才能让内容脚本生效。

### 采集不到正文

确认页面是 QD China 中文新闻详情页，而不是产品页、列表页或搜索页。可以在侧边栏的“高级设置与诊断”中点击“正文识别详情”，查看正文容器识别结果。

### Focussend 中找不到可写入位置

先确认侧边栏显示“Focussend 已连接”。然后点击“放置到 Focussend”，再直接点击目标文字编辑区域；不要只选中模板外层容器。

### 扩展更新后功能仍是旧版本

重新执行：

```powershell
npm run build
```

然后在 `edge://extensions/` 或 `chrome://extensions/` 点击该扩展的“重新加载”，最后刷新已打开的 QD China 和 Focussend 页面。

## 开发与检查

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

项目架构说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
