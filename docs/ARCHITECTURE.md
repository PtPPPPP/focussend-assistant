# Architecture

## Runtime flow

```text
QD China article page
  → qdChinaContentScript
  → qdChinaAdapter
  → ParsedArticle
  → chrome.storage.local
  → Side Panel
  → ModuleChunk
  → user-selected Focussend target
  → Focussend Content Script
  → Background Service Worker
  → exact frame route
  → Froala writer and verification
```

## QD China Content Script

`src/content/qdChinaContentScript.ts` is injected on QD China host pages. It handles:

- `PING`
- `COLLECT_ARTICLE`
- `DEBUG_ARTICLE_REGION`

The content script delegates article recognition to `src/sites/qdChinaAdapter.ts`. The adapter identifies the Chinese news detail path, locates title and publication date, limits the body region, scans text and images in DOM order, and applies the existing quality guard.

The article scanner is intentionally separate from downloading. It returns `ParsedArticle` with ordered `ArticleBlock[]` and `ArticleImage[]`.

## ModuleChunk

`src/focussend/moduleChunker.ts` converts ordered article blocks into the current free-layout model:

- title blocks remain independent;
- consecutive normal text blocks are merged;
- consecutive centered text blocks are merged;
- a normal/center alignment change creates a new text chunk;
- consecutive list items are wrapped as semantic `ul` or `ol` blocks;
- images are independent hard-boundary chunks;
- disabled or empty blocks are skipped.

The chunker is the current production text-module model. The older standalone `ArticleTextModule` model is not part of the active placement workflow.

## Side Panel

`src/sidepanel/App.ts` owns the current user workflow:

- active tab and Content Script health;
- article collection and stored state;
- chunk filters and chunk selection;
- Focussend target picker and current selection;
- image download feedback;
- a primary one-click image download card outside advanced diagnostics;
- diagnostics and logs.

Selecting a content chunk only updates:

```text
selectedChunkId
  → storage
  → selected card attributes
  → selected chunk detail panel
```

It does not replace the whole `#app` DOM. The `.chunk-list`, its scroll position, focused button, advanced `<details>` state, and unrelated diagnostic areas remain in place.

Other operations that replace the complete view, such as a new article collection or a full state refresh, still use the existing render path.

## Focussend Content Script

`src/content/focussendContentScript.ts` is an independent content script. It is injected on Focussend pages and all matching frames.

It handles:

- `PING` and frame candidate reporting;
- editor diagnostics;
- element and text target picking;
- module detection;
- live page probes;
- `WRITE_TEXT_CHUNK`;
- fixed Froala write tests and persistence checks.

The selected DOM element remains owned by the content-script frame. The side panel never invents a frame ID.

## Background Service Worker and frame routing

`src/background/serviceWorker.ts` controls:

- Side Panel enablement for QD China and Focussend;
- content-script hello and frame records;
- picker broadcast commands;
- selected target route creation;
- exact-frame PING and write routing;
- image download requests.

`src/background/frameRouting.ts` keeps the temporary mapping:

```text
targetId → tabId + frameId + frame URL
```

The selected route metadata is also persisted by `src/background/routePersistence.ts` in `chrome.storage.session` when available, with `chrome.storage.local` as a compatibility fallback. Only lightweight metadata is persisted:

```text
targetId
pickerSessionId
tabId
frameId
frameUrl
createdAt
updatedAt
```

Routes expire after 15 minutes. A route restored after service-worker restart is not trusted immediately: the Background sends an exact-frame `PING`, checks that the response is a Focussend Content Script, and compares the frame origin when the stored URL is not `about:`. Failed recovery removes the stale route and returns a route-specific error.

The active picker session remains ephemeral. If the service worker restarts while the user is still picking, the content script eventually stops the picker on timeout or page hide; the user can start a new picker session. DOM elements and event listeners are never persisted.

## Image download plan

`src/shared/imageDownloads.ts` is the single source of truth for image download naming.

```text
ParsedArticle
  → ArticleImageDownloadPlan
  ├─ articleKey
  ├─ folderName
  ├─ items[].imageId
  ├─ items[].filename
  └─ items[].relativePath
```

