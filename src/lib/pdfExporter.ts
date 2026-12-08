import {
  PDFDocument,
  PDFFont,
  PDFPage,
  RGB,
  StandardFonts,
  TextRenderingMode,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineWidth,
  setStrokingRgbColor,
  setTextRenderingMode,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  CustomFontAsset,
  ImageOverlay,
  InkOverlay,
  MarkupOverlay,
  NoteOverlay,
  PdfFontFamily,
  ShapeOverlay,
  StudioDocument,
  TextBlock,
} from '../types/pdf';
import { findCustomFontForBlock } from './fontRegistry';

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return rgb(0.07, 0.09, 0.15);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

/**
 * Normalizes typography characters into WinAnsi-safe equivalents so pdf-lib's
 * standard vector fonts never throw encoding exceptions on curly quotes or dashes.
 */
function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n\r\t]/g, '');
}

type FontMap = Record<string, PDFFont>;

function fontKey(family: PdfFontFamily, bold: boolean, italic: boolean): string {
  return `${family}_${bold ? 'b' : 'r'}_${italic ? 'i' : 'n'}`;
}

async function embedFontSuite(pdf: PDFDocument): Promise<FontMap> {
  const entries: Array<[string, StandardFonts]> = [
    [fontKey('sans', false, false), StandardFonts.Helvetica],
    [fontKey('sans', true, false), StandardFonts.HelveticaBold],
    [fontKey('sans', false, true), StandardFonts.HelveticaOblique],
    [fontKey('sans', true, true), StandardFonts.HelveticaBoldOblique],
    [fontKey('serif', false, false), StandardFonts.TimesRoman],
    [fontKey('serif', true, false), StandardFonts.TimesRomanBold],
    [fontKey('serif', false, true), StandardFonts.TimesRomanItalic],
    [fontKey('serif', true, true), StandardFonts.TimesRomanBoldItalic],
    [fontKey('mono', false, false), StandardFonts.Courier],
    [fontKey('mono', true, false), StandardFonts.CourierBold],
    [fontKey('mono', false, true), StandardFonts.CourierOblique],
    [fontKey('mono', true, true), StandardFonts.CourierBoldOblique],
  ];

  const map: FontMap = {};
  for (const [k, std] of entries) {
    map[k] = await pdf.embedFont(std);
  }
  return map;
}

function measureTextWithTracking(
  font: PDFFont,
  text: string,
  size: number,
  letterSpacing: number
): number {
  if (!text) return 0;
  const base = font.widthOfTextAtSize(text, size);
  return base + Math.max(0, text.length - 1) * letterSpacing;
}

