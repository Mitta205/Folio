export type StudioMode = 'edit' | 'annotate' | 'insert' | 'organize' | 'fonts' | 'settings';

export type ToolType =
  | 'select'
  | 'editText'
  | 'addText'
  | 'hand'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'note'
  | 'ink'
  | 'marker'
  | 'pencil'
  | 'eraser'
  | 'rect'
  | 'roundedRect'
  | 'ellipse'
  | 'triangle'
  | 'line'
  | 'arrow'
  | 'image'
  | 'signature';

export type PdfFontFamily = 'sans' | 'serif' | 'mono';
export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type RotationAngle = 0 | 90 | 180 | 270;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextStyle {
  fontFamily: PdfFontFamily;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  align: TextAlign;
  lineHeight: number;
  letterSpacing: number;
  /** 'auto' uses sampledBackgroundColor, 'transparent' draws no mask, or hex string */
  backgroundColor: string;
  sampledBackgroundColor: string;
  /** Optional custom uploaded TTF/OTF font ID bound to this block */
  customFontId?: string;
  /** Explicit recognized/selected display font family name (e.g. 'Garamond', 'Roboto', 'Calibri') */
  customFontFamily?: string;
  /** Optional optical stroke thickness tweak in pt (0 = default, positive = thicker/heavier) */
  strokeWeight?: number;
}

export interface PdfFontDescriptorInfo {
  isSerif?: boolean;
  isMonospace?: boolean;
  isScript?: boolean;
  isSymbolic?: boolean;
  isItalic?: boolean;
  isEmbedded?: boolean;
  fontWeight?: number;
  stemV?: number;
  descriptorFamily?: string;
}

export interface TextBlock {
  id: string;
  isOriginal: boolean;
  isModified: boolean;
  /** True raw PostScript/PDF font name extracted from PDF dictionary (e.g. 'ABCDEF+Garamond-Bold') */
  detectedPdfFont?: string;
  /** Clean normalized font family name (e.g. 'Garamond', 'Helvetica', 'Times New Roman') */
  detectedFontFamily?: string;
  /** Font descriptor traits parsed directly from the PDF binary (/FontDescriptor & OpenType name table) */
  detectedFontDescriptor?: PdfFontDescriptorInfo;
  originalText: string;
  originalRect: Rect;
  originalLineRects: Rect[];
  originalStyle: TextStyle;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  style: TextStyle;
}

export type FontResolutionStatus = 'custom' | 'standard' | 'web' | 'system' | 'missing';

export interface HybridFontMetadata {
  isHybrid: boolean;
  sourceNote?: string;
  rawPdfFonts?: string[];
  glyphOrigins?: Record<string, 'pdf' | 'ai'>;
  estimatedRegularStemWidth?: number;
  thicknessOffset?: number;
  sourceDocTitle?: string;
}

export interface CustomFontAsset {
  id: string;
  familyName: string;
  fileName: string;
  /** Canonical PDF font family names this uploaded TTF/OTF is bound to replace */
  boundPdfFamilies: string[];
  bytes: Uint8Array;
  createdAt: number;
  /** CSS/OpenType numeric weight (e.g. 400 for Regular, 700 for Bold) */
  fontWeight?: number;
  /** CSS/OpenType posture ('normal' or 'italic') */
  fontStyle?: 'normal' | 'italic';
  /** Optional persisted provenance metadata for hybrid-retrieved fonts */
  hybridMetadata?: HybridFontMetadata;
}

export interface SimilarFontSuggestion {
  family: string;
  reason: string;
}

export interface FontAuditEntry {
  canonicalFamily: string;
  rawPdfFonts: string[];
  fallbackCategory: PdfFontFamily;
  blockCount: number;
  status: FontResolutionStatus;
  activeCssFamily: string;
  matchedFontLabel: string;
  installAdvice: string;
  isEmbeddedInPdf?: boolean;
  recommendedSimilar: SimilarFontSuggestion[];
  customFontId?: string;
  googleFontFamily?: string;
}

export interface OpenRouterModelOption {
  id: string;
  label: string;
  provider?: string;
  badge?: string;
  recommended?: boolean;
  contextLength?: number;
  promptPricePerMillion?: number;
}