The current path format is:

```text
QD推送图片/<sanitized article title>/01.jpg
```

The plan keeps article order, uses ASCII numeric filenames, preserves a reliable image extension, and records invalid URLs in `skipped`.

The Side Panel sends the complete plan to the Background. The background requests the planned path with `saveAs: false` and `conflictAction: "uniquify"`. The browser may add a suffix when a file exists.

`src/background/imageDownloader.ts` queues requests in the service worker so concurrent requests cannot replace each other's storage updates. Within a request the downloads run concurrently. `src/background/downloadStatus.ts` checks each ID with `chrome.downloads.search` immediately and then once per second for up to 60 seconds. Only completed downloads in the requested folder count as successes. The record uses the actual relative filename.

If any item fails, times out, or is skipped as invalid, the previous files are retained alongside any confirmed successes. A timeout does not cancel a browser download. After a fully successful request, the worker saves the new records before attempting cleanup. It protects paths and IDs still in use, checks extension ownership and the recorded path, then removes obsolete files within the requested scope. Failed removal leaves browser history intact.

## Storage

`src/shared/storage.ts` stores the main application state under:

```text
focussend-assistant-state
```

It contains:

- current `ParsedArticle`;
- `LayoutSession` and current selected chunk;
- Focussend selectors;
- style presets;
- application logs.

`src/shared/managedDownloads.ts` stores plugin-owned image download records under:

```text
managedArticleDownloads
```

Each record contains the stable article key, sanitized folder name, relative filenames, Chrome download IDs when available, and the update time.

Main application writes are serialized by the storage module. This prevents concurrent log, article, or layout updates from replacing one another with an older read-modify-write result.

## Frame diagnostics

`GET_FRAME_DIAGNOSTICS` performs a current probe instead of returning only historical `CONTENT_SCRIPT_HELLO` records:

```text
chrome.scripting.executeScript(allFrames)
  → enumerate currently reachable frame IDs and URLs
  → exact-frame PING
  → status YES/NO and reason category
```

Historical hello records remain observational cache data. A new probe replaces the per-tab cache, so removed or navigated frames do not remain indefinitely as `Injected: YES`.

Possible no-injection reason categories are deliberately conservative:

```text
No receiver
Frame disappeared
Unsupported URL
Permission mismatch
About blank / inherited origin
Content script error / unknown
```

The extension does not add `webNavigation` permission for this probe; it uses the existing `scripting` permission and exact frame messages.

## Content-script initialization and picker lifecycle

Both production content scripts claim a `Symbol.for` initialization slot. A fallback `executeScript` therefore cannot register a second message listener or create a second Focussend target session in the same frame.

The fallback injection path is guarded per tab and script:

```text
PING
  → only if still unavailable, executeScript once
  → poll PING until initialization or timeout
```

The text target picker starts its MutationObserver only while the picker is running. It disconnects the observer and capture listeners on stop, cancel, timeout, page hide, or destroy.

## Writer verification and async freshness

Froala write verification is scoped to the exact target element. It records the target HTML/text before writing, requires the target content to change, polls for the expected content for up to 2.5 seconds, and performs a short stabilization check afterward. A matching string elsewhere on the page cannot satisfy the target verification.

Side Panel refreshes and tab operations use generation guards. An older scan, diagnostic response, or write response cannot overwrite the state for a newer tab or URL.

## Security boundaries

- QD and Focussend content scripts are separate bundles.
- Focussend writes are routed to the sender-provided frame ID.
- Rich text HTML is sanitized before it is written.
- Batch download paths are restricted to the `QD推送图片/` root and reject traversal, backslashes, colons, and control characters.
- The extension does not use `<all_urls>`.

## Known later-phase items

The following are intentionally not changed in Phase A:

- deeper service-worker route recovery behavior under browser-specific suspension;
- frame lifecycle details that only a real browser can expose;
- async cancellation for every low-priority diagnostic action;
- deeper Froala persistence semantics inside undocumented Focussend internals;
- old `ArticleTextModule` and unused CSS cleanup;
- complete `App.ts` decomposition;
- diagnostic UI productization.
