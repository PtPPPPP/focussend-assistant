# QD 推送助手

一个可本地加载到 Chrome 或 Edge 的 Manifest V3 扩展，用于采集 QD China 中文新闻详情页的正文图片和有序文字模块。

## 功能

- 识别文章标题、发布日期和正文区域。
- 精确扫描正文图片，保留网页顺序并过滤二维码、Logo 和装饰图。
- 显示图片预览，支持选择后下载。
- 按正文顺序生成文字模块：普通文字连续合并；遇到居中文字或图片时切分。
- 使用最终计算出的 `text-align` 判断居中，居中文字复制时显式保留 `text-align:center`。
- 每个文字模块支持“复制带格式”和“复制纯文本”。带格式复制同时提供 `text/html` 与 `text/plain`，尽量保留颜色、加粗、字号、斜体、下划线、行高、字距、段落样式与链接。

扩展不会向 Focussend 或其它网站注入脚本，也不会自动写入编辑器、创建模块、上传图片或发送邮件。

## 安装

```powershell
git clone https://github.com/PtPPPPP/focussend-assistant.git
cd focussend-assistant
npm install
npm run build
```

在 Edge 打开 `edge://extensions/`，或在 Chrome 打开 `chrome://extensions/`：

1. 开启“开发人员模式”。
2. 点击“加载解压缩的扩展”。
3. 选择项目中的 `dist` 文件夹。

## 使用

1. 打开 QD China 中文新闻详情页，地址通常为 `https://www.qd-china.com/zh/news/detail/...`。
2. 刷新页面后打开扩展侧边栏。
3. 点击“采集当前推送”。
4. 在“文字采集”中查看每个模块，按需复制带格式或纯文本。
5. 在“正文图片”中勾选需要的图片，然后点击“下载选中图片”。

如果网页内容更新，可点击“重新采集文字”覆盖已保存的文字模块；图片列表不会因该操作被改写。

## 开发检查

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```
