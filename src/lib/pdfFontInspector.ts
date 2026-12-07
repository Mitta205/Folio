import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { PdfFontDescriptorInfo } from '../types/pdf';

export interface RawPdfFontRecord {
  /** Resource key inside page /Resources/Font (e.g. 'F1', 'TT0', 'C2_0') */
  resourceKey: string;
  /** Raw /BaseFont string from the PDF dictionary (e.g. 'BCDFEE+Calibri-Bold') */
  baseFont: string;
  /** Subset-stripped PostScript name (e.g. 'Calibri-Bold') */
  strippedBaseFont: string;
  /** Best human family name discovered from OpenType name table or /FontDescriptor /FontFamily */
  trueFamilyName?: string;
  /** Full font name discovered from OpenType name table (Name ID 4) */
  trueFullName?: string;
  /** PostScript name discovered from OpenType name table (Name ID 6) or /FontDescriptor /FontName */
  truePostScriptName?: string;
  /** Subtype (Type0, TrueType, Type1, Type3, etc.) */
  subtype?: string;
  /** Parsed /FontDescriptor flags and weight metrics */
  descriptor: PdfFontDescriptorInfo;
}

const sourceFontTableCache = new Map<string, Promise<Map<number, RawPdfFontRecord[]>>>();

export function clearPdfFontInspectorCache(sourceId?: string): void {
  if (sourceId) {
    sourceFontTableCache.delete(sourceId);
  } else {
    sourceFontTableCache.clear();
  }
}

function readPdfStringLike(obj: unknown): string | undefined {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    try {
      return obj.decodeText().trim() || undefined;
    } catch {
      return undefined;
    }
  }
  if (obj instanceof PDFName) {
    try {
      return obj.decodeText().replace(/^\//, '').trim() || undefined;
    } catch {
      return obj.asString().replace(/^\//, '').trim() || undefined;
    }
  }
  return undefined;
}

function readPdfNumber(obj: unknown): number | undefined {
  if (obj instanceof PDFNumber) {
    const v = obj.asNumber();
    return Number.isFinite(v) ? v : undefined;
  }
  return undefined;
}

function decodeUtf16Be(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i + 1 < end; i += 2) {
    const code = (bytes[i] << 8) | bytes[i + 1];
    if (code === 0) continue;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function decodeAsciiOrLatin(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      out += String.fromCharCode(b);
    } else if (b >= 160) {
      out += String.fromCharCode(b);
    }
  }
  return out.trim();
}

interface ParsedOpenTypeNames {
  typographicFamily?: string; // Name ID 16
  family?: string; // Name ID 1
  subfamily?: string; // Name ID 2
  fullName?: string; // Name ID 4
  postScriptName?: string; // Name ID 6
}

/**
 * Reads the binary SFNT (TrueType / OpenType) 'name' table embedded inside a PDF's
 * /FontFile2 or /FontFile3 stream to recover the true font name even when the PDF
 * writer obfuscated /BaseFont to 'CIDFont+F1' or 'TT0'.
 */