function wrapParagraphForPdf(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  letterSpacing: number
): string[] {
  const safe = sanitizeWinAnsi(text);
  const rawParagraphs = safe.split(/\r?\n/);
  const result: string[] = [];
  const effectiveWidth = Math.max(20, maxWidth);

  for (const para of rawParagraphs) {
    if (para.trim() === '') {
      result.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      if (!currentLine) {
        currentLine = word;
        continue;
      }
      const candidate = `${currentLine} ${word}`;
      if (measureTextWithTracking(font, candidate, fontSize, letterSpacing) <= effectiveWidth) {
        currentLine = candidate;
      } else {
        result.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) {
      result.push(currentLine);
    }
  }

  return result;
}

function drawTextWithTracking(
  page: PDFPage,
  line: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  color: RGB,
  letterSpacing: number
): void {
  if (!line) return;
  if (Math.abs(letterSpacing) < 0.05) {
    page.drawText(line, { x, y, size, font, color });
    return;
  }
  let cursor = x;
  for (const ch of line) {
    page.drawText(ch, { x: cursor, y, size, font, color });
    cursor += font.widthOfTextAtSize(ch, size) + letterSpacing;
  }
}

function drawTextBlockOnPdfPage(
  page: PDFPage,
  block: TextBlock,
  pageHeight: number,
  fonts: FontMap,
  customFont?: PDFFont
): void {
  const shouldMaskOriginal = block.isOriginal && block.isModified;
  const shouldRenderText = block.isModified || !block.isOriginal;
  if (!shouldMaskOriginal && !shouldRenderText) return;

  const style = block.style;

  // 1. Background-matched mask over original glyph line rectangles
  if (shouldMaskOriginal && style.backgroundColor !== 'transparent') {
    const maskHex =
      style.backgroundColor === 'auto'
        ? style.sampledBackgroundColor || '#FFFFFF'
        : style.backgroundColor;
    const maskColor = hexToRgb(maskHex);

    const rectsToCover =
      block.originalLineRects.length > 0 ? block.originalLineRects : [block.originalRect];

    for (const r of rectsToCover) {
      const padX = 1.5;
      const padY = 1.5;
      page.drawRectangle({
        x: Math.max(0, r.x - padX),
        y: pageHeight - (r.y + r.height + padY),
        width: r.width + padX * 2,
        height: r.height + padY * 2,
        color: maskColor,
      });
    }
  }

  // If user also gave an explicit background fill to a newly created or moved text box
  if (!block.isOriginal && style.backgroundColor !== 'transparent' && style.backgroundColor !== 'auto') {
    page.drawRectangle({
      x: block.x,
      y: pageHeight - (block.y + block.height),
      width: block.width,
      height: block.height,
      color: hexToRgb(style.backgroundColor),
    });
  }

  if (!shouldRenderText || !block.text.trim()) return;

  const font =
    customFont ||
    fonts[fontKey(style.fontFamily, style.bold, style.italic)] ||
    fonts[fontKey('sans', false, false)];
  const color = hexToRgb(style.color);
  const lines = wrapParagraphForPdf(
    block.text,
    font,
    style.fontSize,
    block.width,
    style.letterSpacing
  );

  const lineStep = style.fontSize * style.lineHeight;
  let baselineY = pageHeight - block.y - style.fontSize * 0.86;

  const strokePt = style.strokeWeight && style.strokeWeight > 0 ? style.strokeWeight : 0;
  if (strokePt > 0) {
    page.pushOperators(
      pushGraphicsState(),
      setTextRenderingMode(TextRenderingMode.FillAndOutline),
      setLineWidth(strokePt),
      setStrokingRgbColor(color.red, color.green, color.blue)
    );
  }

  lines.forEach((line, idx) => {
    const lineWidth = measureTextWithTracking(font, line, style.fontSize, style.letterSpacing);
    let lineX = block.x;

    if (style.align === 'center') {
      lineX = block.x + (block.width - lineWidth) / 2;
    } else if (style.align === 'right') {
      lineX = block.x + block.width - lineWidth;
    }

    if (style.align === 'justify' && idx < lines.length - 1 && line.includes(' ')) {
      const words = line.split(' ');
      const wordsWidth = words.reduce(
        (acc, w) => acc + measureTextWithTracking(font, w, style.fontSize, style.letterSpacing),
        0
      );
      const extraSpace = Math.max(0, block.width - wordsWidth) / Math.max(1, words.length - 1);
      let wx = block.x;
      for (const w of words) {
        drawTextWithTracking(page, w, wx, baselineY, font, style.fontSize, color, style.letterSpacing);
        wx += measureTextWithTracking(font, w, style.fontSize, style.letterSpacing) + extraSpace;
      }
    } else {
      drawTextWithTracking(
        page,
        line,
        lineX,
        baselineY,
        font,
        style.fontSize,
        color,
        style.letterSpacing
      );
    }

    if (style.underline && line.trim()) {
      const ruleW = style.align === 'justify' && idx < lines.length - 1 ? block.width : lineWidth;
      page.drawLine({
        start: { x: lineX, y: baselineY - style.fontSize * 0.14 },
        end: { x: lineX + ruleW, y: baselineY - style.fontSize * 0.14 },
        thickness: Math.max(0.6, style.fontSize * 0.065),
        color,
      });
    }

    if (style.strikethrough && line.trim()) {
      const ruleW = style.align === 'justify' && idx < lines.length - 1 ? block.width : lineWidth;
      page.drawLine({
        start: { x: lineX, y: baselineY + style.fontSize * 0.3 },
        end: { x: lineX + ruleW, y: baselineY + style.fontSize * 0.3 },
        thickness: Math.max(0.6, style.fontSize * 0.065),
        color,
      });
    }

    baselineY -= lineStep;
  });

  if (strokePt > 0) {
    page.pushOperators(popGraphicsState());
  }
}

async function normalizeImageToPngBytes(dataUrl: string): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg' }> {
  if (dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.startsWith('data:image/jpg;base64,')) {
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, kind: 'jpg' };
  }
  if (dataUrl.startsWith('data:image/png;base64,')) {
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, kind: 'png' };
  }

  // Convert WebP/SVG/other data URLs cleanly via offscreen canvas to PNG
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 400;
      canvas.height = img.naturalHeight || 200;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      const pngDataUrl = canvas.toDataURL('image/png');
      const b64 = pngDataUrl.split(',')[1];
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve({ bytes, kind: 'png' });
    };
    img.onerror = () => reject(new Error('Failed to decode overlay image'));
    img.src = dataUrl;
  });
}

