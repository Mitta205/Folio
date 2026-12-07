import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  PdfFontFamily,
  Rect,
  RotationAngle,
  TextBlock,
  TextStyle,
  createId,
} from '../types/pdf';
import { parsePdfFontName } from './fontRegistry';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const loadedDocCache = new Map<
  string,
  { task: pdfjsLib.PDFDocumentLoadingTask; promise: Promise<pdfjsLib.PDFDocumentProxy> }
>();

/**
 * Loads and caches a PDF.js document proxy for a given source ID and bytes.
 */
export function getPdfJsDocument(
  sourceId: string,
  bytes: Uint8Array
): Promise<pdfjsLib.PDFDocumentProxy> {
  const cached = loadedDocCache.get(sourceId);
  if (cached) return cached.promise;

  // Always pass a fresh copy so PDF.js worker transfer doesn't detach our stored Uint8Array
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    useSystemFonts: true,
  });

  const promise = loadingTask.promise.catch((err) => {
    loadedDocCache.delete(sourceId);
    throw err;
  });

  loadedDocCache.set(sourceId, { task: loadingTask, promise });
  return promise;
}

export function clearPdfJsCache(sourceId?: string): void {
  if (sourceId) {
    const existing = loadedDocCache.get(sourceId);
    if (existing) {
      existing.task.destroy().catch(() => {});
      loadedDocCache.delete(sourceId);
    }
    return;
  }
  loadedDocCache.forEach((entry) => {
    entry.task.destroy().catch(() => {});
  });
  loadedDocCache.clear();
}

export async function getSourcePageMeta(
  sourceId: string,
  bytes: Uint8Array
): Promise<Array<{ pageNumber: number; width: number; height: number }>> {
  const doc = await getPdfJsDocument(sourceId, bytes);
  const meta: Array<{ pageNumber: number; width: number; height: number }> = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    meta.push({
      pageNumber: i,
      width: Math.round(vp.width * 100) / 100,
      height: Math.round(vp.height * 100) / 100,
    });
  }
  return meta;
}

/**
 * Renders a PDF page onto a target HTMLCanvasElement at the desired scale and rotation.
 */
export async function renderPdfPageToCanvas(
  sourceId: string,
  bytes: Uint8Array,
  pageNumber: number,
  rotation: RotationAngle,
  scale: number,
  canvas: HTMLCanvasElement
): Promise<{ width: number; height: number; dpr: number }> {
  const doc = await getPdfJsDocument(sourceId, bytes);
  const page = await doc.getPage(pageNumber);
  const effectiveRotation = ((page.rotate || 0) + rotation) % 360;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: scale * dpr, rotation: effectiveRotation });

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not acquire 2D canvas context');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  });

  await renderTask.promise;
  return {
    width: viewport.width / dpr,
    height: viewport.height / dpr,
    dpr,
  };
}

interface RawSpan {
  str: string;
  x: number;
  y: number;
  baselineY: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: PdfFontFamily;
  bold: boolean;
  italic: boolean;
  detectedPdfFont: string;
  detectedFontFamily: string;
}

interface ClusteredLine {
  text: string;
  x: number;
  y: number;
  baselineY: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: PdfFontFamily;
  bold: boolean;
  italic: boolean;
  detectedPdfFont: string;
  detectedFontFamily: string;
  rect: Rect;
}

/**
 * Extracts raw PDF text runs and intelligently reconstructs Acrobat-style
 * editable paragraph/heading/cell text blocks with accurate geometry and metrics,
 * including true PostScript font name recognition from the PDF font table.
 */
