export type ArticleBlockType =
  | "title"
  | "date"
  | "lead"
  | "heading"
  | "paragraph"
  | "caption"
  | "image";

export interface ArticleBlock {
  id: string;
  type: ArticleBlockType;
  text: string;
  html?: string;
  sourceHtml?: string;
  paragraphStyle?: string;
  textAlignment?: "centered" | "normal";
  listType?: "unordered" | "ordered";
  domIndex?: number;
  level?: 1 | 2 | 3;
  src?: string;
  alt?: string;
  caption?: string;
  imageIndex?: number;
  previousText?: string;
  nextText?: string;
  enabled: boolean;
}

export type TextModuleAlignment = "normal" | "center";

export interface ArticleTextModule {
  id: string;
  type: "text";
  alignment: TextModuleAlignment;
  blocks: ArticleBlock[];
  html: string;
  plainText: string;
}

export interface ArticleImage {
  id: string;
  index: number;
  src: string;
  alt: string;
  caption: string;
  previousText: string;
  nextText: string;
  handled: boolean;
  filename: string;
}

export interface ParsedArticle {
  version: 1;
  id: string;
  title: string;
  publishedAt: string;
  url: string;
  collectedAt: string;
  blocks: ArticleBlock[];
  images: ArticleImage[];
}

export interface TitleModuleChunk {
  id: string;
  type: "title";
  blocks: ArticleBlock[];
  text: string;
  html: string;
  richText: RichTextDocument;
}

export interface TextModuleChunk {
  id: string;
  type: "text";
  alignment: TextModuleAlignment;
  blocks: ArticleBlock[];
  text: string;
  html: string;
  richText: RichTextDocument;
}

export interface ImageModuleChunk {
  id: string;
  type: "image";
  imageBlock: ArticleBlock;
}

export type ModuleChunk = TitleModuleChunk | TextModuleChunk | ImageModuleChunk;

export interface ModuleChunkStats {
  sourceBlockCount: number;
  titleModuleCount: number;
  textModuleCount: number;
  imageModuleCount: number;
  totalModuleCount: number;
}

export interface FocussendSelectorConfig {
  editorRoot: string[];
  moduleContainer: string[];
  textModules: string[];
  editableArea: string[];
  moduleDuplicateButton: string[];
  moduleDeleteButton: string[];
  moduleMoveHandle: string[];
  saveButton: string[];
  iframeSelectors: string[];
  boldButton: string[];
  italicButton: string[];
  underlineButton: string[];
  colorButton: string[];
  linkButton: string[];
  linkUrlInput: string[];
  linkConfirmButton: string[];
}

export type RichTextMark =
  | { type: "bold" }
  | { type: "italic" }
  | { type: "underline" }
  | { type: "color"; value: string }
  | { type: "link"; href: string };

export interface RichTextSpan {
  text: string;
  marks: RichTextMark[];
}

export interface RichTextDocument {
  spans: RichTextSpan[];
}

export interface RichTextPayload {
  text: string;
  html: string;
  links: Array<{ text: string; href: string }>;
  document: RichTextDocument;
}

export type EditorKind = "focussend-froala" | "generic-contenteditable";

export type EditorType = "contenteditable" | "textarea" | "quill" | "tinymce" | "ckeditor" | "prosemirror" | "tiptap" | "slate" | "draftjs" | "wangeditor" | "ueditor" | "unknown";

export interface EditorContext {
  element: HTMLElement;
  editorType: EditorType;
  editorKind: EditorKind;
  editableSelector: string;
  supportsHtml: boolean;
  insideIframe: boolean;
}

export interface RichTextVerificationResult {
  exactTarget: boolean;
  contentChanged: boolean;
  textMatched: boolean;
  boldMatched: boolean;
  colorMatched: boolean;
  linkMatched: boolean;
  italicMatched: boolean;
  underlineMatched: boolean;
  warnings: string[];
}

export interface RichTextWriteResult {
  strategy: string;
  htmlInserted: string;
  htmlImmediatelyAfterInput: string;
  richTextPreserved: boolean;
  verification: RichTextVerificationResult;
}

