# Focussend Module Assistant

[简体中文](README.md) · **English**

Collect a Chinese news article from QD China in the Chrome or Edge side panel, then place its title and text into an existing Focussend email template. Choose the order that fits your layout. Preview and download images in article order.

**Clicking a target replaces all the text in that editor.** Try one block in a copy of your template first. The extension leaves module creation, image uploads and placement, saving, and sending to you.

## Installation

Install Git, Node.js (24.x recommended), and npm. Use Chrome 116 or later, or a version of Microsoft Edge that supports the extension side panel.

~~~sh
git clone https://github.com/PtPPPPP/focussend-assistant.git
cd focussend-assistant
npm ci
npm run build
~~~

1. Open `chrome://extensions/` or `edge://extensions/` in the address bar.
2. Enable **Developer mode**, click **Load unpacked**, and select the project's **`dist/`** directory.
3. Refresh any open QD China and Focussend tabs. On a supported page, click the extension's toolbar icon to open the side panel.

After updating the source, run `npm run build` again, reload the extension on the extensions page, and refresh both sites.

## From article to email draft

The interface is in Chinese. The steps below include the labels you will see.

### 1. Collect and review an article

Open a Chinese news article on [QD China](https://www.qd-china.com/) with a path matching `/zh/news/detail/<article-id>`. When the panel shows **QD China 已连接** (connected), click **采集文章** (collect) or **重新采集** (collect again). Check the title and the counts of content blocks and images.

The extension keeps the original order. Titles and images stand alone. Consecutive paragraphs with the same alignment form one block. An image or a change in alignment starts a new block. For example, two regular paragraphs followed by an image and a centered caption produce three blocks.

The panel keeps one current article. Before switching articles, open **高级设置与诊断 → 文章与数据** (Advanced settings and diagnostics → Article and data) and click **导出 JSON** (export JSON) to keep a copy. To restore it, use **导入文章 JSON** on the empty home screen or **导入 JSON** in advanced settings. The extension validates the article, blocks, and image references before replacing the current article. Use files you exported yourself.

### 2. Place the title and text

1. Open a template with editable text modules in [Focussend](https://main.focussend.com/). Look for **Focussend 已连接** (connected) in the panel.
2. Under **自由排版** (free layout), choose a title or text block. Review the preview and click **放置到 Focussend** (place in Focussend).
3. Click the Froala text area you want to replace. You can click **取消放置** (cancel) before choosing a target. Select a target for each placement, including when the editor is inside an iframe.
4. Check the text, lists, links, colors, and bold formatting. If the panel reports lost formatting, adjust it in the editor or use **复制纯文本** (copy plain text) to paste manually.
5. Repeat for the remaining blocks, insert images as needed, then preview and save the draft in Focussend.

The extension checks the target's text and formatting on the page and looks for changes in other editors in the same frame. Confirm that Focussend has saved the draft separately.

### 3. Download and insert images manually

Click **一键下载全部图片** (download all images). For one image, select its block under **自由排版**, review the surrounding text, and click **下载图片** (download image) or **复制 URL** (copy URL). Single downloads keep the original image number. Batch downloads skip duplicate and invalid URLs, so numbers may have gaps.

~~~text
Downloads/
└── QD推送图片/
    └── Article title/
        ├── 01.jpg
        └── 02.png
~~~

- The extension cleans special characters from the folder name, limits it to 100 characters, and uses `未命名推送` for an empty title.
- **If a filename is taken, the browser adds a suffix** such as `01 (1).jpg`. The extension attempts to remove old files for the article or selected image only after all requested downloads finish and their records are saved. Keep permanent copies in another folder.
- **下载完成** counts only downloads the browser confirms as complete. A failed download, invalid URL, or 60-second timeout leaves the old files in place. A timed-out download may still finish, so check the browser's downloads list before retrying.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| The panel cannot connect | Check the URL, refresh the webpage, then click ↻ in the panel. This button only rechecks the connection. |
| Some paragraphs are missing or unrelated text appears | On the article page, open **高级设置与诊断 → 正文识别详情** (article detection details). Review the body container, boundaries, and quality score. |
| The editor cannot be found or verification fails | Inspect the actual text first. Use **诊断编辑器** (diagnose editor) and **Frame Route Inspector**. Select the target again after a reload, iframe replacement, or the 15-minute route expiry. |
| You want to test a write | **测试 Froala 写入** and **测试 Focussend 放置链路** can change editor content. Use a copy of the template. |

## Permissions and data

The [Manifest V3 configuration](public/manifest.json) limits host access to HTTP and HTTPS pages on `qd-china.com` and `www.qd-china.com`, plus `https://*.focussend.com/*` and its matching frames. Collection is limited to the Chinese news detail pages described above.

| Permission | Purpose |
| --- | --- |
| `sidePanel`, `tabs` | Enable the panel for the active tab and distinguish article pages from editor pages. |
| `scripting` | Inspect accessible frames and inject content scripts again if needed. |
| `storage` | Store the current article, selected block, selectors, style presets, logs, and image download records locally. Target routes use session storage when available. |
| `downloads` | Start downloads and clean up previously tracked files and their browser download records. |

Image previews and downloads contact the image hosts. Review article exports and logs before sharing them. They can include article text, URLs, or editor details.

## Development and verification

~~~sh
npm run lint
npm run typecheck
npm test
npm run build
~~~

`npm run dev` starts the Vite development server only. A full build also runs the [esbuild script](scripts/build-extension.mjs) to bundle the service worker and both content scripts. Use `npm run test:watch` for continuous testing.

| Entry point | Responsibility |
| --- | --- |
| [Article adapter](src/sites/qdChinaAdapter.ts) | Find the article boundaries and extract text and images in DOM order. |
| [Block grouping](src/focussend/moduleChunker.ts) · [Side panel](src/sidepanel/App.ts) | Build content blocks and handle previews, selection, and placement. |
| [Service worker](src/background/serviceWorker.ts) · [Editor writer](src/focussend/moduleWriter.ts) | Route requests to the selected frame, write rich text, and verify the result. |
| [Download plan](src/shared/imageDownloads.ts) · [Downloader](src/background/imageDownloader.ts) | Generate image paths, clean up old records, and start downloads. |

See the [architecture guide](docs/ARCHITECTURE.md) for details. The [automated tests](tests/) use Vitest and jsdom. After changing editor logic, try placing two different blocks in a template copy in a real browser. Check that other areas stayed unchanged, then save and reopen the draft to verify the result.