export interface AssistantStatusResponse {
  openrouterConnected: boolean;
  openrouterSource: 'oauth' | 'env' | null;
  callbackUrl: string;
  recommendedModels: OpenRouterModelOption[];
  openrouterModels: OpenRouterModelOption[];
}

export interface ProposedAiEdit {
  id: string;
  blockId: string;
  pageId: string;
  pageNumber: number;
  reason: string;
  originalText: string;
  proposedText: string;
  status: 'pending' | 'applied' | 'dismissed';
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  action?: 'summarize' | 'edit' | 'chat';
  content: string;
  providerLabel?: string;
  edits?: ProposedAiEdit[];
  createdAt: number;
}

export interface MarkupOverlay {
  id: string;
  type: 'highlight' | 'underline' | 'strikethrough';
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  opacity: number;
}

export interface NoteOverlay {
  id: string;
  type: 'note';
  x: number;
  y: number;
  color: string;
  author: string;
  content: string;
  createdAt: number;
  resolved?: boolean;
}

export type InkBrushType = 'pen' | 'marker' | 'pencil';

export interface InkOverlay {
  id: string;
  type: 'ink';
  brushType?: InkBrushType;
  points: Array<{ x: number; y: number }>;
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
}

export type ShapeKind = 'rect' | 'roundedRect' | 'ellipse' | 'triangle' | 'line' | 'arrow';

export interface ShapeOverlay {
  id: string;
  type: 'shape';
  shapeKind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** For line and arrow endpoints in page coordinates */
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  strokeColor: string;
  strokeWidth: number;
  fillColor: string; // 'transparent' or hex
  opacity: number;
}

export interface ImageOverlay {
  id: string;
  type: 'image' | 'signature';
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  opacity: number;
  aspectRatio: number;
}

export type OverlayItem =
  | MarkupOverlay
  | NoteOverlay
  | InkOverlay
  | ShapeOverlay
  | ImageOverlay;

export interface HistoryEntry {
  id: string;
  label: string;
  detail?: string;
  timestamp: number;
  pages: PageDescriptor[];
}

export type StudioTheme = 'light' | 'warm' | 'dark';
export type StudioAccent = 'blue' | 'emerald' | 'indigo' | 'slate' | 'crimson' | 'amber';
export type StudioDensity = 'comfortable' | 'compact';

export interface StudioSettings {
  theme: StudioTheme;
  accent: StudioAccent;
  canvasGrid: boolean;
  pageShadows: boolean;
  showPageCaptions: boolean;
  showTextOutlines: boolean;
  showHistoryPanel: boolean;
  density: StudioDensity;
  defaultZoom: number | 'fit';
  zoomStep: number;
  maxHistorySteps: number;
  autoSaveMs: number;
  reviewerName: string;
}

export interface PageDescriptor {
  id: string;
  /** References DocumentSource.id, or null if a user-inserted blank page */
  sourceId: string | null;
  /** 1-based page number inside the source PDF */
  sourcePageNumber: number;
  /** Additional rotation applied in Folio (0 | 90 | 180 | 270) */
  rotation: RotationAngle;
  /** Visual width in PDF points at current rotation */
  width: number;
  /** Visual height in PDF points at current rotation */
  height: number;
  textBlocks: TextBlock[];
  textExtracted: boolean;
  overlays: OverlayItem[];
}

export interface PdfSourceRecord {
  id: string;
  name: string;
  bytes: Uint8Array;
}

export interface StudioDocument {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pages: PageDescriptor[];
  sources: Record<string, PdfSourceRecord>;
}

export interface StoredDocumentSummary {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: number;
  editCount: number;
}

export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  aspectRatio: number;
  createdAt: number;
}

export interface SelectionTarget {
  pageId: string;
  kind: 'textBlock' | 'overlay';
  itemId: string;
}

export interface SearchMatch {
  pageId: string;
  pageIndex: number;
  blockId: string;
  startIndex: number;
  length: number;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function fontFamilyToCss(family: PdfFontFamily): string {
  switch (family) {
    case 'serif':
      return 'Georgia, "Times New Roman", "Playfair Display", serif';
    case 'mono':
      return '"IBM Plex Mono", "Courier New", Courier, monospace';
    case 'sans':
    default:
      return 'Helvetica, Arial, "DM Sans", -apple-system, sans-serif';
  }
}