function drawMarkupOverlay(page: PDFPage, item: MarkupOverlay, pageHeight: number): void {
  const color = hexToRgb(item.color);
  if (item.type === 'highlight') {
    page.drawRectangle({
      x: item.x,
      y: pageHeight - (item.y + item.height),
      width: item.width,
      height: item.height,
      color,
      opacity: item.opacity,
    });
  } else if (item.type === 'underline') {
    const lineY = pageHeight - (item.y + item.height);
    page.drawLine({
      start: { x: item.x, y: lineY },
      end: { x: item.x + item.width, y: lineY },
      thickness: Math.max(1.2, Math.min(2.4, item.height * 0.12)),
      color,
      opacity: item.opacity,
    });
  } else if (item.type === 'strikethrough') {
    const midY = pageHeight - (item.y + item.height / 2);
    page.drawLine({
      start: { x: item.x, y: midY },
      end: { x: item.x + item.width, y: midY },
      thickness: Math.max(1.2, Math.min(2.4, item.height * 0.12)),
      color,
      opacity: item.opacity,
    });
  }
}

function drawNoteOverlay(
  page: PDFPage,
  item: NoteOverlay,
  pageHeight: number,
  noteIndex: number,
  fonts: FontMap
): void {
  const color = hexToRgb(item.color);
  const cx = item.x;
  const cy = pageHeight - item.y;
  page.drawCircle({
    x: cx,
    y: cy,
    size: 9,
    color,
    borderColor: rgb(1, 1, 1),
    borderWidth: 1.2,
  });
  const label = String(noteIndex);
  const font = fonts[fontKey('sans', true, false)];
  const lw = font.widthOfTextAtSize(label, 8);
  page.drawText(label, {
    x: cx - lw / 2,
    y: cy - 3,
    size: 8,
    font,
    color: rgb(1, 1, 1),
  });
}

function drawInkOverlay(page: PDFPage, item: InkOverlay, pageHeight: number): void {
  if (item.points.length < 2) return;
  const color = hexToRgb(item.strokeColor);
  for (let i = 1; i < item.points.length; i++) {
    const a = item.points[i - 1];
    const b = item.points[i];
    page.drawLine({
      start: { x: a.x, y: pageHeight - a.y },
      end: { x: b.x, y: pageHeight - b.y },
      thickness: item.strokeWidth,
      color,
      opacity: item.opacity,
    });
  }
}