export async function extractPageTextBlocks(
  sourceId: string,
  bytes: Uint8Array,
  pageNumber: number,
  rotation: RotationAngle
): Promise<TextBlock[]> {
  const doc = await getPdfJsDocument(sourceId, bytes);
  const page = await doc.getPage(pageNumber);
  const effectiveRotation = ((page.rotate || 0) + rotation) % 360;
  const viewport = page.getViewport({ scale: 1, rotation: effectiveRotation });

  // Populate page.commonObjs font dictionary so we can read real PostScript font names
  try {
    await page.getOperatorList();
  } catch {
    // Fallback to textContent styles if operator list fails
  }

  const textContent = await page.getTextContent();

  const rawSpans: RawSpan[] = [];
  const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;
  const resolvedFontNameCache = new Map<string, string>();

  const getTrueFontName = (resourceName: string): string => {
    const cached = resolvedFontNameCache.get(resourceName);
    if (cached) return cached;
    let resolved = resourceName;
    try {
      if (page.commonObjs && page.commonObjs.has(resourceName)) {
        const obj = page.commonObjs.get(resourceName) as { name?: string } | undefined;
        if (obj && typeof obj.name === 'string' && obj.name.trim()) {
          resolved = obj.name.trim();
        }
      }
    } catch {
      // Keep resourceName fallback
    }
    resolvedFontNameCache.set(resourceName, resolved);
    return resolved;
  };

  for (const item of textContent.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    if (!str || str.trim().length === 0) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontSize = Math.max(5, Math.round(Math.hypot(tx[2], tx[3]) * 10) / 10);
    const x = tx[4];
    const baselineY = tx[5];
    const width = Math.max(2, item.width > 0 ? item.width : str.length * fontSize * 0.52);
    const topY = baselineY - fontSize * 0.88;
    const height = fontSize * 1.18;

    const realPdfFontName = getTrueFontName(item.fontName);
    const parsedFont = parsePdfFontName(realPdfFontName, styles[item.fontName]?.fontFamily);

    rawSpans.push({
      str,
      x,
      y: topY,
      baselineY,
      width,
      height,
      fontSize,
      fontFamily: parsedFont.fallbackCategory,
      bold: parsedFont.bold,
      italic: parsedFont.italic,
      detectedPdfFont: parsedFont.rawName,
      detectedFontFamily: parsedFont.canonicalFamily,
    });
  }

  if (rawSpans.length === 0) return [];

  // Sort primarily by baseline Y (binned smoothly), then left X
  rawSpans.sort((a, b) => {
    const dy = a.baselineY - b.baselineY;
    const tol = Math.min(a.fontSize, b.fontSize) * 0.42;
    if (Math.abs(dy) <= tol) {
      return a.x - b.x;
    }
    return dy;
  });

  // Step 1: Cluster horizontal spans into clean lines (without crossing table column gaps)
  const lines: ClusteredLine[] = [];
  for (const span of rawSpans) {
    const prev = lines[lines.length - 1];
    if (prev) {
      const sameBaseline =
        Math.abs(span.baselineY - prev.baselineY) <= Math.max(prev.fontSize, span.fontSize) * 0.42;
      const prevRight = prev.x + prev.width;
      const gap = span.x - prevRight;
      // Don't merge across wide table column gaps (> 2.1x font size)
      const reasonableGap = gap >= -span.fontSize * 0.6 && gap <= Math.max(prev.fontSize, span.fontSize) * 2.1;
      const compatibleSize =
        Math.abs(span.fontSize - prev.fontSize) <= Math.max(1.8, prev.fontSize * 0.16);

      if (sameBaseline && reasonableGap && compatibleSize) {
        const needsSpace =
          gap > Math.min(prev.fontSize, span.fontSize) * 0.18 &&
          !prev.text.endsWith(' ') &&
          !span.str.startsWith(' ');
        prev.text = `${prev.text}${needsSpace ? ' ' : ''}${span.str}`;
        const newRight = Math.max(prevRight, span.x + span.width);
        prev.x = Math.min(prev.x, span.x);
        prev.width = newRight - prev.x;
        prev.y = Math.min(prev.y, span.y);
        prev.height = Math.max(prev.height, span.height);
        prev.rect = { x: prev.x, y: prev.y, width: prev.width, height: prev.height };
        continue;
      }
    }

    lines.push({
      text: span.str,
      x: span.x,
      y: span.y,
      baselineY: span.baselineY,
      width: span.width,
      height: span.height,
      fontSize: span.fontSize,
      fontFamily: span.fontFamily,
      bold: span.bold,
      italic: span.italic,
      detectedPdfFont: span.detectedPdfFont,
      detectedFontFamily: span.detectedFontFamily,
      rect: { x: span.x, y: span.y, width: span.width, height: span.height },
    });
  }

  // Step 2: Group consecutive lines into Acrobat-style reflowable paragraphs / headings / table cells
  const blocks: TextBlock[] = [];
  const used = new Array<boolean>(lines.length).fill(false);

  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const group: ClusteredLine[] = [lines[i]];

    for (let j = i + 1; j < lines.length; j++) {
      if (used[j]) continue;
      const last = group[group.length - 1];
      const cand = lines[j];

      const dy = cand.baselineY - last.baselineY;
      // Must be strictly below and within normal paragraph leading
      if (dy <= last.fontSize * 0.55) continue;
      if (dy > last.fontSize * 1.85) continue;

      const sameFont =
        cand.fontFamily === last.fontFamily &&
        cand.bold === last.bold &&
        cand.italic === last.italic &&
        Math.abs(cand.fontSize - last.fontSize) <= Math.max(1.2, last.fontSize * 0.12);
      if (!sameFont) continue;

      // Check left-alignment or horizontal overlap (prevents joining side-by-side columns)
      const leftDiff = Math.abs(cand.x - group[0].x);
      const centerA = last.x + last.width / 2;
      const centerB = cand.x + cand.width / 2;
      const rightA = last.x + last.width;
      const rightB = cand.x + cand.width;

      const alignedLeft = leftDiff <= Math.max(14, last.fontSize * 1.2);
      const alignedCenter = Math.abs(centerA - centerB) <= 14;
      const alignedRight = Math.abs(rightA - rightB) <= 12;

      const horizOverlap =
        Math.min(last.x + last.width, cand.x + cand.width) - Math.max(last.x, cand.x);
      if (horizOverlap < -4) continue;

      // Don't merge short bullet/table labels into unrelated rows if last line is very short and doesn't look wrapped
      const looksLikeNewBullet = /^([•\-–—*]|\d+[.)])\s/.test(cand.text.trim());
      if (looksLikeNewBullet) continue;

      if (alignedLeft || alignedCenter || alignedRight) {
        used[j] = true;
        group.push(cand);
      }
    }

    // Build TextBlock from grouped lines
    const minX = Math.min(...group.map((l) => l.x));
    const minY = Math.min(...group.map((l) => l.y));
    const maxR = Math.max(...group.map((l) => l.x + l.width));
    const maxB = Math.max(...group.map((l) => l.y + l.height));

    const first = group[0];
    let avgLineHeight = 1.35;
    if (group.length > 1) {
      let totalRatio = 0;
      for (let k = 1; k < group.length; k++) {
        totalRatio += (group[k].baselineY - group[k - 1].baselineY) / first.fontSize;
      }
      avgLineHeight = Math.max(1.05, Math.min(2.2, Math.round((totalRatio / (group.length - 1)) * 100) / 100));
    }

    // Join lines cleanly (preserve natural flow for multi-line paragraphs)
    const combinedText = group
      .map((l) => l.text.trim())
      .join(' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    // Estimate alignment if multi-line
    let align: TextStyle['align'] = 'left';
    if (group.length >= 2) {
      const firstCenter = group[0].x + group[0].width / 2;
      const allCentered = group.every(
        (l) => Math.abs(l.x + l.width / 2 - firstCenter) < 6 && Math.abs(l.x - minX) > 4
      );
      if (allCentered) align = 'center';
    }

    const baseStyle: TextStyle = {
      fontFamily: first.fontFamily,
      fontSize: Math.round(first.fontSize * 10) / 10,
      bold: first.bold,
      italic: first.italic,
      underline: false,
      strikethrough: false,
      color: '#111827',
      align,
      lineHeight: avgLineHeight,
      letterSpacing: 0,
      backgroundColor: 'auto',
      sampledBackgroundColor: '#FFFFFF',
      customFontFamily: first.detectedFontFamily,
    };

    const rect: Rect = {
      x: Math.max(0, minX),
      y: Math.max(0, minY),
      width: Math.max(18, maxR - minX + 4),
      height: Math.max(first.fontSize * 1.2, maxB - minY + 2),
    };

    blocks.push({
      id: createId('tb'),
      isOriginal: true,
      isModified: false,
      detectedPdfFont: first.detectedPdfFont,
      detectedFontFamily: first.detectedFontFamily,
      originalText: combinedText,
      originalRect: { ...rect },
      originalLineRects: group.map((l) => ({
        x: Math.max(0, l.rect.x - 1.5),
        y: Math.max(0, l.rect.y - 1),
        width: l.rect.width + 3,
        height: l.rect.height + 2,
      })),
      originalStyle: { ...baseStyle },
      text: combinedText,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      style: { ...baseStyle },
    });
  }

  return blocks;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Samples the rendered PDF canvas around each extracted text block to detect
 * both the true background color (for seamless glyph masking on tinted tables/banners)
 * and the true foreground text ink color (e.g., white text on navy banner, navy headings).
 */