export interface FormatPipelineDiagnostics {
  sourceHtml: string;
  parsedHtml: string;
  storedHtml: string;
  writerHtml: string;
  plainText: string;
  firstLossLayer: "none" | "layer-1-to-2" | "layer-2-to-3" | "layer-3-to-4";
}

/** DOM target owned exclusively by the content-script context where it was selected. */
export interface FrameLocalTarget {
  targetId: string;
  editable: HTMLElement;
  module: HTMLElement | null;
  editableOrdinal: number;
  previewText: string;
  editorKind: EditorKind;
}

export type ExactWriteTarget = FrameLocalTarget;

export interface ExactWriteTargetInfo {
  targetId: string;
  previewText: string;
  editorKind: EditorKind;
  editableOrdinal: number;
}

export interface ExactWriteTargetPickFailure {
  pickerSessionId: string;
  message: string;
}

export interface ActiveTargetRoute {
  targetId: string;
  pickerSessionId: string;
  tabId: number;
  frameId: number;
  frameUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface FrameRouteInspector {
  pickerSessionId: string | null;
  targetId: string | null;
  selectedFrom: { tabId: number; frameId: number; url: string } | null;
  writeRoutedTo: { tabId: number; frameId: number } | null;
  result: "PENDING" | "PASS" | "FAIL" | "CANCELLED" | null;
  detail?: string;
}

export interface SelectorPick {
  selector: string;
  tagName: string;
  text: string;
  attributes: Record<string, string>;
  role: keyof FocussendSelectorConfig | "imageModule";
}

export interface DiagnosticElement {
  tagName: string;
  selector: string;
  text: string;
  attributes: Record<string, string>;
  dataAttributes: Record<string, string>;
}

export interface IframeDiagnostic {
  src: string;
  sameOrigin: boolean;
  accessible: boolean;
  documentUrl?: string;
  error?: string;
}

export interface EditorDiagnostics {
  url: string;
  generatedAt: string;
  iframeCount: number;
  iframes: IframeDiagnostic[];
  contenteditableCount: number;
  textareaCount: number;
  inputCount: number;
  fileInputCount: number;
  keywordButtons: DiagnosticElement[];
  possibleModuleContainers: DiagnosticElement[];
  possibleDragHandles: DiagnosticElement[];
  possibleEditAreas: DiagnosticElement[];
  frameworkHints: { react: boolean; vue: boolean };
  activeElement: DiagnosticElement | null;
  lastClicked: DiagnosticElement | null;
  editors: Array<Omit<EditorContext, "element">>;
  focussendFroala: {
    detected: boolean;
    editableCount: number;
    editableSelector: string;
  };
}

export interface EmailStyle {
  fontSize: string;
  fontWeight: string;
  color: string;
  lineHeight: string;
  textAlign: "left" | "center";
}

export interface EmailStylePreset {
  title: EmailStyle;
  heading: EmailStyle;
  text: EmailStyle;
  caption: EmailStyle;
}

export type ChunkPlacementStatus = "unplaced" | "placing" | "placed" | "skipped" | "error";

export interface ChunkPlacementState {
  chunkId: string;
  status: ChunkPlacementStatus;
  placedAt?: number;
  lastError?: string;
}

export interface LayoutSession {
  articleId: string;
  chunks: ModuleChunk[];
  selectedChunkId: string | null;
  chunkStates: Record<string, ChunkPlacementState>;
}

export type RichTextPlacementStatus = "not-tested" | "full" | "partial" | "failed";

export interface TextPlacementResult {
  chunkId: string;
  success: boolean;
  textPersisted: boolean;
  richTextStatus: RichTextPlacementStatus;
  warnings: string[];
  persist1s: boolean;
  noCrossWrite: boolean;
  strategy: string;
}

export interface BatchImageDownloadReport {
  total: number;
  started: number;
  succeeded: Array<{ imageId: string; filename: string; downloadId: number }>;
  failed: Array<{ filename: string; message: string }>;
  warnings: string[];
}

export interface ArticleImageDownloadItem {
  imageId: string;
  url: string;
  filename: string;
  relativePath: string;
}

export interface ArticleImageDownloadPlan {
  articleKey: string;
  articleTitle: string;
  folderName: string;
  items: ArticleImageDownloadItem[];
  skipped: Array<{ imageId: string; filename: string; message: string }>;
}

export interface ManagedArticleDownloadFile {
  imageId: string;
  filename: string;
  downloadId?: number;
}

export interface ManagedArticleDownloads {
  articleKey: string;
  articleTitle: string;
  folderName: string;
  files: ManagedArticleDownloadFile[];
  updatedAt: number;
}

export type DownloadCleanupScope = "article" | "item";

export interface LogEntry {
  id: string;
  level: "INFO" | "WARN" | "ERROR" | "DEBUG";
  message: string;
  createdAt: string;
}

export interface StoredState {
  schemaVersion: 3;
  article?: ParsedArticle;
  layoutSession: LayoutSession | null;
  selectors: FocussendSelectorConfig;
  stylePreset: EmailStylePreset;
  logs: LogEntry[];
}

export type RuntimeMessage =
  | { type: "PING" }
  | { type: "COLLECT_ARTICLE" }
  | { type: "DEBUG_ARTICLE_REGION" }
  | { type: "DIAGNOSE_EDITOR" }
  | { type: "START_PICKER" }
  | { type: "STOP_PICKER" }
  | { type: "START_TEXT_TARGET_PICKER"; pickerSessionId: string }
  | { type: "STOP_TEXT_TARGET_PICKER"; pickerSessionId: string }
  | { type: "CLEAR_TEXT_TARGET_VISUAL"; pickerSessionId?: string }
  | { type: "DIAGNOSE_MODULES" }
  | { type: "PLACE_TEXT_CHUNK"; article: ParsedArticle; articleId: string; selectors: FocussendSelectorConfig; stylePreset: EmailStylePreset; targetId: string; chunkId: string }
  | { type: "WRITE_TEXT_CHUNK"; article: ParsedArticle; articleId: string; selectors: FocussendSelectorConfig; stylePreset: EmailStylePreset; targetId: string; chunkId: string }
  | { type: "DIAGNOSE_FORMAT_PIPELINE" }
  | { type: "TEST_FROALA_WRITE"; targetId: string }
  | { type: "RUN_ROUTED_FROALA_TEST"; targetId: string }
  | { type: "RUN_FOCUSSEND_LIVE_PROBE" }
  | { type: "RUN_FOCUSSEND_SMOKE_TEST"; targetId: string }
  | { type: "RUN_ROUTED_SMOKE_TEST"; targetId: string }
  | { type: "DOWNLOAD_IMAGES"; plan: ArticleImageDownloadPlan; cleanupScope: DownloadCleanupScope };

export type RuntimeEvent =
  | { type: "CONTENT_SCRIPT_HELLO"; context: ContentScriptPing["context"]; url: string; isTopFrame: boolean }
  | { type: "SELECTOR_PICKED"; data: SelectorPick }
  | { type: "TEXT_TARGET_PICKED"; pickerSessionId: string; data: ExactWriteTargetInfo }
  | { type: "TEXT_TARGET_INVALIDATED"; data: { targetId?: string; pickerSessionId?: string } }
  | { type: "TEXT_TARGET_PICK_FAILED"; pickerSessionId: string; data: ExactWriteTargetPickFailure }
  | { type: "FRAME_ROUTE_LOG"; message: string };

export interface RuntimeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: import("./errors").AppError;
}

export interface ContentScriptPing {
  context: "qd-china" | "focussend";
  url: string;
  isTopFrame: boolean;
  frameCandidates?: Array<{ index: number; url: string; origin: string }>;
}

export interface FrameInjectionDiagnostic {
  frameId: number | null;
  context?: "qd-china" | "focussend";
  url: string;
  isTopFrame: boolean;
  injectedAt: string;
  status: "YES" | "NO";
  reason?: "No receiver" | "Frame disappeared" | "Unsupported URL" | "Permission mismatch" | "About blank / inherited origin" | "Content script error / unknown";
  certainty?: "known" | "likely" | "unknown";
  source?: "hello" | "probe";
}