function parseOpenTypeNameTable(bytes: Uint8Array): ParsedOpenTypeNames | null {
  if (bytes.byteLength < 16) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Check SFNT signature: 0x00010000 (TrueType), 'OTTO' (CFF OpenType), 'true', 'typ1'
  const sfntVersion = view.getUint32(0, false);
  const isValidSfnt =
    sfntVersion === 0x00010000 ||
    sfntVersion === 0x4f54544f || // OTTO
    sfntVersion === 0x74727565 || // true
    sfntVersion === 0x74797031; // typ1
  if (!isValidSfnt) return null;

  const numTables = view.getUint16(4, false);
  if (numTables === 0 || numTables > 128) return null;

  let nameTableOffset = 0;
  let nameTableLength = 0;

  for (let i = 0; i < numTables; i++) {
    const entryOffset = 12 + i * 16;
    if (entryOffset + 16 > bytes.byteLength) break;
    const tag = String.fromCharCode(
      bytes[entryOffset],
      bytes[entryOffset + 1],
      bytes[entryOffset + 2],
      bytes[entryOffset + 3]
    );
    if (tag === 'name') {
      nameTableOffset = view.getUint32(entryOffset + 8, false);
      nameTableLength = view.getUint32(entryOffset + 12, false);
      break;
    }
  }

  if (!nameTableOffset || nameTableOffset + 6 > bytes.byteLength) return null;

  const count = view.getUint16(nameTableOffset + 2, false);
  const stringOffset = view.getUint16(nameTableOffset + 4, false);
  const storageBase = nameTableOffset + stringOffset;
  const maxEnd = Math.min(bytes.byteLength, nameTableOffset + Math.max(nameTableLength, 6));

  const bestById = new Map<number, { priority: number; value: string }>();

  for (let i = 0; i < count; i++) {
    const recOff = nameTableOffset + 6 + i * 12;
    if (recOff + 12 > maxEnd) break;

    const platformId = view.getUint16(recOff, false);
    const encodingId = view.getUint16(recOff + 2, false);
    const languageId = view.getUint16(recOff + 4, false);
    const nameId = view.getUint16(recOff + 6, false);
    const length = view.getUint16(recOff + 8, false);
    const offset = view.getUint16(recOff + 10, false);

    if (![1, 2, 4, 6, 16].includes(nameId) || length === 0) continue;
    const strStart = storageBase + offset;
    if (strStart < nameTableOffset || strStart + length > bytes.byteLength) continue;

    let decoded = '';
    let priority = 1;

    if (platformId === 3 && (encodingId === 1 || encodingId === 10 || encodingId === 0)) {
      decoded = decodeUtf16Be(bytes, strStart, length);
      priority = languageId === 0x0409 ? 10 : 7; // Prefer English US
    } else if (platformId === 0) {
      decoded = decodeUtf16Be(bytes, strStart, length);
      priority = 8;
    } else if (platformId === 1 && encodingId === 0) {
      decoded = decodeAsciiOrLatin(bytes, strStart, length);
      priority = languageId === 0 ? 6 : 4;
    } else {
      continue;
    }

    // Reject garbage / non-printable strings
    if (!decoded || decoded.length < 2 || decoded.length > 100) continue;
    if (/[\u0000-\u001f]/.test(decoded)) continue;

    const prev = bestById.get(nameId);
    if (!prev || priority > prev.priority) {
      bestById.set(nameId, { priority, value: decoded });
    }
  }

  if (bestById.size === 0) return null;

  return {
    typographicFamily: bestById.get(16)?.value,
    family: bestById.get(1)?.value,
    subfamily: bestById.get(2)?.value,
    fullName: bestById.get(4)?.value,
    postScriptName: bestById.get(6)?.value,
  };
}

function isObfuscatedName(name: string): boolean {
  const clean = name.replace(/^[A-Z]{6}\+/, '').trim();
  return (
    !clean ||
    /^cidfont[+-]?f?\d*$/i.test(clean) ||
    /^g_d\d+_f\d+$/i.test(clean) ||
    /^(f|t|tt|c|r|font)\d+(_\d+)?$/i.test(clean) ||
    /^unnamed/i.test(clean)
  );
}

