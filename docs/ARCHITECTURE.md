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
- images are independent hard-boundary chunks;
- disabled or empty blocks are skipped.

The chunker is the current production text-module model. The older standalone `ArticleTextModule` model is not part of the active placement workflow.

## Side Panel

`src/sidepanel/App.ts` owns the current user workflow:

- active tab and Content Script health;
- article collection and stored state;
- chunk filters and chunk selection;
- Focussend target picker and placement state;
- image download feedback;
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

The mapping is held in service-worker memory. If MV3 suspends the service worker, a selected temporary route can be lost and the user must select the target again. Persistent route recovery is a Phase B item.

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

The Side Panel sends the complete plan to the Background. The Background does not regenerate the filename.

`src/background/imageDownloader.ts` performs two operations:

1. remove previously managed files for the same article or selected image;
2. start the current download tasks with `saveAs: false` and `conflictAction: "overwrite"`.

Only files recorded in `managedArticleDownloads` can be automatically removed. The browser extension cannot safely delete arbitrary user files, manually moved files, manually renamed files, or files for which Chrome no longer has a download record.

## Storage

`src/shared/storage.ts` stores the main application state under:

```text
focussend-assistant-state
```

It contains:

- current `ParsedArticle`;
- `LayoutSession` and chunk statuses;
- Focussend selectors;
- style presets;
- application logs.

`src/shared/managedDownloads.ts` stores plugin-owned image download records under:

```text
managedArticleDownloads
```

Each record contains the stable article key, sanitized folder name, relative filenames, Chrome download IDs when available, and the update time.

## Security boundaries

- QD and Focussend content scripts are separate bundles.
- Focussend writes are routed to the sender-provided frame ID.
- Rich text HTML is sanitized before it is written.
- Batch download paths are restricted to the `QD推送图片/` root and reject traversal, backslashes, colons, and control characters.
- The extension does not use `<all_urls>`.

## Known later-phase items

The following are intentionally not changed in Phase A:

- service-worker route persistence;
- frame record lifecycle and stale-frame cleanup;
- reasons for a frame not being injected;
- async operation versioning;
- fixed Froala verification timing;
- dynamic content-script duplicate-injection protection;
- permanent MutationObserver optimization;
- old `ArticleTextModule` and unused CSS cleanup;
- complete `App.ts` decomposition;
- diagnostic UI productization.