export function sampleBlockColorsFromCanvas(
  canvas: HTMLCanvasElement,
  blocks: TextBlock[],
  pageWidthPt: number,
  pageHeightPt: number
): Map<string, { bg: string; fg: string }> {
  const results = new Map<string, { bg: string; fg: string }>();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return results;

  const scaleX = canvas.width / pageWidthPt;
  const scaleY = canvas.height / pageHeightPt;

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return results;
  }
  const data = imageData.data;
  const cw = canvas.width;
  const ch = canvas.height;

  const getPixel = (px: number, py: number): [number, number, number] => {
    const cx = Math.max(0, Math.min(cw - 1, Math.round(px)));
    const cy = Math.max(0, Math.min(ch - 1, Math.round(py)));
    const idx = (cy * cw + cx) * 4;
    return [data[idx], data[idx + 1], data[idx + 2]];
  };

  for (const block of blocks) {
    if (!block.isOriginal) continue;

    const r = block.originalRect;
    const bx = r.x * scaleX;
    const by = r.y * scaleY;
    const bw = r.width * scaleX;
    const bh = r.height * scaleY;

    // 1. Sample perimeter pixels 2-3px outside block for background color via quantized mode
    const bgBuckets = new Map<string, { count: number; r: number; g: number; b: number }>();
    const pad = Math.max(2, Math.round(2 * scaleX));
    const sampleCount = 16;

    const addBgSample = (px: number, py: number) => {
      const [pr, pg, pb] = getPixel(px, py);
      // Quantize to nearest 8 to cluster anti-aliased tones
      const key = `${pr >> 3},${pg >> 3},${pb >> 3}`;
      const existing = bgBuckets.get(key);
      if (existing) {
        existing.count++;
        existing.r += pr;
        existing.g += pg;
        existing.b += pb;
      } else {
        bgBuckets.set(key, { count: 1, r: pr, g: pg, b: pb });
      }
    };

    for (let i = 0; i <= sampleCount; i++) {
      const t = i / sampleCount;
      addBgSample(bx + bw * t, by - pad);
      addBgSample(bx + bw * t, by + bh + pad);
    }
    for (let i = 1; i < 6; i++) {
      const t = i / 6;
      addBgSample(bx - pad, by + bh * t);
      addBgSample(bx + bw + pad, by + bh * t);
    }

    let bestBg = { count: 0, r: 255, g: 255, b: 255 };
    bgBuckets.forEach((b) => {
      if (b.count > bestBg.count) bestBg = b;
    });
    const bgR = bestBg.count > 0 ? bestBg.r / bestBg.count : 255;
    const bgG = bestBg.count > 0 ? bestBg.g / bestBg.count : 255;
    const bgB = bestBg.count > 0 ? bestBg.b / bestBg.count : 255;
    const bgHex = rgbToHex(bgR, bgG, bgB);

    // 2. Sample inside first line rect to find the strongest contrasting ink pixel
    const firstLine = block.originalLineRects[0] || block.originalRect;
    const lx0 = Math.max(0, Math.floor(firstLine.x * scaleX));
    const ly0 = Math.max(0, Math.floor(firstLine.y * scaleY));
    const lx1 = Math.min(cw - 1, Math.ceil((firstLine.x + firstLine.width) * scaleX));
    const ly1 = Math.min(ch - 1, Math.ceil((firstLine.y + firstLine.height) * scaleY));

    const stepX = Math.max(1, Math.floor((lx1 - lx0) / 80));
    const stepY = Math.max(1, Math.floor((ly1 - ly0) / 24));

    let maxDist = 0;
    let fgCandidates: Array<{ dist: number; r: number; g: number; b: number }> = [];

    for (let py = ly0; py <= ly1; py += stepY) {
      for (let px = lx0; px <= lx1; px += stepX) {
        const [pr, pg, pb] = getPixel(px, py);
        const dist = Math.hypot(pr - bgR, pg - bgG, pb - bgB);
        if (dist > 45) {
          if (dist > maxDist) maxDist = dist;
          fgCandidates.push({ dist, r: pr, g: pg, b: pb });
        }
      }
    }

    let fgHex = '#111827';
    if (fgCandidates.length > 0) {
      // Average top 20% highest-contrast stroke core pixels (avoids anti-aliased edge washout)
      const threshold = maxDist * 0.84;
      const core = fgCandidates.filter((c) => c.dist >= threshold);
      const sum = core.reduce(
        (acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b }),
        { r: 0, g: 0, b: 0 }
      );
      fgHex = rgbToHex(sum.r / core.length, sum.g / core.length, sum.b / core.length);
    } else {
      // Fallback based on background luminance
      const lum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      fgHex = lum < 128 ? '#FFFFFF' : '#111827';
    }

    results.set(block.id, { bg: bgHex, fg: fgHex });
  }

  return results;
}

/**
 * Samples a single pixel hex color from a canvas at PDF point coordinates (for Eyedropper tool).
 */
export function samplePixelColorAtPoint(
  canvas: HTMLCanvasElement,
  ptX: number,
  ptY: number,
  pageWidthPt: number,
  pageHeightPt: number
): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  const px = Math.max(0, Math.min(canvas.width - 1, Math.round((ptX / pageWidthPt) * canvas.width)));
  const py = Math.max(0, Math.min(canvas.height - 1, Math.round((ptY / pageHeightPt) * canvas.height)));
  const d = ctx.getImageData(px, py, 1, 1).data;
  return rgbToHex(d[0], d[1], d[2]);
}