function extractSingleFontRecord(
  pdfDoc: PDFDocument,
  resourceKey: string,
  fontDict: PDFDict
): RawPdfFontRecord | null {
  const ctx = pdfDoc.context;
  const subtype = readPdfStringLike(ctx.lookup(fontDict.get(PDFName.of('Subtype'))));
  let baseFont = readPdfStringLike(ctx.lookup(fontDict.get(PDFName.of('BaseFont')))) || '';

  // For Type0 composite fonts, inspect the DescendantFonts CIDFont dict
  let descriptorDict: PDFDict | undefined;
  const directDesc = ctx.lookup(fontDict.get(PDFName.of('FontDescriptor')));
  if (directDesc instanceof PDFDict) {
    descriptorDict = directDesc;
  }

  const descendants = ctx.lookup(fontDict.get(PDFName.of('DescendantFonts')));
  if (descendants instanceof PDFArray && descendants.size() > 0) {
    const cidFont = ctx.lookup(descendants.get(0));
    if (cidFont instanceof PDFDict) {
      const cidBaseFont = readPdfStringLike(ctx.lookup(cidFont.get(PDFName.of('BaseFont'))));
      if (cidBaseFont && (!baseFont || isObfuscatedName(baseFont))) {
        baseFont = cidBaseFont;
      }
      if (!descriptorDict) {
        const cidDesc = ctx.lookup(cidFont.get(PDFName.of('FontDescriptor')));
        if (cidDesc instanceof PDFDict) {
          descriptorDict = cidDesc;
        }
      }
    }
  }

  const descriptor: PdfFontDescriptorInfo = {};
  let trueFamilyName: string | undefined;
  let trueFullName: string | undefined;
  let truePostScriptName: string | undefined;

  if (descriptorDict) {
    const descFontName = readPdfStringLike(ctx.lookup(descriptorDict.get(PDFName.of('FontName'))));
    const descFontFamily = readPdfStringLike(
      ctx.lookup(descriptorDict.get(PDFName.of('FontFamily')))
    );
    const flags = readPdfNumber(ctx.lookup(descriptorDict.get(PDFName.of('Flags')))) ?? 0;
    const fontWeight = readPdfNumber(ctx.lookup(descriptorDict.get(PDFName.of('FontWeight'))));
    const italicAngle = readPdfNumber(ctx.lookup(descriptorDict.get(PDFName.of('ItalicAngle'))));
    const stemV = readPdfNumber(ctx.lookup(descriptorDict.get(PDFName.of('StemV'))));

    if (descFontName) {
      truePostScriptName = descFontName;
      if (!baseFont || isObfuscatedName(baseFont)) {
        baseFont = descFontName;
      }
    }
    if (descFontFamily && !isObfuscatedName(descFontFamily)) {
      descriptor.descriptorFamily = descFontFamily;
      trueFamilyName = descFontFamily;
    }

    // PDF Spec Table 123 Font Descriptor Flags
    descriptor.isMonospace = Boolean(flags & 1);
    descriptor.isSerif = Boolean(flags & 2);
    descriptor.isSymbolic = Boolean(flags & 4);
    descriptor.isScript = Boolean(flags & 8);
    descriptor.isItalic = Boolean(flags & 64) || (italicAngle !== undefined && italicAngle < -2);
    descriptor.fontWeight = fontWeight;
    descriptor.stemV = stemV;

    // Inspect embedded font program streams (/FontFile, /FontFile2, /FontFile3)
    const ff1 = ctx.lookup(descriptorDict.get(PDFName.of('FontFile')));
    const ff2 = ctx.lookup(descriptorDict.get(PDFName.of('FontFile2')));
    const ff3 = ctx.lookup(descriptorDict.get(PDFName.of('FontFile3')));
    descriptor.isEmbedded = Boolean(ff1 || ff2 || ff3);

    // Parse embedded OpenType/TrueType 'name' table for the 100% authentic font name
    const sfntStream =
      ff2 instanceof PDFRawStream ? ff2 : ff3 instanceof PDFRawStream ? ff3 : null;
    if (sfntStream) {
      try {
        const decodedBytes = decodePDFRawStream(sfntStream).decode();
        const otNames = parseOpenTypeNameTable(decodedBytes);
        if (otNames) {
          const otFamily = otNames.typographicFamily || otNames.family;
          if (otFamily && !isObfuscatedName(otFamily)) {
            trueFamilyName = otFamily;
          }
          if (otNames.fullName && !isObfuscatedName(otNames.fullName)) {
            trueFullName = otNames.fullName;
          }
          if (otNames.postScriptName && !isObfuscatedName(otNames.postScriptName)) {
            truePostScriptName = otNames.postScriptName;
          }
        }
      } catch {
        // Some PDF streams use unsupported filters; fall back cleanly to /BaseFont
      }
    }
  }

  if (!baseFont && !trueFamilyName && !truePostScriptName) {
    return null;
  }

  const finalBaseFont = baseFont || truePostScriptName || trueFamilyName || resourceKey;
  const strippedBaseFont = finalBaseFont.replace(/^[A-Z]{6}\+/, '');

  return {
    resourceKey,
    baseFont: finalBaseFont,
    strippedBaseFont,
    trueFamilyName,
    trueFullName,
    truePostScriptName,
    subtype,
    descriptor,
  };
}