function drawShapeOverlay(page: PDFPage, item: ShapeOverlay, pageHeight: number): void {
  const strokeColor = hexToRgb(item.strokeColor);
  const hasFill = item.fillColor && item.fillColor !== 'transparent';
  const fillColor = hasFill ? hexToRgb(item.fillColor) : undefined;

  if (item.shapeKind === 'rect' || item.shapeKind === 'roundedRect') {
    page.drawRectangle({
      x: item.x,
      y: pageHeight - (item.y + item.height),
      width: item.width,
      height: item.height,
      borderColor: item.strokeWidth > 0 ? strokeColor : undefined,
      borderWidth: item.strokeWidth,
      color: fillColor,
      opacity: item.opacity,
      borderOpacity: item.opacity,
    });
  } else if (item.shapeKind === 'ellipse') {
    page.drawEllipse({
      x: item.x + item.width / 2,
      y: pageHeight - (item.y + item.height / 2),
      xScale: item.width / 2,
      yScale: item.height / 2,
      borderColor: item.strokeWidth > 0 ? strokeColor : undefined,
      borderWidth: item.strokeWidth,
      color: fillColor,
      opacity: item.opacity,
      borderOpacity: item.opacity,
    });
  } else if (item.shapeKind === 'triangle') {
    const topX = item.x + item.width / 2;
    const topY = item.y;
    const leftX = item.x;
    const rightX = item.x + item.width;
    const botY = item.y + item.height;
    const pathD = `M ${topX} ${topY} L ${rightX} ${botY} L ${leftX} ${botY} Z`;
    page.drawSvgPath(pathD, {
      x: 0,
      y: pageHeight,
      borderColor: item.strokeWidth > 0 ? strokeColor : undefined,
      borderWidth: item.strokeWidth,
      color: fillColor,
      opacity: item.opacity,
      borderOpacity: item.opacity,
    });
  } else if (item.shapeKind === 'line' || item.shapeKind === 'arrow') {
    const x1 = item.x1 ?? item.x;
    const y1 = pageHeight - (item.y1 ?? item.y);
    const x2 = item.x2 ?? item.x + item.width;
    const y2 = pageHeight - (item.y2 ?? item.y + item.height);

    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: Math.max(1, item.strokeWidth),
      color: strokeColor,
      opacity: item.opacity,
    });

    if (item.shapeKind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(8, item.strokeWidth * 4.2);
      const spread = Math.PI / 6;
      const hx1 = x2 - headLen * Math.cos(angle - spread);
      const hy1 = y2 - headLen * Math.sin(angle - spread);
      const hx2 = x2 - headLen * Math.cos(angle + spread);
      const hy2 = y2 - headLen * Math.sin(angle + spread);

      page.drawLine({
        start: { x: x2, y: y2 },
        end: { x: hx1, y: hy1 },
        thickness: Math.max(1, item.strokeWidth),
        color: strokeColor,
        opacity: item.opacity,
      });
      page.drawLine({
        start: { x: x2, y: y2 },
        end: { x: hx2, y: hy2 },
        thickness: Math.max(1, item.strokeWidth),
        color: strokeColor,
        opacity: item.opacity,
      });
    }
  }
}

async function drawImageOverlay(
  pdf: PDFDocument,
  page: PDFPage,
  item: ImageOverlay,
  pageHeight: number
): Promise<void> {
  try {
    const { bytes, kind } = await normalizeImageToPngBytes(item.dataUrl);
    const embedded = kind === 'jpg' ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
    page.drawImage(embedded, {
      x: item.x,
      y: pageHeight - (item.y + item.height),
      width: item.width,
      height: item.height,
      opacity: item.opacity,
    });
  } catch {
    // Gracefully skip malformed image without failing export
  }
}

/**
 * Compiles the full StudioDocument (or a selected subset of page IDs for page extraction)
 * into a crisp, standards-compliant vector PDF Uint8Array.
 */
