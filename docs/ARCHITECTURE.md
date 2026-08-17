# Architecture

## Scope

本项目是一个浏览器扩展，不是 Focussend 自动化机器人。扩展负责把文章内容整理成可选择的内容块，并协助用户完成当前编辑位置的写入。

## Default workflow

```text
QD China DOM
  → QdChinaAdapter
  → ArticleBlock
  → RichText normalize
  → ModuleChunk
  → LayoutSession
  → user chooses any chunk
  → user chooses any target
  → Focussend Froala adapter
  → ExactWriteTarget
  → module writer
  → verification
  → update selected chunk state
```

文字内容块写入前必须取得 `ExactWriteTarget`。写入结束后立即释放目标注册，不把页面元素、快照或目标选择持久化到存储。已放置的内容块仍可以再次放置。

图片不再是任务推进边界。用户在 Focussend 中手动处理图片后，只在侧边栏把对应图片内容块标记为已放置或跳过。

## Major modules

### Production

- `src/sites/qdChinaAdapter.ts`: 只负责 QD China 文章定位和采集。
- `src/focussend/moduleChunker.ts`: 把文章块整理成标题、连续文字和图片任务。
- `src/focussend/layoutSession.ts`: 管理内容块、选中内容块和每个内容块的放置状态，不维护顺序游标。
- `src/focussend/exactWriteTarget.ts`: 负责用户选择目标、指纹校验和一次性目标生命周期。
- `src/focussend/adapters/focussendFroalaAdapter.ts`: Focussend 专用 Froala 适配器。
- `src/focussend/moduleWriter.ts`: 写入 HTML 并校验富文本结果。

生产内容脚本不包含模块复制、全量填充或旧任务控制逻辑。

### Diagnostics

`src/focussend/diagnostics/` 只放编辑器诊断、模块识别和元素拾取代码。内容脚本按诊断命令延迟加载这些代码，默认写入流程不依赖诊断模块。

### Messaging

- `RuntimeMessage` 只描述侧边栏到页面的命令。
- `RuntimeEvent` 只描述内容脚本到侧边栏的事件。
- `shared/messaging.ts` 统一处理跨 tab、跨 frame 的调用。
- `AppError` 统一错误码、用户提示和调试信息，侧边栏不直接展示浏览器原始连接异常。

### Storage

Chrome storage 只保存文章、内容块、内容块放置状态、选中内容块、选择器配置、样式和日志。状态版本为 `schemaVersion: 3`。读取旧 V2 状态时，仅把 `completedChunkIds` 映射为 `placed`、`skippedChunkIds` 映射为 `skipped`，不迁移当前游标，也不保存 Focussend 目标。

## Focussend contract

已知 Focussend host 必须命中 Froala 编辑器：

```text
.fr-element.fr-view
```

如果点击位置不在 Froala 范围内，目标解析直接失败。通用 contenteditable 适配器只服务非 Focussend 页面，不能覆盖 Focussend 的失败结果。

Focussend content script 注册在顶层页面和 iframe。background 会记录每个 frame 的 URL、origin、frameId、是否顶层及注入时间；侧边栏通过 `PING` 检查当前页面连接。

## Safety rules

- 不绕过跨域 iframe 的同源策略。
- 不在没有用户点击的情况下打开侧边栏或执行页面写入。
- 不从全局页面选择器猜测写入目标。
- 不自动点击保存、发送、复制或模块创建按钮。
- 写入前由 background 对已选 frame 精确 `PING`，content script 只校验当前局部模块和注册目标；写入后校验文本、持久性和富文本标记。
## Focussend target session

Focussend 的 DOM 目标只由对应 frame 的 content script 持有：`FrameLocalTarget` 内部保存当前 `HTMLElement` 和局部模块引用，不含 `frameId` 或 frame URL。Content script 与 Side Panel 只交换 `targetId` 和预览信息，不传 CSS selector、fingerprint 或 DOM 快照。

选择过程使用 `pickerSessionId`。Background 只信任 `chrome.runtime.onMessage` 的 `sender.frameId`，用第一个有效选择建立一次性 `ActiveTargetRoute`，并向其他 frame 发送停止指令；后到的选择返回 `STALE_PICKER_SESSION`。Side Panel 发起放置时只传 `targetId`，Background 先向路由 frame 精确 `PING`，再向同一 frame 精确发送写入命令；成功、失败或断连后都删除路由。写入前后在同一局部模块内重新确认 Froala，随后比较 T0、T300 和 T1000 的目标内容及其他 editor 的 hash。若 1 秒后恢复旧内容，返回 `WRITE_ROLLED_BACK`；若其他 editor 改变，返回 `WRITE_TARGET_MISMATCH`。

`livePageProbe.ts` 只做诊断，列出当前页面、frame、Froala 数量、可见数量、编辑器描述和当前选择，不自动猜测目标。

## Free placement contract

侧边栏的生产写入流程只有一次性会话：

```text
selectedChunkId → pickerSessionId → targetId → Background ActiveTargetRoute → exact-frame WRITE_TEXT_CHUNK → cleanup
```

content script 不拥有文章顺序，也不读取或写入内容块状态。收到写入请求后，它只根据 `articleId + chunkId` 在本地重新解析实际内容块，防止异步请求使用旧内容。写入文本持续存在且其他编辑器未变化时，即使部分富文本标记未保留，也返回 `partial` 警告并允许内容块进入 `placed`。