function collectFontsFromResources(
  pdfDoc: PDFDocument,
  resources: PDFDict,
  out: RawPdfFontRecord[],
  visitedDicts: Set<PDFDict>
): void {
  if (visitedDicts.has(resources)) return;
  visitedDicts.add(resources);

  const ctx = pdfDoc.context;
  const fontTable = ctx.lookup(resources.get(PDFName.of('Font')));
  if (fontTable instanceof PDFDict) {
    for (const [keyName, value] of fontTable.entries()) {
      const resourceKey = keyName.decodeText().replace(/^\//, '');
      const fontObj = ctx.lookup(value);
      if (fontObj instanceof PDFDict) {
        const rec = extractSingleFontRecord(pdfDoc, resourceKey, fontObj);
        if (rec) out.push(rec);
      }
    }
  }

  // Also walk nested Form XObjects (very common in InDesign, Figma, Canva, Illustrator PDFs)
  const xObjects = ctx.lookup(resources.get(PDFName.of('XObject')));
  if (xObjects instanceof PDFDict) {
    for (const [, value] of xObjects.entries()) {
      const xObj = ctx.lookup(value);
      if (xObj instanceof PDFRawStream) {
        const xDict = xObj.dict;
        const subtype = readPdfStringLike(ctx.lookup(xDict.get(PDFName.of('Subtype'))));
        if (subtype === 'Form') {
          const formRes = ctx.lookup(xDict.get(PDFName.of('Resources')));
          if (formRes instanceof PDFDict) {
            collectFontsFromResources(pdfDoc, formRes, out, visitedDicts);
          }
        }
      }
    }
  }
}

function collectPageResourcesWithInheritance(
  pdfDoc: PDFDocument,
  pageNode: PDFDict,
  out: RawPdfFontRecord[]
): void {
  const ctx = pdfDoc.context;
  const visitedDicts = new Set<PDFDict>();
  let current: PDFDict | undefined = pageNode;
  const visitedNodes = new Set<PDFDict>();

  while (current && !visitedNodes.has(current)) {
    visitedNodes.add(current);
    const res = ctx.lookup(current.get(PDFName.of('Resources')));
    if (res instanceof PDFDict) {
      collectFontsFromResources(pdfDoc, res, out, visitedDicts);
    }
    const parent: unknown = ctx.lookup(current.get(PDFName.of('Parent')));
    current = parent instanceof PDFDict ? parent : undefined;
  }
}

async function parseAllPageFontsForSource(
  bytes: Uint8Array
): Promise<Map<number, RawPdfFontRecord[]>> {
  const result = new Map<number, RawPdfFontRecord[]>();
  try {
    const pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
      updateMetadata: false,
    });
    const pages = pdfDoc.getPages();
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const pageRecords: RawPdfFontRecord[] = [];
      collectPageResourcesWithInheritance(pdfDoc, page.node, pageRecords);
      result.set(i + 1, pageRecords);
    }
  } catch {
    // Gracefully return empty map if PDF structure is encrypted/malformed
  }
  return result;
}

/**
 * Returns every raw PDF font dictionary + embedded TrueType name-table record
 * declared inside the PDF file for a given 1-based page number.
 */
export async function getPageRawPdfFonts(
  sourceId: string,
  bytes: Uint8Array,
  pageNumber: number
): Promise<RawPdfFontRecord[]> {
  let promise = sourceFontTableCache.get(sourceId);
  if (!promise) {
    promise = parseAllPageFontsForSource(bytes);
    sourceFontTableCache.set(sourceId, promise);
  }
  const map = await promise;
  return map.get(pageNumber) || [];
}