export async function exportStudioDocumentToPdf(
  doc: StudioDocument,
  pageIdsFilter?: Set<string>,
  customFonts: CustomFontAsset[] = []
): Promise<Uint8Array> {
  const outputPdf = await PDFDocument.create();
  outputPdf.registerFontkit(fontkit);
  outputPdf.setTitle(doc.title);
  outputPdf.setCreator('Folio PDF Studio');
  outputPdf.setProducer('Folio PDF Studio');

  const fonts = await embedFontSuite(outputPdf);
  const embeddedCustomFonts = new Map<string, PDFFont>();
  const loadedSourcePdfs = new Map<string, PDFDocument>();

  const targetPages = pageIdsFilter
    ? doc.pages.filter((p) => pageIdsFilter.has(p.id))
    : doc.pages;

  let globalNoteCounter = 0;

  for (const pageDesc of targetPages) {
    const outPage = outputPdf.addPage([pageDesc.width, pageDesc.height]);

    // 1. Copy/embed original source page with exact rotation baked into upright coordinates
    if (pageDesc.sourceId && doc.sources[pageDesc.sourceId]) {
      let srcPdf = loadedSourcePdfs.get(pageDesc.sourceId);
      if (!srcPdf) {
        srcPdf = await PDFDocument.load(doc.sources[pageDesc.sourceId].bytes, {
          ignoreEncryption: true,
        });
        loadedSourcePdfs.set(pageDesc.sourceId, srcPdf);
      }

      const srcPageIdx = pageDesc.sourcePageNumber - 1;
      if (srcPageIdx >= 0 && srcPageIdx < srcPdf.getPageCount()) {
        const srcPage = srcPdf.getPage(srcPageIdx);
        const embedded = await outputPdf.embedPage(srcPage);
        const srcIntrinsic = ((srcPage.getRotation().angle || 0) % 360 + 360) % 360;
        const totalRot = (srcIntrinsic + pageDesc.rotation) % 360;

        if (totalRot === 0) {
          outPage.drawPage(embedded, { x: 0, y: 0 });
        } else if (totalRot === 90) {
          outPage.drawPage(embedded, {
            x: 0,
            y: pageDesc.height,
            rotate: degrees(-90),
          });
        } else if (totalRot === 180) {
          outPage.drawPage(embedded, {
            x: pageDesc.width,
            y: pageDesc.height,
            rotate: degrees(180),
          });
        } else if (totalRot === 270) {
          outPage.drawPage(embedded, {
            x: pageDesc.width,
            y: 0,
            rotate: degrees(90),
          });
        }
      }
    }

    // 2. Render background-matched text replacements and new text boxes as selectable vector text
    for (const block of pageDesc.textBlocks) {
      let customPdfFont: PDFFont | undefined;
      if (block.isModified || !block.isOriginal) {
        const matchedAsset = findCustomFontForBlock(block, customFonts);
        if (matchedAsset) {
          customPdfFont = embeddedCustomFonts.get(matchedAsset.id);
          if (!customPdfFont) {
            try {
              customPdfFont = await outputPdf.embedFont(matchedAsset.bytes, { subset: true });
              embeddedCustomFonts.set(matchedAsset.id, customPdfFont);
            } catch {
              customPdfFont = undefined;
            }
          }
        }
      }
      drawTextBlockOnPdfPage(outPage, block, pageDesc.height, fonts, customPdfFont);
    }

    // 3. Render overlays (highlights, shapes, ink, images, signatures, notes)
    for (const overlay of pageDesc.overlays) {
      if (
        overlay.type === 'highlight' ||
        overlay.type === 'underline' ||
        overlay.type === 'strikethrough'
      ) {
        drawMarkupOverlay(outPage, overlay, pageDesc.height);
      } else if (overlay.type === 'shape') {
        drawShapeOverlay(outPage, overlay, pageDesc.height);
      } else if (overlay.type === 'ink') {
        drawInkOverlay(outPage, overlay, pageDesc.height);
      } else if (overlay.type === 'image' || overlay.type === 'signature') {
        await drawImageOverlay(outputPdf, outPage, overlay, pageDesc.height);
      } else if (overlay.type === 'note') {
        globalNoteCounter += 1;
        drawNoteOverlay(outPage, overlay, pageDesc.height, globalNoteCounter, fonts);
      }
    }
  }

  return outputPdf.save();
}

export function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