/**
 * Matches a PDF.js font object's name (e.g. 'BCDFEE+Calibri-Bold' or 'g_d0_f1')
 * against the authoritative raw PDF font records extracted from the file bytes.
 */
export function matchRawPdfFontRecord(
  pdfJsName: string,
  resourceName: string,
  pageFonts: RawPdfFontRecord[],
  fallbackHint?: { isSerif?: boolean; isMonospace?: boolean }
): RawPdfFontRecord | null {
  if (pageFonts.length === 0) return null;

  const cleanJs = (pdfJsName || '').trim();
  const strippedJs = cleanJs.replace(/^[A-Z]{6}\+/, '').replace(/-\d{4,6}$/, '');
  const lowerJs = cleanJs.toLowerCase();
  const lowerStripped = strippedJs.toLowerCase();

  // 1. Exact /BaseFont or /FontName match
  if (cleanJs && !isObfuscatedName(cleanJs)) {
    const exact = pageFonts.find((f) => {
      const fBase = f.baseFont.toLowerCase();
      const fStripped = f.strippedBaseFont.replace(/-\d{4,6}$/, '').toLowerCase();
      const fPs = f.truePostScriptName
        ? f.truePostScriptName.replace(/^[A-Z]{6}\+/, '').replace(/-\d{4,6}$/, '').toLowerCase()
        : '';
      return (
        fBase === lowerJs ||
        fStripped === lowerStripped ||
        (fPs.length > 0 && fPs === lowerStripped)
      );
    });
    if (exact) return exact;

    // 2. Partial normalized match (handles differences in subset prefix, numeric ID, or hyphen/comma)
    const compactJs = lowerStripped.replace(/[^a-z0-9]/g, '');
    if (compactJs.length >= 3) {
      const fuzzy = pageFonts.find((f) => {
        const c1 = f.strippedBaseFont
          .replace(/-\d{4,6}$/, '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        const c2 = (f.trueFamilyName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const c3 = (f.truePostScriptName || '')
          .replace(/^[A-Z]{6}\+/, '')
          .replace(/-\d{4,6}$/, '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        return (
          c1 === compactJs ||
          (c3.length >= 3 && c3 === compactJs) ||
          (c1.length >= 4 && (compactJs.startsWith(c1) || c1.startsWith(compactJs))) ||
          (c2.length >= 3 && (compactJs.startsWith(c2) || c2.startsWith(compactJs)))
        );
      });
      if (fuzzy) return fuzzy;
    }
  }

  // 3. Direct resource key match (e.g. 'F1' or 'g_d0_f1' -> index 1)
  const cleanRes = (resourceName || '').replace(/^\//, '');
  const byKey = pageFonts.find((f) => f.resourceKey.toLowerCase() === cleanRes.toLowerCase());
  if (byKey) return byKey;

  // 4. If PDF.js only gave an internal ID like 'g_d0_f2' or 'CIDFont+F1', map by font index
  const idxMatch =
    cleanJs.match(/f(\d+)$/i) || cleanRes.match(/_f(\d+)$/i) || cleanRes.match(/^f(\d+)$/i);
  if (idxMatch) {
    const oneBased = parseInt(idxMatch[1], 10);
    if (oneBased >= 1 && oneBased <= pageFonts.length) {
      return pageFonts[oneBased - 1];
    }
  }

  // 5. If page has only 1 font or a unique serif/mono match, use it
  if (pageFonts.length === 1) return pageFonts[0];
  if (fallbackHint?.isMonospace) {
    const mono = pageFonts.find((f) => f.descriptor.isMonospace);
    if (mono) return mono;
  }
  if (fallbackHint?.isSerif) {
    const serif = pageFonts.find((f) => f.descriptor.isSerif);
    if (serif) return serif;
  }

  return null;
}
