import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import opentype from 'opentype.js';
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
  rgb,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { CustomFontAsset, PdfFontDescriptorInfo, StudioDocument } from '../types/pdf';
import { parsePdfFontName } from './fontRegistry';
import { getPageRawPdfFonts, matchRawPdfFontRecord } from './pdfFontInspector';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export type GlyphOrigin = 'pdf' | 'ai' | 'missing';

export type FontStyleVariant = 'regular' | 'bold' | 'italic' | 'boldItalic';

export const FONT_STYLE_LABELS: Record<FontStyleVariant, string> = {
  regular: 'Standard Regular',
  bold: 'Bold',
  italic: 'Italic',
  boldItalic: 'Bold Italic',
};

export interface DetectedFontStyleInfo {
  variant: FontStyleVariant;
  label: string;
  glyphCount: number;
  fontNames: string[];
  stemWidth?: number;
}

export interface GlyphCommand {
  type: 'M' | 'L' | 'Q' | 'C' | 'Z';
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

export interface RetrievedGlyph {
  char: string;
  unicode: number;
  origin: GlyphOrigin;
  /** Formatting style this glyph belongs to */
  styleVariant?: FontStyleVariant;
  /** Advance width normalized to 1000 unitsPerEm */
  advanceWidth: number;
  /** Normalized font-space commands (Y-up, baseline = 0, 1000 UPM) */
  commands: GlyphCommand[];
  /** Compact SVG-style path string in Y-up 1000-UPM font coordinates */
  pathString: string;
  /** True if this character appears in the document's extracted text */
  presentInDocumentText: boolean;
}

export interface FontMetricsNormalized {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  capHeight: number;
  xHeight: number;
  avgAdvanceWidth: number;
}

export interface HybridRetrievalResult {
  canonicalFamily: string;
  rawPdfFonts: string[];
  hasEmbeddedVectorFont: boolean;
  embeddedSourceNote: string;
  metrics: FontMetricsNormalized;
  descriptor?: PdfFontDescriptorInfo;
  /** Active default formatting style (always 'regular' so standard unformatted font is built) */
  activeStyle: FontStyleVariant;
  /** All formatting styles detected inside the PDF for this font family */
  detectedStyles: DetectedFontStyleInfo[];
  /** Strictly separated glyph maps per formatting style (no bold/italic bleed into regular) */
  glyphsByStyle: Record<FontStyleVariant, Record<string, RetrievedGlyph>>;
  /** Estimated uniform stroke stem width (1000-UPM units) for Standard Regular synthesis */
  estimatedRegularStemWidth: number;
  /** Measured median stem width per detected style variant */
  styleStemWidths: Partial<Record<FontStyleVariant, number>>;
  /** Standard Regular glyphs across the target charset (A-Z, a-z, 0-9, signs) */
  glyphs: Record<string, RetrievedGlyph>;
  extractedChars: string[];
  missingChars: string[];
  documentTextChars: string[];
}

export const UPPERCASE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const LOWERCASE_CHARS = 'abcdefghijklmnopqrstuvwxyz'.split('');
export const DIGIT_CHARS = '0123456789'.split('');
export const SIGN_CHARS = '.,!?;:\'"-()[]{}@#$%&*+=/\\_<>'.split('');

export const TARGET_CHARSET: string[] = [
  ...UPPERCASE_CHARS,
  ...LOWERCASE_CHARS,
  ...DIGIT_CHARS,
  ...SIGN_CHARS,
];

const TARGET_CHAR_SET = new Set<string>(TARGET_CHARSET);

const EXTRA_TYPOGRAPHIC_CODES = new Set<number>([
  0x20ac, // €
  0x2013, // –
  0x2014, // —
  0x2018, // ‘
  0x2019, // ’
  0x201c, // “
  0x201d, // ”
  0x2022, // •
  0x2026, // …
]);

/**
 * Returns true if a single character is either in TARGET_CHARSET (core ASCII)
 * or is a printable Latin-1 / Latin Extended-A / European currency or typographic glyph
 * (e.g., é, è, à, ç, ü, ñ, ß, €) so accented characters in PDFs never fall back to a wrong font.
 */
export function isSupportedExtractableChar(ch: string): boolean {
  if (!ch || ch.length !== 1) return false;
  if (TARGET_CHAR_SET.has(ch)) return true;
  const code = ch.charCodeAt(0);
  if (code >= 0x00a1 && code <= 0x017f && code !== 0x00ad) return true;
  return EXTRA_TYPOGRAPHIC_CODES.has(code);
}

const ADOBE_GLYPH_NAME_TO_CHAR: Record<string, string> = {
  space: ' ',
  exclam: '!',
  quotedbl: '"',
  numbersign: '#',
  dollar: '$',
  percent: '%',
  ampersand: '&',
  quotesingle: "'",
  quoteright: "'",
  parenleft: '(',
  parenright: ')',
  asterisk: '*',
  plus: '+',
  comma: ',',
  hyphen: '-',
  minus: '-',
  period: '.',
  slash: '/',
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  colon: ':',
  semicolon: ';',
  less: '<',
  equal: '=',
  greater: '>',
  question: '?',
  at: '@',
  bracketleft: '[',
  backslash: '\\',
  bracketright: ']',
  underscore: '_',
  braceleft: '{',
  bar: '|',
  braceright: '}',
  // European Latin-1 & currency glyph names
  Euro: '€',
  sterling: '£',
  yen: '¥',
  degree: '°',
  section: '§',
  copyright: '©',
  registered: '®',
  endash: '–',
  emdash: '—',
  bullet: '•',
  ellipsis: '…',
  Agrave: 'À',
  Aacute: 'Á',
  Acircumflex: 'Â',
  Atilde: 'Ã',
  Adieresis: 'Ä',
  Aring: 'Å',
  AE: 'Æ',
  Ccedilla: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecircumflex: 'Ê',
  Edieresis: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icircumflex: 'Î',
  Idieresis: 'Ï',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocircumflex: 'Ô',
  Otilde: 'Õ',
  Odieresis: 'Ö',
  Oslash: 'Ø',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucircumflex: 'Û',
  Udieresis: 'Ü',
  Yacute: 'Ý',
  germandbls: 'ß',
  agrave: 'à',
  aacute: 'á',
  acircumflex: 'â',
  atilde: 'ã',
  adieresis: 'ä',
  aring: 'å',
  ae: 'æ',
  ccedilla: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecircumflex: 'ê',
  edieresis: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icircumflex: 'î',
  idieresis: 'ï',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocircumflex: 'ô',
  otilde: 'õ',
  odieresis: 'ö',
  oslash: 'ø',
  ugrave: 'ù',
  uacute: 'ú',
  ucircumflex: 'û',
  udieresis: 'ü',
  yacute: 'ý',
  ydieresis: 'ÿ',
  OE: 'Œ',
  oe: 'œ',
};

function glyphNameToChar(name: string | null | undefined): string | null {
  if (!name) return null;
  if (name.length === 1 && isSupportedExtractableChar(name)) {
    return name;
  }
  if (ADOBE_GLYPH_NAME_TO_CHAR[name]) {
    return ADOBE_GLYPH_NAME_TO_CHAR[name];
  }
  const uniMatch = name.match(/^uni([0-9A-Fa-f]{4})$/);
  if (uniMatch) {
    const ch = String.fromCharCode(parseInt(uniMatch[1], 16));
    if (isSupportedExtractableChar(ch)) return ch;
  }
  return null;
}

function readPdfStr(obj: unknown): string | undefined {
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

/**
 * Parses a PDF /ToUnicode CMap stream into a code/GID -> Unicode character lookup map.
 */
function parseToUnicodeCMap(cmapText: string): Map<number, string> {
  const map = new Map<number, string>();

  const decodeHexToString = (hex: string): string => {
    const clean = hex.replace(/\s+/g, '');
    if (clean.length === 2) {
      return String.fromCharCode(parseInt(clean, 16));
    }
    let out = '';
    for (let i = 0; i + 3 < clean.length; i += 4) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    return out;
  };

  const bfcharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfcharRegex.exec(cmapText)) !== null) {
    const body = m[1];
    const pairRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p: RegExpExecArray | null;
    while ((p = pairRegex.exec(body)) !== null) {
      const code = parseInt(p[1], 16);
      const str = decodeHexToString(p[2]);
      if (str.length === 1) {
        map.set(code, str);
      }
    }
  }

  const bfrangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrangeRegex.exec(cmapText)) !== null) {
    const body = m[1];
    const rangeRegex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]+)\])/g;
    let r: RegExpExecArray | null;
    while ((r = rangeRegex.exec(body)) !== null) {
      const startCode = parseInt(r[1], 16);
      const endCode = parseInt(r[2], 16);
      if (endCode - startCode > 512) continue;

      if (r[3]) {
        let targetCp = parseInt(r[3], 16);
        for (let c = startCode; c <= endCode; c++) {
          map.set(c, String.fromCharCode(targetCp));
          targetCp += 1;
        }
      } else if (r[4]) {
        const hexItems = r[4].match(/<([0-9A-Fa-f]+)>/g) || [];
        for (let i = 0; i < hexItems.length && startCode + i <= endCode; i++) {
          const hex = hexItems[i].slice(1, -1);
          const str = decodeHexToString(hex);
          if (str.length === 1) {
            map.set(startCode + i, str);
          }
        }
      }
    }
  }

  return map;
}

export function commandsToPathString(commands: GlyphCommand[]): string {
  const r = (n: number | undefined) => Math.round(n ?? 0);
  const parts: string[] = [];
  for (const cmd of commands) {
    if (cmd.type === 'M') parts.push(`M${r(cmd.x)} ${r(cmd.y)}`);
    else if (cmd.type === 'L') parts.push(`L${r(cmd.x)} ${r(cmd.y)}`);
    else if (cmd.type === 'Q') parts.push(`Q${r(cmd.x1)} ${r(cmd.y1)} ${r(cmd.x)} ${r(cmd.y)}`);
    else if (cmd.type === 'C')
      parts.push(`C${r(cmd.x1)} ${r(cmd.y1)} ${r(cmd.x2)} ${r(cmd.y2)} ${r(cmd.x)} ${r(cmd.y)}`);
    else if (cmd.type === 'Z') parts.push('Z');
  }
  return parts.join(' ');
}

/**
 * Parses a Y-up 1000-UPM SVG-style path string (`M`, `L`, `Q`, `C`, `Z` — uppercase or lowercase)
 * into clean, validated GlyphCommand objects clamped safely for opentype.js compilation.
 */
export function parseFontPathString(pathStr: string): GlyphCommand[] {
  const commands: GlyphCommand[] = [];
  if (!pathStr || typeof pathStr !== 'string') return commands;

  const tokens = pathStr.match(/[MLQCZmlqcz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  if (!tokens || tokens.length === 0) return commands;

  const clamp = (v: number) => Math.max(-500, Math.min(1800, Math.round(v)));
  let idx = 0;
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let activeCmd = '';

  const readNum = (): number | null => {
    if (idx >= tokens.length) return null;
    const val = Number(tokens[idx]);
    if (!Number.isFinite(val)) return null;
    idx++;
    return val;
  };

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (/^[MLQCZmlqcz]$/.test(tok)) {
      activeCmd = tok;
      idx++;
      if (activeCmd === 'Z' || activeCmd === 'z') {
        commands.push({ type: 'Z' });
        curX = startX;
        curY = startY;
      }
      continue;
    }

    if (!activeCmd) {
      idx++;
      continue;
    }

    const rel = activeCmd === activeCmd.toLowerCase();
    const upper = activeCmd.toUpperCase();

    if (upper === 'M') {
      const nx = readNum();
      const ny = readNum();
      if (nx === null || ny === null) break;
      const x = clamp(rel ? curX + nx : nx);
      const y = clamp(rel ? curY + ny : ny);
      commands.push({ type: 'M', x, y });
      curX = x;
      curY = y;
      startX = x;
      startY = y;
      activeCmd = rel ? 'l' : 'L';
    } else if (upper === 'L') {
      const nx = readNum();
      const ny = readNum();
      if (nx === null || ny === null) break;
      const x = clamp(rel ? curX + nx : nx);
      const y = clamp(rel ? curY + ny : ny);
      commands.push({ type: 'L', x, y });
      curX = x;
      curY = y;
    } else if (upper === 'Q') {
      const x1n = readNum();
      const y1n = readNum();
      const xn = readNum();
      const yn = readNum();
      if (x1n === null || y1n === null || xn === null || yn === null) break;
      const x1 = clamp(rel ? curX + x1n : x1n);
      const y1 = clamp(rel ? curY + y1n : y1n);
      const x = clamp(rel ? curX + xn : xn);
      const y = clamp(rel ? curY + yn : yn);
      commands.push({ type: 'Q', x1, y1, x, y });
      curX = x;
      curY = y;
    } else if (upper === 'C') {
      const x1n = readNum();
      const y1n = readNum();
      const x2n = readNum();
      const y2n = readNum();
      const xn = readNum();
      const yn = readNum();
      if (
        x1n === null ||
        y1n === null ||
        x2n === null ||
        y2n === null ||
        xn === null ||
        yn === null
      ) {
        break;
      }
      const x1 = clamp(rel ? curX + x1n : x1n);
      const y1 = clamp(rel ? curY + y1n : y1n);
      const x2 = clamp(rel ? curX + x2n : x2n);
      const y2 = clamp(rel ? curY + y2n : y2n);
      const x = clamp(rel ? curX + xn : xn);
      const y = clamp(rel ? curY + yn : yn);
      commands.push({ type: 'C', x1, y1, x2, y2, x, y });
      curX = x;
      curY = y;
    } else {
      idx++;
    }
  }

  return commands;
}

/**
 * Converts Y-up 1000-UPM font commands into an SVG `d` attribute string in standard Y-down
 * SVG coordinates (where baseline sits at `y = 820` inside a `0 0 1000 1050` viewBox).
 */
export function glyphCommandsToSvgD(commands: GlyphCommand[], baselineY = 820): string {
  const parts: string[] = [];
  const fy = (y: number | undefined) => Math.round(baselineY - (y ?? 0));
  const fx = (x: number | undefined) => Math.round(x ?? 0);
  for (const cmd of commands) {
    if (cmd.type === 'M') parts.push(`M ${fx(cmd.x)} ${fy(cmd.y)}`);
    else if (cmd.type === 'L') parts.push(`L ${fx(cmd.x)} ${fy(cmd.y)}`);
    else if (cmd.type === 'Q')
      parts.push(`Q ${fx(cmd.x1)} ${fy(cmd.y1)} ${fx(cmd.x)} ${fy(cmd.y)}`);
    else if (cmd.type === 'C')
      parts.push(
        `C ${fx(cmd.x1)} ${fy(cmd.y1)} ${fx(cmd.x2)} ${fy(cmd.y2)} ${fx(cmd.x)} ${fy(cmd.y)}`
      );
    else if (cmd.type === 'Z') parts.push('Z');
  }
  return parts.join(' ');
}

function normalizeNameForMatch(name: string): string {
  return name
    .replace(/^[A-Z]{6}\+/, '')
    .replace(/-\d{4,6}$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const TYPOGRAPHIC_CHAR_FALLBACK: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': ',',
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2212': '-',
  '\u2010': '-',
  '\u2011': '-',
};

function computeCommandsBBox(commands: GlyphCommand[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const visit = (x?: number, y?: number) => {
    if (typeof x === 'number' && Number.isFinite(x)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (typeof y === 'number' && Number.isFinite(y)) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };

  for (const c of commands) {
    if (c.type === 'M' || c.type === 'L') {
      visit(c.x, c.y);
    } else if (c.type === 'Q') {
      visit(c.x1, c.y1);
      visit(c.x, c.y);
    } else if (c.type === 'C') {
      visit(c.x1, c.y1);
      visit(c.x2, c.y2);
      visit(c.x, c.y);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { minX, maxX, minY, maxY };
}

/**
 * Decodes PDF.js FontPathInfo.path (Float16Array / Float32Array of DrawOPS opcodes
 * already transformed by fontMatrix into normalized 1.0-em Y-up glyph space)
 * into clean 1000-UPM Y-up GlyphCommand[].
 *
 * PDF.js DrawOPS: 0 = moveTo(x,y), 1 = lineTo(x,y), 2 = curveTo(x1,y1,x2,y2,x,y),
 * 3 = quadraticCurveTo(x1,y1,x,y), 4 = closePath().
 */
function decodePdfJsDrawOpsPath(data: ArrayLike<number>, scale = 1000): GlyphCommand[] {
  const cmds: GlyphCommand[] = [];
  const clamp = (v: number) => Math.max(-600, Math.min(2000, Math.round(v * scale)));

  let i = 0;
  const len = data.length;
  while (i < len) {
    const op = data[i++];
    if (op === 0) {
      if (i + 1 >= len) break;
      const x = data[i++];
      const y = data[i++];
      if (Number.isFinite(x) && Number.isFinite(y)) {
        cmds.push({ type: 'M', x: clamp(x), y: clamp(y) });
      }
    } else if (op === 1) {
      if (i + 1 >= len) break;
      const x = data[i++];
      const y = data[i++];
      if (Number.isFinite(x) && Number.isFinite(y)) {
        cmds.push({ type: 'L', x: clamp(x), y: clamp(y) });
      }
    } else if (op === 2) {
      if (i + 5 >= len) break;
      const x1 = data[i++];
      const y1 = data[i++];
      const x2 = data[i++];
      const y2 = data[i++];
      const x = data[i++];
      const y = data[i++];
      if (
        Number.isFinite(x1) &&
        Number.isFinite(y1) &&
        Number.isFinite(x2) &&
        Number.isFinite(y2) &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      ) {
        cmds.push({
          type: 'C',
          x1: clamp(x1),
          y1: clamp(y1),
          x2: clamp(x2),
          y2: clamp(y2),
          x: clamp(x),
          y: clamp(y),
        });
      }
    } else if (op === 3) {
      if (i + 3 >= len) break;
      const x1 = data[i++];
      const y1 = data[i++];
      const x = data[i++];
      const y = data[i++];
      if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x) && Number.isFinite(y)) {
        cmds.push({
          type: 'Q',
          x1: clamp(x1),
          y1: clamp(y1),
          x: clamp(x),
          y: clamp(y),
        });
      }
    } else if (op === 4) {
      if (cmds.length > 0 && cmds[cmds.length - 1].type !== 'Z') {
        cmds.push({ type: 'Z' });
      }
    } else {
      break;
    }
  }

  return cmds;
}

/**
 * Extracts vector commands from a Type 3 font glyph's charProcOperatorList,
 * applying the Type 3 FontMatrix to normalize into 1000-UPM Y-up font space.
 */
function extractType3CharProcCommands(
  opList: { fnArray?: number[]; argsArray?: unknown[] } | undefined,
  fontMatrix?: number[]
): GlyphCommand[] {
  if (!opList?.fnArray || !opList?.argsArray) return [];
  const m =
    Array.isArray(fontMatrix) && fontMatrix.length === 6 ? fontMatrix : [0.001, 0, 0, 0.001, 0, 0];
  const tx = (x: number, y: number) =>
    Math.max(-600, Math.min(2000, Math.round((m[0] * x + m[2] * y + m[4]) * 1000)));
  const ty = (x: number, y: number) =>
    Math.max(-600, Math.min(2000, Math.round((m[1] * x + m[3] * y + m[5]) * 1000)));

  const cmds: GlyphCommand[] = [];
  const OPS = pdfjsLib.OPS;

  const pushPathOps = (ops: number[], args: number[]) => {
    let ai = 0;
    for (const op of ops) {
      if (op === OPS.moveTo) {
        const x = args[ai++];
        const y = args[ai++];
        if (Number.isFinite(x) && Number.isFinite(y)) cmds.push({ type: 'M', x: tx(x, y), y: ty(x, y) });
      } else if (op === OPS.lineTo) {
        const x = args[ai++];
        const y = args[ai++];
        if (Number.isFinite(x) && Number.isFinite(y)) cmds.push({ type: 'L', x: tx(x, y), y: ty(x, y) });
      } else if (op === OPS.curveTo) {
        const x1 = args[ai++];
        const y1 = args[ai++];
        const x2 = args[ai++];
        const y2 = args[ai++];
        const x = args[ai++];
        const y = args[ai++];
        if (Number.isFinite(x) && Number.isFinite(y)) {
          cmds.push({
            type: 'C',
            x1: tx(x1, y1),
            y1: ty(x1, y1),
            x2: tx(x2, y2),
            y2: ty(x2, y2),
            x: tx(x, y),
            y: ty(x, y),
          });
        }
      } else if (op === OPS.rectangle) {
        const rx = args[ai++];
        const ry = args[ai++];
        const rw = args[ai++];
        const rh = args[ai++];
        if (Number.isFinite(rx) && Number.isFinite(ry) && Number.isFinite(rw) && Number.isFinite(rh)) {
          cmds.push({ type: 'M', x: tx(rx, ry), y: ty(rx, ry) });
          cmds.push({ type: 'L', x: tx(rx + rw, ry), y: ty(rx + rw, ry) });
          cmds.push({ type: 'L', x: tx(rx + rw, ry + rh), y: ty(rx + rw, ry + rh) });
          cmds.push({ type: 'L', x: tx(rx, ry + rh), y: ty(rx, ry + rh) });
          cmds.push({ type: 'Z' });
        }
      } else if (op === OPS.closePath) {
        if (cmds.length > 0 && cmds[cmds.length - 1].type !== 'Z') cmds.push({ type: 'Z' });
      }
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i] as unknown[];
    if (fn === OPS.constructPath && Array.isArray(args)) {
      if (Array.isArray(args[0]) && Array.isArray(args[1])) {
        pushPathOps(args[0] as number[], args[1] as number[]);
      } else if (typeof args[0] === 'number' && Array.isArray(args[1]) && args[1][0] instanceof Float32Array) {
        // PDF.js v6 compact constructPath format: [paintOp, [Float32Array of DrawOPS], minMax]
        const decoded = decodePdfJsDrawOpsPath(args[1][0], 1);
        for (const c of decoded) {
          if (c.type === 'M' || c.type === 'L') {
            cmds.push({ type: c.type, x: tx(c.x ?? 0, c.y ?? 0), y: ty(c.x ?? 0, c.y ?? 0) });
          } else if (c.type === 'Q') {
            cmds.push({
              type: 'Q',
              x1: tx(c.x1 ?? 0, c.y1 ?? 0),
              y1: ty(c.x1 ?? 0, c.y1 ?? 0),
              x: tx(c.x ?? 0, c.y ?? 0),
              y: ty(c.x ?? 0, c.y ?? 0),
            });
          } else if (c.type === 'C') {
            cmds.push({
              type: 'C',
              x1: tx(c.x1 ?? 0, c.y1 ?? 0),
              y1: ty(c.x1 ?? 0, c.y1 ?? 0),
              x2: tx(c.x2 ?? 0, c.y2 ?? 0),
              y2: ty(c.x2 ?? 0, c.y2 ?? 0),
              x: tx(c.x ?? 0, c.y ?? 0),
              y: ty(c.x ?? 0, c.y ?? 0),
            });
          } else {
            cmds.push({ type: 'Z' });
          }
        }
      }
    }
  }

  return cmds;
}

function scaleOpenTypeCommands(otGlyph: opentype.Glyph, scale: number): GlyphCommand[] {
  const rawPath = otGlyph.path;
  if (!rawPath || !rawPath.commands || rawPath.commands.length === 0) return [];
  return rawPath.commands.map((c) => {
    if (c.type === 'M' || c.type === 'L') {
      return {
        type: c.type,
        x: Math.round((c.x ?? 0) * scale),
        y: Math.round((c.y ?? 0) * scale),
      };
    }
    if (c.type === 'Q') {
      return {
        type: 'Q',
        x1: Math.round((c.x1 ?? 0) * scale),
        y1: Math.round((c.y1 ?? 0) * scale),
        x: Math.round((c.x ?? 0) * scale),
        y: Math.round((c.y ?? 0) * scale),
      };
    }
    if (c.type === 'C') {
      return {
        type: 'C',
        x1: Math.round((c.x1 ?? 0) * scale),
        y1: Math.round((c.y1 ?? 0) * scale),
        x2: Math.round((c.x2 ?? 0) * scale),
        y2: Math.round((c.y2 ?? 0) * scale),
        x: Math.round((c.x ?? 0) * scale),
        y: Math.round((c.y ?? 0) * scale),
      };
    }
    return { type: 'Z' };
  });
}

function findGlyphInOpenTypeFont(
  otFont: opentype.Font,
  fontChar?: string,
  unicodeChar?: string
): opentype.Glyph | null {
  const isUsable = (g: opentype.Glyph | null | undefined): g is opentype.Glyph =>
    Boolean(g && g.index !== 0 && g.path && g.path.commands && g.path.commands.length >= 3);

  // 1. Exact PDF.js remapped fontChar lookup (handles PUA 0xE000+ remapping in repaired subsets)
  if (fontChar && fontChar.length > 0) {
    try {
      const g1 = otFont.charToGlyph(fontChar);
      if (isUsable(g1)) return g1;
    } catch {
      // Fall through
    }
    const cp = fontChar.codePointAt(0);
    if (cp !== undefined) {
      for (let i = 1; i < otFont.glyphs.length; i++) {
        const cand = otFont.glyphs.get(i);
        if (cand && (cand.unicode === cp || cand.unicodes?.includes(cp)) && isUsable(cand)) {
          return cand;
        }
      }
    }
  }

  // 2. Direct Unicode character lookup
  if (unicodeChar && unicodeChar.length === 1) {
    try {
      const g2 = otFont.charToGlyph(unicodeChar);
      if (isUsable(g2)) return g2;
    } catch {
      // Fall through
    }
    const ucp = unicodeChar.charCodeAt(0);
    for (let i = 1; i < otFont.glyphs.length; i++) {
      const cand = otFont.glyphs.get(i);
      if (cand && (cand.unicode === ucp || cand.unicodes?.includes(ucp)) && isUsable(cand)) {
        return cand;
      }
    }
  }

  return null;
}

interface PdfJsFontFull {
  name?: string;
  loadedName?: string;
  data?: Uint8Array;
  missingFile?: boolean;
  isType3Font?: boolean;
  bold?: boolean;
  italic?: boolean;
  black?: boolean;
  isMonospace?: boolean;
  isSerifFont?: boolean;
  ascent?: number;
  descent?: number;
  fontMatrix?: number[];
  toFontChar?: number[];
  widths?: Record<string | number, number>;
  charProcOperatorList?: Record<string, { fnArray?: number[]; argsArray?: unknown[] }>;
}

interface PdfJsObjPool {
  has: (id: string) => boolean;
  get: (id: string, cb?: (obj: unknown) => void) => unknown;
}

async function resolvePdfJsObjAsync<T>(
  page: pdfjsLib.PDFPageProxy,
  objId: string,
  timeoutMs = 2500
): Promise<T | null> {
  const common = page.commonObjs as unknown as PdfJsObjPool | undefined;
  const local = page.objs as unknown as PdfJsObjPool | undefined;

  // Fast synchronous check first (avoids any async overhead when already resolved)
  try {
    if (common?.has(objId)) {
      const v = common.get(objId);
      if (v && typeof v === 'object') return v as T;
    }
  } catch {
    // Fall through
  }
  try {
    if (local?.has(objId)) {
      const v = local.get(objId);
      if (v && typeof v === 'object') return v as T;
    }
  } catch {
    // Fall through
  }

  const tryPool = (pool: PdfJsObjPool | undefined): Promise<T | null> => {
    if (!pool) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: unknown) => {
        if (done) return;
        done = true;
        resolve(v && typeof v === 'object' ? (v as T) : null);
      };
      const timer = globalThis.setTimeout(() => finish(null), timeoutMs);
      try {
        pool.get(objId, (val: unknown) => {
          globalThis.clearTimeout(timer);
          finish(val);
        });
      } catch {
        globalThis.clearTimeout(timer);
        finish(null);
      }
    });
  };

  const fromCommon = await tryPool(common);
  if (fromCommon) return fromCommon;
  return tryPool(local);
}

function parseEncodingDifferences(pdfDoc: PDFDocument, fontDict: PDFDict): Map<number, string> {
  const map = new Map<number, string>();
  const ctx = pdfDoc.context;
  const encObj = ctx.lookup(fontDict.get(PDFName.of('Encoding')));
  if (!(encObj instanceof PDFDict)) return map;
  const diffs = ctx.lookup(encObj.get(PDFName.of('Differences')));
  if (!(diffs instanceof PDFArray)) return map;

  let curCode = 0;
  for (let i = 0; i < diffs.size(); i++) {
    const item = ctx.lookup(diffs.get(i));
    if (item instanceof PDFName) {
      const name = readPdfStr(item);
      const ch = glyphNameToChar(name);
      if (ch && isSupportedExtractableChar(ch)) {
        map.set(curCode, ch);
      }
      curCode++;
    } else if (item instanceof PDFNumber) {
      curCode = item.asNumber();
    }
  }
  return map;
}

function readPdfNumber(obj: unknown): number | undefined {
  return obj instanceof PDFNumber ? obj.asNumber() : undefined;
}

function collectEmbeddedStreamsForFont(
  pdfDoc: PDFDocument,
  targetFamiliesNormalized: Set<string>
): Array<{
  bytes: Uint8Array;
  toUnicode: Map<number, string>;
  differences: Map<number, string>;
  baseFont: string;
  fontWeight?: number;
  stemV?: number;
  italicAngle?: number;
  flags?: number;
}> {
  const found: Array<{
    bytes: Uint8Array;
    toUnicode: Map<number, string>;
    differences: Map<number, string>;
    baseFont: string;
    fontWeight?: number;
    stemV?: number;
    italicAngle?: number;
    flags?: number;
  }> = [];
  const seenStreams = new Set<PDFRawStream>();
  const seenDicts = new Set<PDFDict>();
  const ctx = pdfDoc.context;

  const inspectFontDict = (fontDict: PDFDict) => {
    if (seenDicts.has(fontDict)) return;
    seenDicts.add(fontDict);

    let baseFont = readPdfStr(ctx.lookup(fontDict.get(PDFName.of('BaseFont')))) || '';
    let descDict: PDFDict | undefined;
    const directDesc = ctx.lookup(fontDict.get(PDFName.of('FontDescriptor')));
    if (directDesc instanceof PDFDict) descDict = directDesc;

    const descendants = ctx.lookup(fontDict.get(PDFName.of('DescendantFonts')));
    if (descendants instanceof PDFArray && descendants.size() > 0) {
      const cidFont = ctx.lookup(descendants.get(0));
      if (cidFont instanceof PDFDict) {
        const cidBase = readPdfStr(ctx.lookup(cidFont.get(PDFName.of('BaseFont'))));
        if (cidBase && !baseFont) baseFont = cidBase;
        if (!descDict) {
          const cidDesc = ctx.lookup(cidFont.get(PDFName.of('FontDescriptor')));
          if (cidDesc instanceof PDFDict) descDict = cidDesc;
        }
      }
    }

    if (!descDict) return;
    const descFontName = readPdfStr(ctx.lookup(descDict.get(PDFName.of('FontName')))) || '';
    const descFontFamily = readPdfStr(ctx.lookup(descDict.get(PDFName.of('FontFamily')))) || '';
    const fontWeight = readPdfNumber(ctx.lookup(descDict.get(PDFName.of('FontWeight'))));
    const stemV = readPdfNumber(ctx.lookup(descDict.get(PDFName.of('StemV'))));
    const italicAngle = readPdfNumber(ctx.lookup(descDict.get(PDFName.of('ItalicAngle'))));
    const flags = readPdfNumber(ctx.lookup(descDict.get(PDFName.of('Flags'))));

    const ff2 = ctx.lookup(descDict.get(PDFName.of('FontFile2')));
    const ff3 = ctx.lookup(descDict.get(PDFName.of('FontFile3')));
    const stream = ff2 instanceof PDFRawStream ? ff2 : ff3 instanceof PDFRawStream ? ff3 : null;
    if (!stream || seenStreams.has(stream)) return;

    const candidates = [baseFont, descFontName, descFontFamily]
      .filter(Boolean)
      .map(normalizeNameForMatch);

    let matches = candidates.some((c) =>
      Array.from(targetFamiliesNormalized).some(
        (t) => c === t || (t.length >= 3 && (c.includes(t) || t.includes(c)))
      )
    );

    let decodedBytes: Uint8Array | null = null;
    try {
      decodedBytes = decodePDFRawStream(stream).decode();
    } catch {
      return;
    }

    if (!matches && decodedBytes) {
      try {
        const ab = decodedBytes.buffer.slice(
          decodedBytes.byteOffset,
          decodedBytes.byteOffset + decodedBytes.byteLength
        );
        const parsed = opentype.parse(ab);
        const namesObj = parsed.names as unknown as Record<string, { en?: string } | undefined>;
        const otFamily =
          namesObj?.preferredFamily?.en ||
          parsed.names?.fontFamily?.en ||
          parsed.names?.fullName?.en ||
          parsed.names?.postScriptName?.en ||
          '';
        const normOt = normalizeNameForMatch(otFamily);
        if (
          normOt &&
          Array.from(targetFamiliesNormalized).some(
            (t) => normOt === t || (t.length >= 3 && (normOt.includes(t) || t.includes(normOt)))
          )
        ) {
          matches = true;
        }
      } catch {
        // Not a standalone SFNT stream (handled by Layer 1 PDF.js FontPathInfo)
      }
    }

    if (!matches || !decodedBytes) return;
    seenStreams.add(stream);

    let toUnicode = new Map<number, string>();
    const toUniObj = ctx.lookup(fontDict.get(PDFName.of('ToUnicode')));
    if (toUniObj instanceof PDFRawStream) {
      try {
        const cmapBytes = decodePDFRawStream(toUniObj).decode();
        const cmapStr = new TextDecoder('latin1').decode(cmapBytes);
        toUnicode = parseToUnicodeCMap(cmapStr);
      } catch {
        // Ignore malformed CMap
      }
    }

    const differences = parseEncodingDifferences(pdfDoc, fontDict);

    found.push({
      bytes: decodedBytes,
      toUnicode,
      differences,
      baseFont: baseFont || descFontName,
      fontWeight,
      stemV,
      italicAngle,
      flags,
    });
  };

  // Sweep EVERY indirect /Type /Font dictionary in the entire PDF (covers pages, inherited /Pages
  // resources, Form XObjects, Tiling Patterns, and Annotation Appearance streams!)
  try {
    for (const [, obj] of ctx.enumerateIndirectObjects()) {
      if (obj instanceof PDFDict) {
        const typeStr = readPdfStr(ctx.lookup(obj.get(PDFName.of('Type'))));
        if (typeStr === 'Font') {
          inspectFontDict(obj);
        }
      }
    }
  } catch {
    // Fall back to page-level walk if enumerateIndirectObjects fails on malformed PDF
    for (const page of pdfDoc.getPages()) {
      const res = page.node.Resources();
      if (res instanceof PDFDict) {
        const fontTable = ctx.lookup(res.get(PDFName.of('Font')));
        if (fontTable instanceof PDFDict) {
          for (const [, val] of fontTable.entries()) {
            const fObj = ctx.lookup(val);
            if (fObj instanceof PDFDict) inspectFontDict(fObj);
          }
        }
      }
    }
  }

  return found;
}

/**
 * Normalizes a text snippet for font-to-block correlation (handles obfuscated PDF font names).
 */
function normalizeTextForCorrelation(str: string): string {
  return str.replace(/\s+/g, '').toLowerCase();
}

const BOLD_NAME_RE = /(bold|black|heavy|demi|semi[\s_-]?bold|extra[\s_-]?bold|ultra|xbld|\bbd\b)/i;
const ITALIC_NAME_RE = /(italic|oblique|slanted|cursiv|\bit\b|\bsl\b)/i;
const REGULAR_NAME_RE = /(regular|roman|normal|book|\breg\b|\brm\b)/i;

/**
 * Extracts bold/italic/regular style hints from OpenType OS/2, head, and name tables.
 */
function detectOpenTypeStyleFlags(otFont: opentype.Font): {
  bold: boolean;
  italic: boolean;
  explicitRegular: boolean;
} {
  const os2 = otFont.tables?.os2 as
    | { usWeightClass?: number; fsSelection?: number }
    | undefined;
  const head = otFont.tables?.head as { macStyle?: number } | undefined;
  const namesObj = otFont.names as unknown as Record<string, { en?: string } | undefined>;
  const styleText = [
    namesObj?.preferredSubfamily?.en,
    otFont.names?.fontSubfamily?.en,
    otFont.names?.fullName?.en,
    otFont.names?.postScriptName?.en,
  ]
    .filter(Boolean)
    .join(' ');

  const fsSelection = os2?.fsSelection ?? 0;
  const macStyle = head?.macStyle ?? 0;

  const bold =
    (typeof os2?.usWeightClass === 'number' && os2.usWeightClass >= 580) ||
    Boolean(fsSelection & 0x20) ||
    Boolean(macStyle & 1) ||
    BOLD_NAME_RE.test(styleText);

  const italic =
    Boolean(fsSelection & 0x01) ||
    Boolean(fsSelection & 0x200) ||
    Boolean(macStyle & 2) ||
    ITALIC_NAME_RE.test(styleText);

  const explicitRegular = !bold && !italic && REGULAR_NAME_RE.test(styleText);

  return { bold, italic, explicitRegular };
}

const STEM_PROBE_CHARS = new Set([
  'H', 'I', 'E', 'F', 'L', 'T', 'M', 'N', 'B', 'D', 'P', 'R', 'U', 'O',
  'n', 'm', 'h', 'i', 'l', 'u', 'o', 'd', 'b', 'p', 'q', 'r', 'f', 't',
]);

const SLANT_PROBE_CHARS = new Set([
  'H', 'I', 'O', 'M', 'N', 'T', 'U', 'X', 'n', 'u', 'o', 'm', 'i', 'l', 'v', 'w',
]);

interface FlatSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Flattens glyph Bezier commands into polyline segments and measures:
 * - `stemWidth`: representative vertical stroke thickness in 1000-UPM units via horizontal scanlines
 * - `slantRatio`: rightward lean `(topCenterX - bottomCenterX) / deltaY` for italic detection
 */
function measureGlyphStemAndSlant(
  commands: GlyphCommand[]
): { stemWidth: number; slantRatio?: number } | null {
  const segments: FlatSegment[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 < minX) minX = x1;
    if (x1 > maxX) maxX = x1;
    if (y1 < minY) minY = y1;
    if (y1 > maxY) maxY = y1;
    if (x2 < minX) minX = x2;
    if (x2 > maxX) maxX = x2;
    if (y2 < minY) minY = y2;
    if (y2 > maxY) maxY = y2;
    if (Math.abs(y2 - y1) > 0.001 || Math.abs(x2 - x1) > 0.001) {
      segments.push({ x1, y1, x2, y2 });
    }
  };

  for (const cmd of commands) {
    if (cmd.type === 'M') {
      cx = cmd.x ?? 0;
      cy = cmd.y ?? 0;
      sx = cx;
      sy = cy;
    } else if (cmd.type === 'L') {
      const nx = cmd.x ?? cx;
      const ny = cmd.y ?? cy;
      addSeg(cx, cy, nx, ny);
      cx = nx;
      cy = ny;
    } else if (cmd.type === 'Q') {
      const x1 = cmd.x1 ?? cx;
      const y1 = cmd.y1 ?? cy;
      const nx = cmd.x ?? cx;
      const ny = cmd.y ?? cy;
      const steps = 6;
      let px = cx;
      let py = cy;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const qx = mt * mt * cx + 2 * mt * t * x1 + t * t * nx;
        const qy = mt * mt * cy + 2 * mt * t * y1 + t * t * ny;
        addSeg(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      cx = nx;
      cy = ny;
    } else if (cmd.type === 'C') {
      const x1 = cmd.x1 ?? cx;
      const y1 = cmd.y1 ?? cy;
      const x2 = cmd.x2 ?? cx;
      const y2 = cmd.y2 ?? cy;
      const nx = cmd.x ?? cx;
      const ny = cmd.y ?? cy;
      const steps = 8;
      let px = cx;
      let py = cy;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const bx =
          mt * mt * mt * cx +
          3 * mt * mt * t * x1 +
          3 * mt * t * t * x2 +
          t * t * t * nx;
        const by =
          mt * mt * mt * cy +
          3 * mt * mt * t * y1 +
          3 * mt * t * t * y2 +
          t * t * t * ny;
        addSeg(px, py, bx, by);
        px = bx;
        py = by;
      }
      cx = nx;
      cy = ny;
    } else if (cmd.type === 'Z') {
      if (Math.hypot(cx - sx, cy - sy) > 0.5) {
        addSeg(cx, cy, sx, sy);
      }
      cx = sx;
      cy = sy;
    }
  }

  const height = maxY - minY;
  const width = maxX - minX;
  if (!Number.isFinite(height) || height < 140 || width < 25 || segments.length < 3) {
    return null;
  }

  const scanAtY = (y: number): Array<[number, number]> => {
    const xs: number[] = [];
    for (const seg of segments) {
      const { x1, y1, x2, y2 } = seg;
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const t = (y - y1) / (y2 - y1);
        xs.push(x1 + t * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    const spans: Array<[number, number]> = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const w = xs[i + 1] - xs[i];
      if (w >= 14) spans.push([xs[i], xs[i + 1]]);
    }
    return spans;
  };

  // Sample off-center scanlines to avoid horizontal crossbars (e.g. H, E, F, A, e)
  const stemSpans: number[] = [];
  for (const frac of [0.24, 0.34, 0.66, 0.76]) {
    const spans = scanAtY(minY + height * frac);
    for (const [a, b] of spans) {
      const w = b - a;
      if (w >= 18 && w <= 260) {
        stemSpans.push(w);
      }
    }
  }
  if (stemSpans.length === 0) return null;
  stemSpans.sort((a, b) => a - b);
  // 35th percentile avoids occasional wide diagonal/curved bowls while capturing true stem width
  const stemWidth = stemSpans[Math.floor((stemSpans.length - 1) * 0.35)];

  // Compute italic slant from top vs bottom filled-span center of mass
  const yLow = minY + height * 0.22;
  const yHigh = minY + height * 0.78;
  const centerOf = (spans: Array<[number, number]>): number | null => {
    let totalW = 0;
    let weightedX = 0;
    for (const [a, b] of spans) {
      const w = b - a;
      totalW += w;
      weightedX += ((a + b) / 2) * w;
    }
    return totalW > 0 ? weightedX / totalW : null;
  };

  const cLow = centerOf(scanAtY(yLow));
  const cHigh = centerOf(scanAtY(yHigh));
  const slantRatio =
    cLow !== null && cHigh !== null ? (cHigh - cLow) / (yHigh - yLow) : undefined;

  return { stemWidth, slantRatio };
}

function medianOf(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Runs multi-layer Hybrid Font Retrieval for a missing/uninstalled font in the active PDF:
 * - Layer 1A (Primary & Universal): Runs PDF.js with `disableFontFace: true` + `fontExtraProperties: true`
 *   so PDF.js's own internal font renderer (`FontRendererFactory` — TrueTypeCompiled & Type2Compiled)
 *   decodes 100% of embedded PDF font subsets (Type 1 /FontFile, stripped TrueType /FontFile2 without
 *   cmap/name/post tables, raw CFF /FontFile3, CIDFontType0/2, composite glyphs, PUA-remapped subsets)
 *   directly into normalized Y-up vector Bezier paths (`FontPathInfo` at `${loadedName}_path_${fontChar}`).
 * - Layer 1B (Enrichment): Also parses `fontObj.data` via `opentype.js` for exact OS/2 metrics and any
 *   extra embedded glyphs not drawn on the pages.
 * - Layer 1C (Type 3): Extracts vector paths directly from Type 3 `charProcOperatorList`.
 * - Layer 2 (Full-Document Bonus): Sweeps every indirect `/Type /Font` object in the PDF with `pdf-lib`
 *   (`/ToUnicode` + `/Encoding /Differences`) for any additional embedded glyphs.
 */
export async function runHybridFontRetrieval(
  doc: StudioDocument,
  canonicalFamily: string,
  rawPdfFonts: string[],
  descriptor?: PdfFontDescriptorInfo
): Promise<HybridRetrievalResult> {
  const targetLower = canonicalFamily.toLowerCase().trim();
  const targetNormSet = new Set<string>([
    normalizeNameForMatch(canonicalFamily),
    ...rawPdfFonts.map(normalizeNameForMatch),
  ]);
  targetNormSet.delete('');

  const matchesTargetNormalized = (val: string | undefined): boolean => {
    if (!val) return false;
    const norm = normalizeNameForMatch(val);
    if (!norm) return false;
    if (targetNormSet.has(norm)) return true;
    if (norm.length >= 3) {
      for (const t of targetNormSet) {
        if (t.length >= 3 && (norm === t || norm.includes(t) || t.includes(norm))) {
          return true;
        }
      }
    }
    return false;
  };

  // 1. Inventory all characters appearing in document text blocks using this font
  //    AND group target vs non-target text snippets per (sourceId, pageNum) for obfuscated-font correlation
  const docCharSet = new Set<string>();
  const targetTextByPage = new Map<string, string[]>();
  const otherTextByPage = new Map<string, string[]>();

  for (const page of doc.pages) {
    const pageKey = `${page.sourceId || ''}:${page.sourcePageNumber}`;
    for (const blk of page.textBlocks) {
      const detFam = (blk.detectedFontFamily || '').toLowerCase().trim();
      const customFam = (blk.style.customFontFamily || '').toLowerCase().trim();
      const isTargetBlock = detFam === targetLower || customFam === targetLower;
      const sample = normalizeTextForCorrelation(blk.originalText || blk.text || '');

      if (isTargetBlock) {
        for (const ch of blk.text.normalize('NFC')) {
          if (isSupportedExtractableChar(ch)) {
            docCharSet.add(ch);
          } else if (TYPOGRAPHIC_CHAR_FALLBACK[ch]) {
            docCharSet.add(TYPOGRAPHIC_CHAR_FALLBACK[ch]);
          }
        }
        if (sample.length >= 2) {
          const arr = targetTextByPage.get(pageKey) || [];
          arr.push(sample);
          targetTextByPage.set(pageKey, arr);
        }
      } else if (sample.length >= 2) {
        const arr = otherTextByPage.get(pageKey) || [];
        arr.push(sample);
        otherTextByPage.set(pageKey, arr);
      }
    }
  }

  interface SubsetBucket {
    id: string;
    rawName: string;
    metaBold: boolean;
    metaItalic: boolean;
    explicitRegularName: boolean;
    sourcePriorityBonus: number;
    glyphs: Map<string, { glyph: RetrievedGlyph; priority: number }>;
    ascender?: number;
    descender?: number;
    capHeight?: number;
    xHeight?: number;
    hasExplicitCapHeight: boolean;
    hasExplicitXHeight: boolean;
    totalAdvance: number;
    advanceCount: number;
    measuredStem?: number;
    measuredSlant?: number;
    resolvedStyle: FontStyleVariant;
  }

  const subsetBuckets = new Map<string, SubsetBucket>();
  const matchedEmbeddedFontIds = new Set<string>();
  let matchedUnembeddedFont = false;

  const getOrCreateSubsetBucket = (
    id: string,
    rawName: string,
    metaBold: boolean,
    metaItalic: boolean,
    explicitRegularName: boolean,
    sourcePriorityBonus: number
  ): SubsetBucket => {
    const existing = subsetBuckets.get(id);
    if (existing) {
      existing.metaBold = existing.metaBold || metaBold;
      existing.metaItalic = existing.metaItalic || metaItalic;
      existing.explicitRegularName = existing.explicitRegularName || explicitRegularName;
      return existing;
    }
    const created: SubsetBucket = {
      id,
      rawName,
      metaBold,
      metaItalic,
      explicitRegularName,
      sourcePriorityBonus,
      glyphs: new Map(),
      hasExplicitCapHeight: false,
      hasExplicitXHeight: false,
      totalAdvance: 0,
      advanceCount: 0,
      resolvedStyle: 'regular',
    };
    subsetBuckets.set(id, created);
    return created;
  };

  const storeGlyphInBucket = (
    bucket: SubsetBucket,
    ch: string,
    commands: GlyphCommand[],
    advanceWidth: number,
    priority: number
  ) => {
    if (!isSupportedExtractableChar(ch) || commands.length < 3) return;
    const prev = bucket.glyphs.get(ch);
    if (prev && prev.priority >= priority) return;

    const bbox = computeCommandsBBox(commands);
    // Reject degenerate zero-area paths (e.g. invisible placeholder boxes or empty spaces)
    if (!bbox || (bbox.maxX - bbox.minX < 4 && bbox.maxY - bbox.minY < 4)) return;

    const fallbackAdv = Math.max(220, Math.round(bbox.maxX + Math.max(40, bbox.minX)));
    const adv = Math.max(
      160,
      Math.min(1300, Math.round(advanceWidth > 20 ? advanceWidth : fallbackAdv || 560))
    );

    if (!prev) {
      bucket.totalAdvance += adv;
      bucket.advanceCount += 1;
    }

    if (bbox.maxY > 0) {
      if (ch === 'H' || (!bucket.hasExplicitCapHeight && (ch === 'E' || ch === 'M' || ch === 'I'))) {
        bucket.capHeight = Math.round(bbox.maxY);
        if (ch === 'H') bucket.hasExplicitCapHeight = true;
      }
      if (ch === 'x' || (!bucket.hasExplicitXHeight && (ch === 'o' || ch === 'n' || ch === 'e'))) {
        bucket.xHeight = Math.round(bbox.maxY);
        if (ch === 'x') bucket.hasExplicitXHeight = true;
      }
      if (bbox.maxY > (bucket.ascender ?? 800) && bbox.maxY <= 1050) {
        bucket.ascender = Math.round(bbox.maxY);
      }
    }
    if (bbox.minY < (bucket.descender ?? -200) && bbox.minY >= -360) {
      bucket.descender = Math.round(bbox.minY);
    }

    bucket.glyphs.set(ch, {
      priority,
      glyph: {
        char: ch,
        unicode: ch.charCodeAt(0),
        origin: 'pdf',
        advanceWidth: adv,
        commands,
        pathString: commandsToPathString(commands),
        presentInDocumentText: docCharSet.has(ch),
      },
    });
  };

  const storeOpenTypeGlyphInBucket = (
    bucket: SubsetBucket,
    ch: string,
    otGlyph: opentype.Glyph,
    scale: number,
    fallbackWidth: number,
    priority: number
  ) => {
    const commands = scaleOpenTypeCommands(otGlyph, scale);
    if (commands.length < 3) return;
    const rawAdv = otGlyph.advanceWidth ? Math.round(otGlyph.advanceWidth * scale) : fallbackWidth;
    storeGlyphInBucket(bucket, ch, commands, rawAdv, priority);
  };

  // =========================================================================
  // LAYER 1 (PRIMARY): PDF.js disableFontFace: true -> FontPathInfo + fontObj.data + Type3
  // =========================================================================
  for (const [sourceId, source] of Object.entries(doc.sources)) {
    const copy = new Uint8Array(source.bytes.byteLength);
    copy.set(source.bytes);

    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    try {
      loadingTask = pdfjsLib.getDocument({
        data: copy,
        fontExtraProperties: true,
        useSystemFonts: true,
        // CRITICAL: disableFontFace: true skips browser FontFace.load() latency/OTS rejections
        // AND makes PDF.js's worker automatically compile every drawn glyph's exact Bezier
        // vector path into page.commonObjs (`${loadedName}_path_${fontChar}`) via FontRendererFactory!
        disableFontFace: true,
      });
      const pdfJsDoc = await loadingTask.promise;

      const parsedFontCache = new Map<
        string,
        {
          matched: boolean;
          bucket: SubsetBucket | null;
          otFont: opentype.Font | null;
          scale: number;
          fontObj: PdfJsFontFull | null;
        }
      >();

      for (let pageNum = 1; pageNum <= pdfJsDoc.numPages; pageNum++) {
        const page = await pdfJsDoc.getPage(pageNum);
        const [opList, textContent, rawPageFonts] = await Promise.all([
          page.getOperatorList(),
          page.getTextContent().catch(() => null),
          getPageRawPdfFonts(sourceId, source.bytes, pageNum),
        ]);

        const pageStyles = ((textContent?.styles || {}) as Record<
          string,
          { fontFamily?: string } | undefined
        >);

        // Build per-loadedName emitted text snippets on this page for obfuscated-font correlation
        const pageKey = `${sourceId}:${pageNum}`;
        const targetSnippets = targetTextByPage.get(pageKey) || [];
        const otherSnippets = otherTextByPage.get(pageKey) || [];
        const textRunsByLoadedName = new Map<string, string[]>();
        const combinedTextByLoadedName = new Map<string, string>();
        if (textContent?.items) {
          let prevFont = '';
          let runBuf = '';
          const flushRun = () => {
            if (!prevFont || !runBuf) return;
            const norm = normalizeTextForCorrelation(runBuf);
            if (norm.length >= 2) {
              const list = textRunsByLoadedName.get(prevFont) || [];
              if (list.length < 32) list.push(norm);
              textRunsByLoadedName.set(prevFont, list);
              const existingCombined = combinedTextByLoadedName.get(prevFont) || '';
              if (existingCombined.length < 400) {
                combinedTextByLoadedName.set(prevFont, existingCombined + norm);
              }
            }
            runBuf = '';
          };
          for (const item of textContent.items) {
            if ('str' in item && item.fontName) {
              if (item.fontName !== prevFont) {
                flushRun();
                prevFont = item.fontName;
              }
              runBuf += item.str;
            }
          }
          flushRun();
        }

        const correlatesWithTargetBlocks = (loadedName: string): boolean => {
          if (targetSnippets.length === 0) return false;
          const runs = textRunsByLoadedName.get(loadedName);
          const combined = combinedTextByLoadedName.get(loadedName) || '';
          if ((!runs || runs.length === 0) && combined.length < 3) return false;

          let targetHits = 0;
          let otherHits = 0;
          const candidates = runs && runs.length > 0 ? runs : [combined];
          for (const run of candidates) {
            if (run.length < 3) continue;
            const probe = run.slice(0, 24);
            if (targetSnippets.some((t) => t.includes(probe) || probe.includes(t))) {
              targetHits++;
            } else if (otherSnippets.some((o) => o.includes(probe) || probe.includes(o))) {
              otherHits++;
            }
          }
          if (targetHits === 0 && combined.length >= 4) {
            for (const t of targetSnippets) {
              if (t.length >= 4 && combined.includes(t.slice(0, 16))) {
                targetHits++;
                break;
              }
            }
          }
          return targetHits > 0 && targetHits >= otherHits;
        };

        const ensureFontChecked = async (loadedName: string) => {
          const cached = parsedFontCache.get(loadedName);
          if (cached) {
            // Re-check text correlation on subsequent pages if previously unmatched
            if (!cached.matched && correlatesWithTargetBlocks(loadedName)) {
              cached.matched = true;
              const fallbackName = cached.fontObj?.name || loadedName;
              const metaBold = Boolean(
                cached.fontObj?.bold || cached.fontObj?.black || BOLD_NAME_RE.test(fallbackName)
              );
              const metaItalic = Boolean(
                cached.fontObj?.italic || ITALIC_NAME_RE.test(fallbackName)
              );
              cached.bucket = getOrCreateSubsetBucket(
                `pdfjs:${sourceId}:${loadedName}`,
                fallbackName,
                metaBold,
                metaItalic,
                !metaBold && !metaItalic && REGULAR_NAME_RE.test(fallbackName),
                4
              );
              if (cached.fontObj?.data || cached.fontObj?.isType3Font) {
                matchedEmbeddedFontIds.add(`${sourceId}:${loadedName}`);
              } else if (cached.fontObj?.missingFile) {
                matchedUnembeddedFont = true;
              }
            }
            return cached;
          }

          const fontObj = await resolvePdfJsObjAsync<PdfJsFontFull>(page, loadedName, 2500);
          const jsName = (fontObj?.name || '').trim();
          const styleFamily = pageStyles[loadedName]?.fontFamily || '';

          const matchedRaw = matchRawPdfFontRecord(jsName, loadedName, rawPageFonts, {
            isSerif: fontObj?.isSerifFont || styleFamily === 'serif',
            isMonospace: fontObj?.isMonospace || styleFamily === 'monospace',
          });

          const parsedName = parsePdfFontName(
            matchedRaw?.truePostScriptName || matchedRaw?.baseFont || jsName || loadedName,
            styleFamily || undefined,
            matchedRaw?.descriptor,
            matchedRaw?.trueFamilyName || matchedRaw?.descriptor.descriptorFamily
          );

          let matched =
            parsedName.canonicalFamily.toLowerCase() === targetLower ||
            matchesTargetNormalized(parsedName.canonicalFamily) ||
            matchesTargetNormalized(jsName) ||
            matchesTargetNormalized(matchedRaw?.baseFont) ||
            matchesTargetNormalized(matchedRaw?.trueFamilyName) ||
            matchesTargetNormalized(matchedRaw?.truePostScriptName) ||
            matchesTargetNormalized(matchedRaw?.trueFullName) ||
            correlatesWithTargetBlocks(loadedName);

          let otFont: opentype.Font | null = null;
          let scale = 1;
          let otFlags = { bold: false, italic: false, explicitRegular: false };

          // Parse PDF.js's repaired SFNT font binary (`fontObj.data`) when available
          if (fontObj?.data && fontObj.data.byteLength > 32) {
            try {
              const ab = fontObj.data.buffer.slice(
                fontObj.data.byteOffset,
                fontObj.data.byteOffset + fontObj.data.byteLength
              );
              const candidateOt = opentype.parse(ab);

              if (!matched) {
                const namesObj = candidateOt.names as unknown as Record<
                  string,
                  { en?: string } | undefined
                >;
                const otCandidates = [
                  namesObj?.preferredFamily?.en,
                  candidateOt.names?.fontFamily?.en,
                  candidateOt.names?.fullName?.en,
                  candidateOt.names?.postScriptName?.en,
                ];
                if (otCandidates.some((n) => matchesTargetNormalized(n))) {
                  matched = true;
                }
              }

              if (matched) {
                otFont = candidateOt;
                const upm = candidateOt.unitsPerEm || 1000;
                scale = 1000 / upm;
                otFlags = detectOpenTypeStyleFlags(candidateOt);
              }
            } catch {
              // opentype.js couldn't parse this subset (e.g. CID-keyed CFF or minimal tables) —
              // Layer 1A (PDF.js FontPathInfo) will still extract every glyph directly!
            }
          }

          let bucket: SubsetBucket | null = null;

          if (matched) {
            const rawDisplayName =
              matchedRaw?.truePostScriptName ||
              matchedRaw?.baseFont ||
              jsName ||
              loadedName;
            const rawDesc = matchedRaw?.descriptor;

            const metaBold = Boolean(
              parsedName.bold ||
                fontObj?.bold ||
                fontObj?.black ||
                otFlags.bold ||
                (rawDesc?.fontWeight !== undefined && rawDesc.fontWeight >= 600) ||
                (rawDesc?.stemV !== undefined && rawDesc.stemV >= 135) ||
                BOLD_NAME_RE.test(rawDisplayName)
            );
            const metaItalic = Boolean(
              parsedName.italic ||
                fontObj?.italic ||
                otFlags.italic ||
                rawDesc?.isItalic ||
                ITALIC_NAME_RE.test(rawDisplayName)
            );
            const explicitRegularName =
              !metaBold &&
              !metaItalic &&
              (otFlags.explicitRegular || REGULAR_NAME_RE.test(rawDisplayName));

            bucket = getOrCreateSubsetBucket(
              `pdfjs:${sourceId}:${loadedName}`,
              rawDisplayName,
              metaBold,
              metaItalic,
              explicitRegularName,
              4
            );

            if (otFont) {
              if (otFont.ascender) bucket.ascender = Math.round(otFont.ascender * scale);
              if (otFont.descender) bucket.descender = Math.round(otFont.descender * scale);
              const os2 = otFont.tables?.os2 as
                | { sCapHeight?: number; sxHeight?: number }
                | undefined;
              if (os2?.sCapHeight) {
                bucket.capHeight = Math.round(os2.sCapHeight * scale);
                bucket.hasExplicitCapHeight = true;
              }
              if (os2?.sxHeight) {
                bucket.xHeight = Math.round(os2.sxHeight * scale);
                bucket.hasExplicitXHeight = true;
              }
            } else if (fontObj) {
              if (typeof fontObj.ascent === 'number' && fontObj.ascent > 0) {
                bucket.ascender = Math.round(fontObj.ascent * 1000);
              }
              if (typeof fontObj.descent === 'number' && fontObj.descent < 0) {
                bucket.descender = Math.round(fontObj.descent * 1000);
              }
            }

            if (fontObj?.data && fontObj.data.byteLength > 32) {
              matchedEmbeddedFontIds.add(`${sourceId}:${loadedName}`);
            } else if (fontObj?.isType3Font) {
              matchedEmbeddedFontIds.add(`${sourceId}:${loadedName}`);
            } else if (fontObj?.missingFile) {
              matchedUnembeddedFont = true;
            }
          }

          const entry = {
            matched,
            bucket,
            otFont,
            scale,
            fontObj,
          };
          parsedFontCache.set(loadedName, entry);

          // Layer 1B bonus sweep: pull any directly Unicode-mapped glyphs from repaired fontObj.data
          if (matched && bucket && otFont) {
            for (let gid = 1; gid < otFont.glyphs.length; gid++) {
              const g = otFont.glyphs.get(gid);
              if (!g) continue;
              let ch: string | null = null;
              if (g.unicode) {
                const candidate = String.fromCharCode(g.unicode);
                if (isSupportedExtractableChar(candidate)) ch = candidate;
              }
              if (!ch) {
                ch = glyphNameToChar(g.name);
              }
              if (ch && isSupportedExtractableChar(ch)) {
                storeOpenTypeGlyphInBucket(bucket, ch, g, scale, 560, 3);
              }
            }
          }

          return entry;
        };

        // Track PDF graphics-state font stack across save/restore & Form XObjects
        const fontStack: string[] = [];
        const failedPathIds = new Set<string>();
        let currentLoadedName = '';
        const OPS = pdfjsLib.OPS;

        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i];
          const args = opList.argsArray[i];

          if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) {
            fontStack.push(currentLoadedName);
          } else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) {
            currentLoadedName = fontStack.pop() ?? currentLoadedName;
          } else if (fn === OPS.setFont && typeof args?.[0] === 'string') {
            currentLoadedName = args[0];
            await ensureFontChecked(currentLoadedName);
          } else if (
            (fn === OPS.showText ||
              fn === OPS.showSpacedText ||
              fn === OPS.nextLineShowText ||
              fn === OPS.nextLineSetSpacingShowText) &&
            currentLoadedName
          ) {
            const fontState = parsedFontCache.get(currentLoadedName);
            if (!fontState || !fontState.matched || !fontState.bucket) continue;
            const bucket = fontState.bucket;

            const glyphsArg = Array.isArray(args?.[0])
              ? args[0]
              : Array.isArray(args?.[2])
              ? args[2]
              : [];

            for (const gItem of glyphsArg) {
              if (!gItem || typeof gItem !== 'object') continue;
              const rec = gItem as {
                unicode?: string;
                fontChar?: string;
                originalCharCode?: number;
                operatorListId?: number;
                width?: number;
                accent?: { fontChar?: string; offset?: { x?: number; y?: number } };
              };

              const rawUni =
                typeof rec.unicode === 'string' ? rec.unicode.normalize('NFC') : '';
              const rawFontChar = typeof rec.fontChar === 'string' ? rec.fontChar : '';

              // Record printable characters seen in this font
              for (const c of rawUni) {
                if (isSupportedExtractableChar(c)) {
                  docCharSet.add(c);
                } else if (TYPOGRAPHIC_CHAR_FALLBACK[c]) {
                  docCharSet.add(TYPOGRAPHIC_CHAR_FALLBACK[c]);
                }
              }

              // Determine target character (core ASCII or extended European/accented Unicode) & priority
              let targetChar: string | null = null;
              let charPriorityOffset = 0;
              if (rawUni.length === 1 && isSupportedExtractableChar(rawUni)) {
                targetChar = rawUni;
              } else if (rawUni.length === 1 && TYPOGRAPHIC_CHAR_FALLBACK[rawUni]) {
                targetChar = TYPOGRAPHIC_CHAR_FALLBACK[rawUni];
                charPriorityOffset = -1;
              } else if (
                !rawUni &&
                rawFontChar.length === 1 &&
                isSupportedExtractableChar(rawFontChar)
              ) {
                targetChar = rawFontChar;
                charPriorityOffset = -1;
              }

              if (!targetChar) continue;

              const glyphWidth =
                typeof rec.width === 'number' && rec.width > 0
                  ? rec.width
                  : typeof rec.originalCharCode === 'number' &&
                    fontState.fontObj?.widths?.[rec.originalCharCode]
                  ? fontState.fontObj.widths[rec.originalCharCode]
                  : 560;

              const effectivePriority = 4 + charPriorityOffset;

              // Skip if we already extracted this char in this subset at equal or higher priority
              const existing = bucket.glyphs.get(targetChar);
              if (existing && existing.priority >= effectivePriority) continue;

              let extracted = false;

              // Layer 1A (UNIVERSAL PRIMARY): PDF.js FontRendererFactory exact vector path
              if (
                rawFontChar &&
                !fontState.fontObj?.missingFile &&
                !fontState.fontObj?.isType3Font
              ) {
                const pathObjId = `${currentLoadedName}_path_${rawFontChar}`;
                if (!failedPathIds.has(pathObjId)) {
                  const pathInfo = await resolvePdfJsObjAsync<{ path?: ArrayLike<number> }>(
                    page,
                    pathObjId,
                    250
                  );
                  if (pathInfo?.path && pathInfo.path.length >= 6) {
                    const cmds = decodePdfJsDrawOpsPath(pathInfo.path, 1000);
                    // Merge composite accent outline when PDF.js splits accented Type1 glyphs (e.g. é)
                    if (rec.accent?.fontChar) {
                      const accentPathId = `${currentLoadedName}_path_${rec.accent.fontChar}`;
                      const accentInfo = await resolvePdfJsObjAsync<{ path?: ArrayLike<number> }>(
                        page,
                        accentPathId,
                        120
                      );
                      if (accentInfo?.path && accentInfo.path.length >= 6) {
                        const dx = Math.round(rec.accent.offset?.x ?? 0);
                        const dy = Math.round(rec.accent.offset?.y ?? 0);
                        const accentCmds = decodePdfJsDrawOpsPath(accentInfo.path, 1000);
                        for (const ac of accentCmds) {
                          if (ac.type === 'Z') {
                            cmds.push({ type: 'Z' });
                          } else {
                            cmds.push({
                              type: ac.type,
                              x: ac.x !== undefined ? ac.x + dx : undefined,
                              y: ac.y !== undefined ? ac.y + dy : undefined,
                              x1: ac.x1 !== undefined ? ac.x1 + dx : undefined,
                              y1: ac.y1 !== undefined ? ac.y1 + dy : undefined,
                              x2: ac.x2 !== undefined ? ac.x2 + dx : undefined,
                              y2: ac.y2 !== undefined ? ac.y2 + dy : undefined,
                            });
                          }
                        }
                      }
                    }
                    if (cmds.length >= 3) {
                      storeGlyphInBucket(bucket, targetChar, cmds, glyphWidth, effectivePriority);
                      extracted = bucket.glyphs.has(targetChar);
                    }
                  } else {
                    failedPathIds.add(pathObjId);
                  }
                }
              }

              // Layer 1B: Full-precision opentype.js glyph lookup from repaired fontObj.data
              if (!extracted && fontState.otFont) {
                const otGlyph = findGlyphInOpenTypeFont(
                  fontState.otFont,
                  rawFontChar,
                  targetChar
                );
                if (otGlyph) {
                  storeOpenTypeGlyphInBucket(
                    bucket,
                    targetChar,
                    otGlyph,
                    fontState.scale,
                    glyphWidth,
                    effectivePriority
                  );
                  extracted = bucket.glyphs.has(targetChar);
                }
              }

              // Layer 1C: Type 3 vector font charProcOperatorList extraction
              if (
                !extracted &&
                fontState.fontObj?.isType3Font &&
                fontState.fontObj.charProcOperatorList
              ) {
                const charProcs = fontState.fontObj.charProcOperatorList;
                const proc =
                  (rawFontChar ? charProcs[rawFontChar] : undefined) ||
                  (rec.operatorListId !== undefined
                    ? charProcs[String(rec.operatorListId)]
                    : undefined);
                if (proc) {
                  const cmds = extractType3CharProcCommands(proc, fontState.fontObj.fontMatrix);
                  if (cmds.length >= 3) {
                    storeGlyphInBucket(bucket, targetChar, cmds, glyphWidth, effectivePriority);
                  }
                }
              }
            }
          }
        }
      }
    } catch {
      // Fall through cleanly to Layer 2
    } finally {
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    }
  }

  // =========================================================================
  // LAYER 2 (BONUS): Full-document pdf-lib /FontFile2 + /ToUnicode + /Differences sweep
  // =========================================================================
  for (const [sourceId, source] of Object.entries(doc.sources)) {
    try {
      const pdfDoc = await PDFDocument.load(source.bytes, {
        ignoreEncryption: true,
        throwOnInvalidObject: false,
        updateMetadata: false,
      });
      const streams = collectEmbeddedStreamsForFont(pdfDoc, targetNormSet);

      streams.forEach((item, streamIdx) => {
        try {
          const ab = item.bytes.buffer.slice(
            item.bytes.byteOffset,
            item.bytes.byteOffset + item.bytes.byteLength
          );
          const otFont = opentype.parse(ab);
          const upm = otFont.unitsPerEm || 1000;
          const scale = 1000 / upm;
          const otFlags = detectOpenTypeStyleFlags(otFont);
          const parsedBase = parsePdfFontName(item.baseFont || canonicalFamily);

          const metaBold = Boolean(
            parsedBase.bold ||
              otFlags.bold ||
              (item.fontWeight !== undefined && item.fontWeight >= 600) ||
              (item.stemV !== undefined && item.stemV >= 135) ||
              Boolean(item.flags && item.flags & 262144) ||
              BOLD_NAME_RE.test(item.baseFont)
          );
          const metaItalic = Boolean(
            parsedBase.italic ||
              otFlags.italic ||
              (item.italicAngle !== undefined && Math.abs(item.italicAngle) >= 4) ||
              Boolean(item.flags && item.flags & 64) ||
              ITALIC_NAME_RE.test(item.baseFont)
          );
          const explicitRegularName =
            !metaBold &&
            !metaItalic &&
            (otFlags.explicitRegular || REGULAR_NAME_RE.test(item.baseFont));

          const bucket = getOrCreateSubsetBucket(
            `pdflib:${sourceId}:${streamIdx}:${item.baseFont}`,
            item.baseFont || canonicalFamily,
            metaBold,
            metaItalic,
            explicitRegularName,
            1
          );

          if (otFont.ascender) bucket.ascender = Math.round(otFont.ascender * scale);
          if (otFont.descender) bucket.descender = Math.round(otFont.descender * scale);

          for (let gid = 1; gid < otFont.glyphs.length; gid++) {
            const g = otFont.glyphs.get(gid);
            if (!g) continue;

            let ch: string | null = null;
            if (g.unicode) {
              const candidate = String.fromCharCode(g.unicode);
              if (isSupportedExtractableChar(candidate)) ch = candidate;
            }
            if (!ch && item.toUnicode.has(gid)) {
              const mapped = item.toUnicode.get(gid)!;
              if (mapped.length === 1 && isSupportedExtractableChar(mapped)) {
                ch = mapped;
              }
            }
            if (!ch && item.differences.has(gid)) {
              ch = item.differences.get(gid)!;
            }
            if (!ch) {
              ch = glyphNameToChar(g.name);
            }

            if (ch && isSupportedExtractableChar(ch)) {
              storeOpenTypeGlyphInBucket(bucket, ch, g, scale, 560, 1);
            }
          }
        } catch {
          // Raw subset without cmap/name tables is already handled by Layer 1A
        }
      });
    } catch {
      // Skip unreadable source
    }
  }

  // =========================================================================
  // STYLE RECOGNITION & STRICT SEPARATION PASS (Metadata + Geometric Analysis)
  // =========================================================================
  const populatedBuckets = Array.from(subsetBuckets.values()).filter((b) => b.glyphs.size > 0);

  for (const bucket of populatedBuckets) {
    const preferredStems: number[] = [];
    const fallbackStems: number[] = [];
    const slantRatios: number[] = [];

    for (const [ch, entry] of bucket.glyphs.entries()) {
      const m = measureGlyphStemAndSlant(entry.glyph.commands);
      if (!m) continue;
      if (STEM_PROBE_CHARS.has(ch)) {
        preferredStems.push(m.stemWidth);
      } else {
        fallbackStems.push(m.stemWidth);
      }
      if (SLANT_PROBE_CHARS.has(ch) && m.slantRatio !== undefined) {
        slantRatios.push(m.slantRatio);
      }
    }

    bucket.measuredStem =
      preferredStems.length >= 2
        ? medianOf(preferredStems)
        : medianOf([...preferredStems, ...fallbackStems]);
    bucket.measuredSlant = slantRatios.length >= 2 ? medianOf(slantRatios) : undefined;
  }

  // Find the lightest stem width across subsets so obfuscated Bold subsets (e.g. CIDFont+F2)
  // are automatically detected even when PDF font names/flags were stripped!
  const candidateBaselineStems = populatedBuckets
    .filter((b) => !b.metaBold && b.measuredStem !== undefined)
    .map((b) => b.measuredStem as number);
  const allMeasuredStems = populatedBuckets
    .filter((b) => b.measuredStem !== undefined)
    .map((b) => b.measuredStem as number);
  const baselineStem =
    candidateBaselineStems.length > 0
      ? Math.min(...candidateBaselineStems)
      : allMeasuredStems.length > 0
      ? Math.min(...allMeasuredStems)
      : undefined;

  for (const bucket of populatedBuckets) {
    const isItalic =
      bucket.metaItalic ||
      (bucket.measuredSlant !== undefined && bucket.measuredSlant > 0.085);

    const geometricallyBold =
      !bucket.explicitRegularName &&
      baselineStem !== undefined &&
      bucket.measuredStem !== undefined &&
      bucket.measuredStem >= baselineStem * 1.24 &&
      bucket.measuredStem - baselineStem >= 20;

    const isBold = bucket.metaBold || geometricallyBold;

    if (isBold && isItalic) bucket.resolvedStyle = 'boldItalic';
    else if (isBold) bucket.resolvedStyle = 'bold';
    else if (isItalic) bucket.resolvedStyle = 'italic';
    else bucket.resolvedStyle = 'regular';
  }

  // Merge subsets strictly per style variant (ZERO cross-contamination between Bold/Italic/Regular)
  const ALL_VARIANTS: FontStyleVariant[] = ['regular', 'bold', 'italic', 'boldItalic'];
  const mergedByStyle: Record<
    FontStyleVariant,
    Map<string, { glyph: RetrievedGlyph; priority: number }>
  > = {
    regular: new Map(),
    bold: new Map(),
    italic: new Map(),
    boldItalic: new Map(),
  };

  const fontNamesByStyle: Record<FontStyleVariant, Set<string>> = {
    regular: new Set(),
    bold: new Set(),
    italic: new Set(),
    boldItalic: new Set(),
  };

  const stemSamplesByStyle: Record<FontStyleVariant, number[]> = {
    regular: [],
    bold: [],
    italic: [],
    boldItalic: [],
  };

  for (const bucket of populatedBuckets) {
    const style = bucket.resolvedStyle;
    const targetMap = mergedByStyle[style];
    if (bucket.rawName) fontNamesByStyle[style].add(bucket.rawName);
    if (bucket.measuredStem !== undefined) {
      stemSamplesByStyle[style].push(bucket.measuredStem);
    }

    for (const [ch, item] of bucket.glyphs.entries()) {
      const combinedPriority = item.priority + bucket.sourcePriorityBonus;
      const prev = targetMap.get(ch);
      if (!prev || combinedPriority > prev.priority) {
        targetMap.set(ch, {
          priority: combinedPriority,
          glyph: { ...item.glyph, styleVariant: style },
        });
      }
    }
  }

  // Compute normalized font metrics prioritizing Standard Regular subsets (falling back to all)
  const metricBuckets = populatedBuckets.filter((b) => b.resolvedStyle === 'regular');
  const chosenMetricBuckets = metricBuckets.length > 0 ? metricBuckets : populatedBuckets;

  let ascender = 800;
  let descender = -200;
  let capHeight = 700;
  let xHeight = 500;
  let totalAdvance = 0;
  let advanceCount = 0;

  for (const b of chosenMetricBuckets) {
    if (b.ascender !== undefined && b.ascender > ascender && b.ascender <= 1050) {
      ascender = b.ascender;
    }
    if (b.descender !== undefined && b.descender < descender && b.descender >= -360) {
      descender = b.descender;
    }
    if (b.capHeight !== undefined && (b.hasExplicitCapHeight || capHeight === 700)) {
      capHeight = b.capHeight;
    }
    if (b.xHeight !== undefined && (b.hasExplicitXHeight || xHeight === 500)) {
      xHeight = b.xHeight;
    }
    totalAdvance += b.totalAdvance;
    advanceCount += b.advanceCount;
  }

  const avgAdvanceWidth =
    advanceCount > 0 ? Math.round(totalAdvance / advanceCount) : descriptor?.isMonospace ? 600 : 560;

  // Build complete per-style glyph maps across TARGET_CHARSET
  const glyphsByStyle = {} as Record<FontStyleVariant, Record<string, RetrievedGlyph>>;
  const styleStemWidths: Partial<Record<FontStyleVariant, number>> = {};
  const detectedStyles: DetectedFontStyleInfo[] = [];

  for (const variant of ALL_VARIANTS) {
    const mapForStyle = mergedByStyle[variant];
    const fullMap: Record<string, RetrievedGlyph> = {};
    let count = 0;

    for (const ch of TARGET_CHARSET) {
      const existing = mapForStyle.get(ch)?.glyph;
      if (existing) {
        fullMap[ch] = {
          ...existing,
          styleVariant: variant,
          presentInDocumentText: docCharSet.has(ch),
        };
        count++;
      } else {
        fullMap[ch] = {
          char: ch,
          unicode: ch.charCodeAt(0),
          origin: 'missing',
          styleVariant: variant,
          advanceWidth: avgAdvanceWidth,
          commands: [],
          pathString: '',
          presentInDocumentText: docCharSet.has(ch),
        };
      }
    }

    // Preserve any extended extracted PDF glyphs (e.g. é, è, à, ç, ü, ß, €) in the style map
    // so accented letters in the PDF render identically without falling back to a wrong system font.
    for (const [extraChar, entry] of mapForStyle.entries()) {
      if (!TARGET_CHAR_SET.has(extraChar)) {
        fullMap[extraChar] = {
          ...entry.glyph,
          styleVariant: variant,
          presentInDocumentText: docCharSet.has(extraChar),
        };
      }
    }

    glyphsByStyle[variant] = fullMap;

    const medStem = medianOf(stemSamplesByStyle[variant]);
    if (medStem !== undefined) {
      styleStemWidths[variant] = Math.round(medStem);
    }

    if (count > 0 || mapForStyle.size > 0) {
      detectedStyles.push({
        variant,
        label: FONT_STYLE_LABELS[variant],
        glyphCount: mapForStyle.size,
        fontNames: Array.from(fontNamesByStyle[variant]).slice(0, 4),
        stemWidth: styleStemWidths[variant],
      });
    }
  }

  // Estimate target uniform stem width for Standard Regular AI synthesis
  let estimatedRegularStemWidth = 86;
  if (styleStemWidths.regular !== undefined) {
    estimatedRegularStemWidth = Math.max(55, Math.min(125, styleStemWidths.regular));
  } else if (styleStemWidths.italic !== undefined) {
    estimatedRegularStemWidth = Math.max(55, Math.min(125, styleStemWidths.italic));
  } else if (styleStemWidths.bold !== undefined) {
    estimatedRegularStemWidth = Math.max(60, Math.min(110, Math.round(styleStemWidths.bold * 0.68)));
  } else if (styleStemWidths.boldItalic !== undefined) {
    estimatedRegularStemWidth = Math.max(
      60,
      Math.min(110, Math.round(styleStemWidths.boldItalic * 0.68))
    );
  }

  // Prefer Standard Regular whenever the PDF embeds Regular glyphs (strict separation, zero Bold/Italic bleed).
  // When the PDF ONLY embeds a formatted variant (e.g. Bold-only heading font or Italic-only subset),
  // automatically activate that populated variant so extracted glyphs appear immediately instead of 0/92.
  let activeStyle: FontStyleVariant = 'regular';
  if (mergedByStyle.regular.size === 0 && detectedStyles.length > 0) {
    const primaryDetected = [...detectedStyles].sort((a, b) => b.glyphCount - a.glyphCount)[0];
    activeStyle = primaryDetected.variant;
  }

  const glyphs = glyphsByStyle[activeStyle];
  const extractedChars = TARGET_CHARSET.filter((ch) => glyphs[ch]?.origin === 'pdf');
  const missingChars = TARGET_CHARSET.filter((ch) => glyphs[ch]?.origin === 'missing');
  const activeStyleTotalPdf = mergedByStyle[activeStyle].size;
  const activeExtraCount = Math.max(0, activeStyleTotalPdf - extractedChars.length);

  const otherDetectedStyles = detectedStyles.filter((s) => s.variant !== activeStyle);
  const totalAnyStyleCount = detectedStyles.reduce((acc, s) => acc + s.glyphCount, 0);
  const subsetCount = Math.max(1, matchedEmbeddedFontIds.size || populatedBuckets.length);
  const hasEmbeddedVectorFont = totalAnyStyleCount > 0;
  const extraLabel =
    activeExtraCount > 0
      ? ` (+${activeExtraCount} accented/extended)`
      : '';

  let embeddedSourceNote: string;
  if (activeStyle === 'regular' && activeStyleTotalPdf > 0 && otherDetectedStyles.length > 0) {
    const separatedSummary = otherDetectedStyles
      .map((s) => `${s.glyphCount} ${s.label}`)
      .join(', ');
    embeddedSourceNote = `Extracted ${extractedChars.length}${extraLabel} Standard Regular vector glyphs from PDF. Detected and isolated ${separatedSummary} glyph${otherDetectedStyles.length > 1 ? 's' : ''} — all styles install together as a matched multi-weight font family.`;
  } else if (activeStyle === 'regular' && activeStyleTotalPdf > 0) {
    embeddedSourceNote = `Extracted ${extractedChars.length}${extraLabel} authentic Standard Regular vector glyphs directly from ${subsetCount} embedded PDF font subset${subsetCount > 1 ? 's' : ''}.`;
  } else if (activeStyleTotalPdf > 0) {
    const activeLabel = FONT_STYLE_LABELS[activeStyle];
    embeddedSourceNote = `Extracted ${extractedChars.length}${extraLabel} authentic ${activeLabel} vector glyphs directly from PDF (no unformatted Regular subset was embedded). Switch to Standard Regular to derive unformatted outlines, or install to build a matched multi-weight family automatically.`;
  } else if (matchedUnembeddedFont) {
    embeddedSourceNote = `This PDF references "${canonicalFamily}" by name without embedding font glyph outlines (${docCharSet.size} characters used in text). Use AI synthesis below to generate a uniform Standard Regular font.`;
  } else {
    embeddedSourceNote = `No embedded vector outlines were found inside this PDF for "${canonicalFamily}" (${docCharSet.size} characters used in text). Use AI synthesis below to generate a uniform Standard Regular font.`;
  }

  return {
    canonicalFamily,
    rawPdfFonts,
    hasEmbeddedVectorFont,
    embeddedSourceNote,
    metrics: {
      unitsPerEm: 1000,
      ascender: Math.max(650, Math.min(950, ascender)),
      descender: Math.min(-120, Math.max(-350, descender)),
      capHeight: Math.max(550, Math.min(820, capHeight)),
      xHeight: Math.max(380, Math.min(620, xHeight)),
      avgAdvanceWidth,
    },
    descriptor,
    activeStyle,
    detectedStyles,
    glyphsByStyle,
    estimatedRegularStemWidth,
    styleStemWidths,
    glyphs,
    extractedChars,
    missingChars,
    documentTextChars: Array.from(docCharSet).sort(),
  };
}

interface Point2D {
  x: number;
  y: number;
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function signedPolygonArea(poly: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function flattenCommandsToContours(commands: GlyphCommand[]): Point2D[][] {
  const contours: Point2D[][] = [];
  let current: Point2D[] = [];
  let cx = 0;
  let cy = 0;

  const pushPt = (x: number, y: number) => {
    const last = current[current.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) >= 0.8) {
      current.push({ x, y });
    }
  };

  const finalizeContour = () => {
    if (current.length >= 2) {
      const first = current[0];
      const last = current[current.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 0.8) {
        current.pop();
      }
    }
    if (current.length >= 3 && Math.abs(signedPolygonArea(current)) >= 16) {
      contours.push(current);
    }
    current = [];
  };

  for (const cmd of commands) {
    if (cmd.type === 'M') {
      if (current.length >= 3) finalizeContour();
      else current = [];
      cx = cmd.x ?? 0;
      cy = cmd.y ?? 0;
      current.push({ x: cx, y: cy });
    } else if (cmd.type === 'L') {
      cx = cmd.x ?? cx;
      cy = cmd.y ?? cy;
      pushPt(cx, cy);
    } else if (cmd.type === 'Q') {
      const x1 = cmd.x1 ?? cx;
      const y1 = cmd.y1 ?? cy;
      const nx = cmd.x ?? cx;
      const ny = cmd.y ?? cy;
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        pushPt(
          mt * mt * cx + 2 * mt * t * x1 + t * t * nx,
          mt * mt * cy + 2 * mt * t * y1 + t * t * ny
        );
      }
      cx = nx;
      cy = ny;
    } else if (cmd.type === 'C') {
      const x1 = cmd.x1 ?? cx;
      const y1 = cmd.y1 ?? cy;
      const x2 = cmd.x2 ?? cx;
      const y2 = cmd.y2 ?? cy;
      const nx = cmd.x ?? cx;
      const ny = cmd.y ?? cy;
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        pushPt(
          mt * mt * mt * cx +
            3 * mt * mt * t * x1 +
            3 * mt * t * t * x2 +
            t * t * t * nx,
          mt * mt * mt * cy +
            3 * mt * mt * t * y1 +
            3 * mt * t * t * y2 +
            t * t * t * ny
        );
      }
      cx = nx;
      cy = ny;
    } else if (cmd.type === 'Z') {
      finalizeContour();
    }
  }
  if (current.length >= 3) finalizeContour();
  return contours;
}

/**
 * Winding-independent 2D vector contour weight adjustment (emboldening / thinning) in 1000-UPM space.
 * Positive `offsetUnits` expands outer boundaries outward and shrinks inner holes inward (making stems thicker);
 * negative `offsetUnits` does the reverse (making stems thinner).
 */
export function adjustGlyphCommandsWeight(
  commands: GlyphCommand[],
  offsetUnits: number,
  advanceWidth: number
): { commands: GlyphCommand[]; advanceWidth: number } {
  if (!Number.isFinite(offsetUnits) || Math.abs(offsetUnits) < 0.5 || commands.length < 3) {
    return { commands, advanceWidth };
  }

  const clampedOffset = Math.max(-35, Math.min(55, offsetUnits));
  const contours = flattenCommandsToContours(commands);
  if (contours.length === 0) return { commands, advanceWidth };

  const areas = contours.map(signedPolygonArea);
  const bboxes = contours.map((poly) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
  });

  // Determine exact nesting depth of every contour so outer vs inner hole direction is always right
  // regardless of TrueType vs CFF winding convention
  const depths = contours.map((poly, idx) => {
    let depth = 0;
    const probe = poly[0];
    const b = bboxes[idx];
    for (let j = 0; j < contours.length; j++) {
      if (j === idx) continue;
      const ob = bboxes[j];
      if (
        probe.x < ob.minX ||
        probe.x > ob.maxX ||
        probe.y < ob.minY ||
        probe.y > ob.maxY ||
        Math.abs(areas[j]) <= Math.abs(areas[idx])
      ) {
        continue;
      }
      if (b.w <= ob.w + 1 && b.h <= ob.h + 1 && pointInPolygon(probe, contours[j])) {
        depth++;
      }
    }
    return depth;
  });

  const shiftX = clampedOffset > 0 ? Math.round(clampedOffset * 0.45) : 0;
  const outCommands: GlyphCommand[] = [];

  for (let cIdx = 0; cIdx < contours.length; cIdx++) {
    const poly = contours[cIdx];
    const n = poly.length;
    const area = areas[cIdx];
    const isHole = depths[cIdx] % 2 === 1;
    const bb = bboxes[cIdx];

    // Right-hand normal (dy, -dx) points outward for CCW (area > 0) and inward for CW (area < 0)
    const outwardSign = area > 0 ? 1 : -1;
    // Expanding filled ink moves outer boundaries outward (+outwardSign) and holes inward (-outwardSign)
    const inkExpandSign = isHole ? -outwardSign : outwardSign;

    // Prevent small counters/holes or thin strokes from collapsing or inverting
    const isShrinkingThisContour = (isHole && clampedOffset > 0) || (!isHole && clampedOffset < 0);
    const maxSafeMag = isShrinkingThisContour
      ? Math.max(2, Math.min(Math.abs(clampedOffset), Math.min(bb.w, bb.h) * 0.34))
      : Math.abs(clampedOffset);
    const effectiveOffset = Math.sign(clampedOffset) * maxSafeMag;

    // Precompute edge unit normals in ink-expansion direction
    const edgeNormals: Point2D[] = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      edgeNormals.push({
        x: (dy / len) * inkExpandSign,
        y: (-dx / len) * inkExpandSign,
      });
    }

    const displaced: Point2D[] = [];
    for (let i = 0; i < n; i++) {
      const nPrev = edgeNormals[(i - 1 + n) % n];
      const nNext = edgeNormals[i];
      const mx = nPrev.x + nNext.x;
      const my = nPrev.y + nNext.y;
      const mlen = Math.hypot(mx, my);

      let dx = nNext.x * effectiveOffset;
      let dy = nNext.y * effectiveOffset;
      if (mlen > 0.01) {
        const bx = mx / mlen;
        const by = my / mlen;
        const cosHalf = Math.max(0.48, bx * nNext.x + by * nNext.y);
        const miterScale = Math.min(1.9, 1 / cosHalf);
        dx = bx * effectiveOffset * miterScale;
        dy = by * effectiveOffset * miterScale;
      }

      const px = Math.round(poly[i].x + dx + shiftX);
      const py = Math.round(poly[i].y + dy);
      const prevOut = displaced[displaced.length - 1];
      if (!prevOut || Math.hypot(px - prevOut.x, py - prevOut.y) >= 1) {
        displaced.push({ x: px, y: py });
      }
    }

    if (displaced.length < 3) continue;
    // Skip any contour whose area inverted during heavy thinning
    const newArea = signedPolygonArea(displaced);
    if (Math.sign(newArea) !== Math.sign(area) || Math.abs(newArea) < 12) {
      // Fall back to original contour untouched rather than producing an inverted hole
      outCommands.push({ type: 'M', x: Math.round(poly[0].x + shiftX), y: Math.round(poly[0].y) });
      for (let i = 1; i < poly.length; i++) {
        outCommands.push({
          type: 'L',
          x: Math.round(poly[i].x + shiftX),
          y: Math.round(poly[i].y),
        });
      }
      outCommands.push({ type: 'Z' });
      continue;
    }

    outCommands.push({ type: 'M', x: displaced[0].x, y: displaced[0].y });
    for (let i = 1; i < displaced.length; i++) {
      outCommands.push({ type: 'L', x: displaced[i].x, y: displaced[i].y });
    }
    outCommands.push({ type: 'Z' });
  }

  if (outCommands.length < 3) return { commands, advanceWidth };

  const adjustedAdv = Math.max(
    160,
    Math.min(1400, Math.round(advanceWidth + clampedOffset * 1.45))
  );
  return { commands: outCommands, advanceWidth: adjustedAdv };
}

/**
 * Applies a clean typographic italic slant (default 11.3°, tan ≈ 0.20) to glyph commands.
 */
export function obliqueGlyphCommands(commands: GlyphCommand[], slantTan = 0.2): GlyphCommand[] {
  return commands.map((cmd) => {
    if (cmd.type === 'Z') return { type: 'Z' };
    const out: GlyphCommand = { type: cmd.type };
    if (cmd.x !== undefined && cmd.y !== undefined) {
      out.x = Math.round(cmd.x + cmd.y * slantTan);
      out.y = Math.round(cmd.y);
    }
    if (cmd.x1 !== undefined && cmd.y1 !== undefined) {
      out.x1 = Math.round(cmd.x1 + cmd.y1 * slantTan);
      out.y1 = Math.round(cmd.y1);
    }
    if (cmd.x2 !== undefined && cmd.y2 !== undefined) {
      out.x2 = Math.round(cmd.x2 + cmd.y2 * slantTan);
      out.y2 = Math.round(cmd.y2);
    }
    return out;
  });
}

/**
 * Compiles all extracted PDF glyphs + AI-synthesized glyphs (including extended Latin/accented
 * characters extracted from the PDF) into a 100% real, spec-compliant OpenType `.otf` binary
 * ready for browser FontFace rendering, pdf-lib fontkit embedding, and direct `.otf` export.
 */
export function compileHybridOtfFont(
  familyName: string,
  metrics: FontMetricsNormalized,
  glyphMap: Record<string, RetrievedGlyph>,
  styleVariant: FontStyleVariant = 'regular',
  thicknessOffsetUnits = 0
): {
  bytes: Uint8Array;
  fileName: string;
  glyphCount: number;
  cleanFamilyName: string;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
} {
  const cleanFamily = familyName.replace(/[^A-Za-z0-9 \-]/g, '').trim() || 'HybridFont';
  const otGlyphs: opentype.Glyph[] = [];

  // 1. Required .notdef glyph (index 0)
  const notdefPath = new opentype.Path();
  notdefPath.moveTo(80, 0);
  notdefPath.lineTo(80, 680);
  notdefPath.lineTo(480, 680);
  notdefPath.lineTo(480, 0);
  notdefPath.closePath();
  notdefPath.moveTo(140, 60);
  notdefPath.lineTo(420, 60);
  notdefPath.lineTo(420, 620);
  notdefPath.lineTo(140, 620);
  notdefPath.closePath();
  otGlyphs.push(
    new opentype.Glyph({
      name: '.notdef',
      unicode: 0,
      advanceWidth: 560,
      path: notdefPath,
    })
  );

  // 2. Space glyph (unicode 32)
  const spaceWidth = Math.max(
    220,
    Math.round(metrics.avgAdvanceWidth * 0.48 + Math.max(0, thicknessOffsetUnits) * 0.6)
  );
  otGlyphs.push(
    new opentype.Glyph({
      name: 'space',
      unicode: 32,
      advanceWidth: spaceWidth,
      path: new opentype.Path(),
    })
  );

  // 3. Collect all core TARGET_CHARSET chars + any extended PDF characters (e.g. é, è, à, ç, ü, €)
  const orderedChars: string[] = [...TARGET_CHARSET];
  const seenChars = new Set<string>(TARGET_CHARSET);
  const extraChars = Object.keys(glyphMap)
    .filter((ch) => !seenChars.has(ch) && ch.length === 1)
    .sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
  orderedChars.push(...extraChars);

  let compiledCount = 0;
  for (const ch of orderedChars) {
    const entry = glyphMap[ch];
    if (!entry || entry.origin === 'missing' || entry.commands.length < 3) continue;

    const adjusted =
      Math.abs(thicknessOffsetUnits) >= 0.5
        ? adjustGlyphCommandsWeight(entry.commands, thicknessOffsetUnits, entry.advanceWidth)
        : { commands: entry.commands, advanceWidth: entry.advanceWidth };

    const p = new opentype.Path();
    for (const cmd of adjusted.commands) {
      if (cmd.type === 'M') p.moveTo(cmd.x ?? 0, cmd.y ?? 0);
      else if (cmd.type === 'L') p.lineTo(cmd.x ?? 0, cmd.y ?? 0);
      else if (cmd.type === 'Q')
        p.quadraticCurveTo(cmd.x1 ?? 0, cmd.y1 ?? 0, cmd.x ?? 0, cmd.y ?? 0);
      else if (cmd.type === 'C')
        p.bezierCurveTo(
          cmd.x1 ?? 0,
          cmd.y1 ?? 0,
          cmd.x2 ?? 0,
          cmd.y2 ?? 0,
          cmd.x ?? 0,
          cmd.y ?? 0
        );
      else if (cmd.type === 'Z') p.closePath();
    }

    otGlyphs.push(
      new opentype.Glyph({
        name: `u${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
        unicode: ch.charCodeAt(0),
        advanceWidth: Math.max(160, Math.min(1400, Math.round(adjusted.advanceWidth || 560))),
        path: p,
      })
    );
    compiledCount++;
  }

  const styleNameMap: Record<FontStyleVariant, string> = {
    regular: 'Regular',
    bold: 'Bold',
    italic: 'Italic',
    boldItalic: 'Bold Italic',
  };
  const styleSlugMap: Record<FontStyleVariant, string> = {
    regular: 'Regular',
    bold: 'Bold',
    italic: 'Italic',
    boldItalic: 'BoldItalic',
  };
  const isBoldVariant = styleVariant === 'bold' || styleVariant === 'boldItalic';
  const isItalicVariant = styleVariant === 'italic' || styleVariant === 'boldItalic';

  const font = new opentype.Font({
    familyName: cleanFamily,
    styleName: styleNameMap[styleVariant],
    unitsPerEm: 1000,
    ascender: metrics.ascender,
    descender: metrics.descender,
    glyphs: otGlyphs,
  });

  // Set exact OpenType OS/2 weightClass & selection bits so browsers, OS viewers, and pdf-lib
  // recognize Regular (400) vs Bold (700) vs Italic accurately.
  const os2Table = font.tables?.os2 as
    | { usWeightClass?: number; fsSelection?: number }
    | undefined;
  if (os2Table) {
    os2Table.usWeightClass = isBoldVariant ? 700 : 400;
    let sel = 0;
    if (isBoldVariant) sel |= 0x20;
    if (isItalicVariant) sel |= 0x01;
    if (!isBoldVariant && !isItalicVariant) sel |= 0x40;
    os2Table.fsSelection = sel;
  }

  const arrayBuffer = font.toArrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const slug = cleanFamily.replace(/\s+/g, '-') || 'HybridFont';

  return {
    bytes,
    fileName: `${slug}-${styleSlugMap[styleVariant]}-Hybrid.otf`,
    glyphCount: compiledCount,
    cleanFamilyName: cleanFamily,
    fontWeight: isBoldVariant ? 700 : 400,
    fontStyle: isItalicVariant ? 'italic' : 'normal',
  };
}

export interface CompiledHybridFontFace {
  styleVariant: FontStyleVariant;
  familyName: string;
  fileName: string;
  bytes: Uint8Array;
  glyphCount: number;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
}

/**
 * Compiles a complete multi-weight OpenType font family (Regular 400 + Bold 700 + Italic + Bold Italic)
 * from the isolated per-style glyph maps. Authentic PDF Bold/Italic outlines are used wherever extracted;
 * any characters missing in Bold/Italic are automatically synthesized via geometric contour emboldening
 * (calibrated to the PDF's measured Bold-vs-Regular stem delta) or 11° obliquing from Regular.
 */
export function buildHybridFontFamilyArtifacts(params: {
  familyName: string;
  metrics: FontMetricsNormalized;
  glyphMapsByStyle: Partial<Record<FontStyleVariant, Record<string, RetrievedGlyph>>>;
  styleStemWidths: Partial<Record<FontStyleVariant, number>>;
  estimatedRegularStemWidth: number;
  thicknessOffsetUnits?: number;
}): CompiledHybridFontFace[] {
  const {
    familyName,
    metrics,
    glyphMapsByStyle,
    styleStemWidths,
    estimatedRegularStemWidth,
    thicknessOffsetUnits = 0,
  } = params;

  const regularSource = glyphMapsByStyle.regular || {};
  const boldSource = glyphMapsByStyle.bold || {};
  const italicSource = glyphMapsByStyle.italic || {};
  const boldItalicSource = glyphMapsByStyle.boldItalic || {};

  // Auto-calibrate bold contour expansion to match the PDF's real Bold vs Regular stem difference
  const measuredRegStem = styleStemWidths.regular || estimatedRegularStemWidth || 86;
  const measuredBoldStem = styleStemWidths.bold;
  const autoBoldDelta =
    measuredBoldStem !== undefined && measuredBoldStem > measuredRegStem + 14
      ? Math.max(14, Math.min(34, Math.round((measuredBoldStem - measuredRegStem) / 2)))
      : Math.max(18, Math.min(30, Math.round(measuredRegStem * 0.28)));

  const hasUsable = (g: RetrievedGlyph | undefined): g is RetrievedGlyph =>
    Boolean(g && g.origin !== 'missing' && g.commands.length >= 3);

  // Collect union of all available characters across all style maps
  const allChars = new Set<string>(TARGET_CHARSET);
  for (const map of [regularSource, boldSource, italicSource, boldItalicSource]) {
    for (const ch of Object.keys(map)) allChars.add(ch);
  }

  // 1. Build complete Regular map (applying user thickness offset if set)
  const regularBuilt: Record<string, RetrievedGlyph> = {};
  for (const ch of allChars) {
    const reg = regularSource[ch];
    if (hasUsable(reg)) {
      const adj = adjustGlyphCommandsWeight(reg.commands, thicknessOffsetUnits, reg.advanceWidth);
      regularBuilt[ch] = {
        ...reg,
        styleVariant: 'regular',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(boldSource[ch])) {
      // If a PDF char ONLY appeared in Bold, thin it down for Regular so it never falls back
      const b = boldSource[ch];
      const adj = adjustGlyphCommandsWeight(
        b.commands,
        -Math.round(autoBoldDelta * 0.8) + thicknessOffsetUnits,
        b.advanceWidth
      );
      regularBuilt[ch] = {
        ...b,
        styleVariant: 'regular',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(italicSource[ch])) {
      const it = italicSource[ch];
      const upright = obliqueGlyphCommands(it.commands, -0.2);
      const adj = adjustGlyphCommandsWeight(upright, thicknessOffsetUnits, it.advanceWidth);
      regularBuilt[ch] = {
        ...it,
        styleVariant: 'regular',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(boldItalicSource[ch])) {
      const bi = boldItalicSource[ch];
      const upright = obliqueGlyphCommands(bi.commands, -0.2);
      const adj = adjustGlyphCommandsWeight(
        upright,
        -Math.round(autoBoldDelta * 0.8) + thicknessOffsetUnits,
        bi.advanceWidth
      );
      regularBuilt[ch] = {
        ...bi,
        styleVariant: 'regular',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    }
  }

  // 2. Build complete Bold map: authentic PDF/AI Bold glyphs first, auto-emboldened Regular for the rest
  const boldBuilt: Record<string, RetrievedGlyph> = {};
  for (const ch of allChars) {
    const b = boldSource[ch];
    if (hasUsable(b)) {
      const adj = adjustGlyphCommandsWeight(b.commands, thicknessOffsetUnits, b.advanceWidth);
      boldBuilt[ch] = {
        ...b,
        styleVariant: 'bold',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(regularBuilt[ch])) {
      const r = regularBuilt[ch];
      const adj = adjustGlyphCommandsWeight(r.commands, autoBoldDelta, r.advanceWidth);
      boldBuilt[ch] = {
        ...r,
        styleVariant: 'bold',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    }
  }

  // 3. Build complete Italic map: authentic PDF/AI Italic glyphs first, auto-obliqued Regular for the rest
  const italicBuilt: Record<string, RetrievedGlyph> = {};
  for (const ch of allChars) {
    const it = italicSource[ch];
    if (hasUsable(it)) {
      const adj = adjustGlyphCommandsWeight(it.commands, thicknessOffsetUnits, it.advanceWidth);
      italicBuilt[ch] = {
        ...it,
        styleVariant: 'italic',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(regularBuilt[ch])) {
      const r = regularBuilt[ch];
      italicBuilt[ch] = {
        ...r,
        styleVariant: 'italic',
        commands: obliqueGlyphCommands(r.commands, 0.2),
      };
    }
  }

  // 4. Build complete Bold Italic map
  const boldItalicBuilt: Record<string, RetrievedGlyph> = {};
  for (const ch of allChars) {
    const bi = boldItalicSource[ch];
    if (hasUsable(bi)) {
      const adj = adjustGlyphCommandsWeight(bi.commands, thicknessOffsetUnits, bi.advanceWidth);
      boldItalicBuilt[ch] = {
        ...bi,
        styleVariant: 'boldItalic',
        commands: adj.commands,
        advanceWidth: adj.advanceWidth,
      };
    } else if (hasUsable(boldBuilt[ch])) {
      const b = boldBuilt[ch];
      boldItalicBuilt[ch] = {
        ...b,
        styleVariant: 'boldItalic',
        commands: obliqueGlyphCommands(b.commands, 0.2),
      };
    }
  }

  const specs: Array<{ variant: FontStyleVariant; map: Record<string, RetrievedGlyph> }> = [
    { variant: 'regular', map: regularBuilt },
    { variant: 'bold', map: boldBuilt },
    { variant: 'italic', map: italicBuilt },
    { variant: 'boldItalic', map: boldItalicBuilt },
  ];

  const faces: CompiledHybridFontFace[] = [];
  for (const spec of specs) {
    const compiled = compileHybridOtfFont(familyName, metrics, spec.map, spec.variant, 0);
    if (compiled.glyphCount > 0) {
      faces.push({
        styleVariant: spec.variant,
        familyName: compiled.cleanFamilyName,
        fileName: compiled.fileName,
        bytes: compiled.bytes,
        glyphCount: compiled.glyphCount,
        fontWeight: compiled.fontWeight,
        fontStyle: compiled.fontStyle,
      });
    }
  }

  return faces;
}

export function triggerOtfDownload(bytes: Uint8Array, fileName: string): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: 'font/otf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.otf') ? fileName : `${fileName}.otf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Inspects stored CustomFontAsset binaries (.otf / .ttf) — including previously retrieved
 * Hybrid Fonts — using opentype.js and hydrates them into a complete HybridRetrievalResult
 * with all glyphs, per-style variants, metrics, stem widths, and provenance metadata so they
 * remain fully viewable, testable, and downloadable anytime in the Fonts workspace.
 */
export function inspectStoredCustomFontAssets(
  familyName: string,
  assets: CustomFontAsset[]
): HybridRetrievalResult {
  const emptyStyleMap = (variant: FontStyleVariant): Record<string, RetrievedGlyph> => {
    const map: Record<string, RetrievedGlyph> = {};
    for (const ch of TARGET_CHARSET) {
      map[ch] = {
        char: ch,
        unicode: ch.charCodeAt(0),
        origin: 'missing',
        styleVariant: variant,
        advanceWidth: 560,
        commands: [],
        pathString: '',
        presentInDocumentText: false,
      };
    }
    return map;
  };

  const glyphsByStyle: Record<FontStyleVariant, Record<string, RetrievedGlyph>> = {
    regular: emptyStyleMap('regular'),
    bold: emptyStyleMap('bold'),
    italic: emptyStyleMap('italic'),
    boldItalic: emptyStyleMap('boldItalic'),
  };

  const styleNamesMap: Record<FontStyleVariant, Set<string>> = {
    regular: new Set(),
    bold: new Set(),
    italic: new Set(),
    boldItalic: new Set(),
  };

  const styleStemSamples: Record<FontStyleVariant, number[]> = {
    regular: [],
    bold: [],
    italic: [],
    boldItalic: [],
  };

  let metricsAscender = 800;
  let metricsDescender = -200;
  let metricsCapHeight = 700;
  let metricsXHeight = 520;
  let hasRegularMetrics = false;
  let totalAdv = 0;
  let totalAdvCount = 0;

  let persistedSourceNote: string | undefined;
  let persistedEstimatedStem: number | undefined;
  const rawPdfFontsSet = new Set<string>();

  for (const asset of assets) {
    if (asset.hybridMetadata?.sourceNote && !persistedSourceNote) {
      persistedSourceNote = asset.hybridMetadata.sourceNote;
    }
    if (asset.hybridMetadata?.estimatedRegularStemWidth && !persistedEstimatedStem) {
      persistedEstimatedStem = asset.hybridMetadata.estimatedRegularStemWidth;
    }
    if (asset.hybridMetadata?.rawPdfFonts) {
      for (const rf of asset.hybridMetadata.rawPdfFonts) rawPdfFontsSet.add(rf);
    }

    let otFont: opentype.Font | null = null;
    try {
      const ab = asset.bytes.buffer.slice(
        asset.bytes.byteOffset,
        asset.bytes.byteOffset + asset.bytes.byteLength
      );
      otFont = opentype.parse(ab);
    } catch {
      continue;
    }

    const otFlags = detectOpenTypeStyleFlags(otFont);
    const nameHint = `${asset.fileName} ${asset.familyName}`;
    const isBold =
      (asset.fontWeight !== undefined && asset.fontWeight >= 600) ||
      (asset.fontWeight === undefined && (otFlags.bold || BOLD_NAME_RE.test(nameHint)));
    const isItalic =
      asset.fontStyle === 'italic' ||
      (asset.fontStyle === undefined && (otFlags.italic || ITALIC_NAME_RE.test(nameHint)));

    const variant: FontStyleVariant =
      isBold && isItalic ? 'boldItalic' : isBold ? 'bold' : isItalic ? 'italic' : 'regular';

    styleNamesMap[variant].add(asset.fileName);

    const upm = otFont.unitsPerEm || 1000;
    const scale = 1000 / upm;

    if (!hasRegularMetrics || variant === 'regular') {
      if (otFont.ascender) metricsAscender = Math.round(otFont.ascender * scale);
      if (otFont.descender) metricsDescender = Math.round(otFont.descender * scale);
      const os2 = otFont.tables?.os2 as { sCapHeight?: number; sxHeight?: number } | undefined;
      if (os2?.sCapHeight) metricsCapHeight = Math.round(os2.sCapHeight * scale);
      if (os2?.sxHeight) metricsXHeight = Math.round(os2.sxHeight * scale);
      if (variant === 'regular') hasRegularMetrics = true;
    }

    const savedOrigins = asset.hybridMetadata?.glyphOrigins;
    const targetMap = glyphsByStyle[variant];

    for (let gid = 1; gid < otFont.glyphs.length; gid++) {
      const g = otFont.glyphs.get(gid);
      if (!g) continue;
      let ch: string | null = null;
      if (g.unicode) {
        const candidate = String.fromCharCode(g.unicode);
        if (isSupportedExtractableChar(candidate)) ch = candidate;
      }
      if (!ch) {
        ch = glyphNameToChar(g.name);
      }
      if (!ch || !isSupportedExtractableChar(ch)) continue;

      const commands = scaleOpenTypeCommands(g, scale);
      if (commands.length < 3) continue;
      const bbox = computeCommandsBBox(commands);
      if (!bbox || (bbox.maxX - bbox.minX < 2 && bbox.maxY - bbox.minY < 2)) continue;

      const rawAdv = g.advanceWidth
        ? Math.round(g.advanceWidth * scale)
        : Math.max(220, Math.round(bbox.maxX + Math.max(40, bbox.minX)));
      const adv = Math.max(160, Math.min(1300, rawAdv));

      if (variant === 'regular') {
        totalAdv += adv;
        totalAdvCount++;
        if (ch === 'H' && bbox.maxY > 0) metricsCapHeight = Math.round(bbox.maxY);
        if (ch === 'x' && bbox.maxY > 0) metricsXHeight = Math.round(bbox.maxY);
      }

      const origin: GlyphOrigin = savedOrigins?.[ch] === 'ai' ? 'ai' : 'pdf';
      targetMap[ch] = {
        char: ch,
        unicode: ch.charCodeAt(0),
        origin,
        styleVariant: variant,
        advanceWidth: adv,
        commands,
        pathString: commandsToPathString(commands),
        presentInDocumentText: origin === 'pdf',
      };

      if (STEM_PROBE_CHARS.has(ch)) {
        const measured = measureGlyphStemAndSlant(commands);
        if (measured?.stemWidth) {
          styleStemSamples[variant].push(measured.stemWidth);
        }
      }
    }
  }

  const styleStemWidths: Partial<Record<FontStyleVariant, number>> = {};
  const detectedStyles: DetectedFontStyleInfo[] = [];

  for (const variant of ['regular', 'bold', 'italic', 'boldItalic'] as FontStyleVariant[]) {
    const map = glyphsByStyle[variant];
    const count = Object.values(map).filter(
      (g) => g.origin !== 'missing' && g.commands.length >= 3
    ).length;
    const medStem = medianOf(styleStemSamples[variant]);
    if (medStem !== undefined) {
      styleStemWidths[variant] = Math.round(medStem);
    }
    if (count > 0) {
      detectedStyles.push({
        variant,
        label: FONT_STYLE_LABELS[variant],
        glyphCount: count,
        fontNames: Array.from(styleNamesMap[variant]),
        stemWidth: styleStemWidths[variant],
      });
    }
  }

  const activeStyle: FontStyleVariant = detectedStyles.some((s) => s.variant === 'regular')
    ? 'regular'
    : detectedStyles[0]?.variant || 'regular';

  const activeMap = glyphsByStyle[activeStyle];
  const extractedChars: string[] = [];
  const missingChars: string[] = [];
  for (const ch of TARGET_CHARSET) {
    const g = activeMap[ch];
    if (g && g.origin !== 'missing' && g.commands.length >= 3) {
      extractedChars.push(ch);
    } else {
      missingChars.push(ch);
    }
  }

  const estimatedRegularStemWidth =
    styleStemWidths.regular || persistedEstimatedStem || 86;

  const totalBytes = assets.reduce((sum, a) => sum + (a.bytes?.byteLength || 0), 0);
  const totalKb = Math.max(1, Math.round(totalBytes / 1024));
  const isHybrid = assets.some(
    (a) => a.hybridMetadata?.isHybrid || a.fileName.endsWith('-Hybrid.otf')
  );

  const fallbackNote = isHybrid
    ? `Saved Hybrid Font family · ${assets.length} style${assets.length === 1 ? '' : 's'} (${totalKb} KB) stored locally in Folio.`
    : `Uploaded Studio Font · ${assets.length} file${assets.length === 1 ? '' : 's'} (${totalKb} KB) stored locally in Folio.`;

  return {
    canonicalFamily: familyName,
    rawPdfFonts: rawPdfFontsSet.size > 0 ? Array.from(rawPdfFontsSet) : assets.map((a) => a.fileName),
    hasEmbeddedVectorFont: extractedChars.length > 0,
    embeddedSourceNote: persistedSourceNote || fallbackNote,
    metrics: {
      unitsPerEm: 1000,
      ascender: metricsAscender,
      descender: metricsDescender,
      capHeight: metricsCapHeight,
      xHeight: metricsXHeight,
      avgAdvanceWidth: totalAdvCount > 0 ? Math.round(totalAdv / totalAdvCount) : 540,
    },
    activeStyle,
    detectedStyles,
    glyphsByStyle,
    estimatedRegularStemWidth,
    styleStemWidths,
    glyphs: glyphsByStyle.regular,
    extractedChars,
    missingChars,
    documentTextChars: extractedChars,
  };
}

/**
 * Generates a real 1-page PDF containing a custom embedded subset OpenType font
 * ('MeridianBrand') with ~39 real vector glyphs embedded inside the PDF binary
 * and ~53 characters genuinely missing — ideal for testing Hybrid Font Retrieval
 * + AI Missing-Glyph Synthesis + OTF Export right out of the box.
 */
export async function generateCustomFontDemoPdfBytes(): Promise<Uint8Array> {
  const subsetPaths: Record<string, { w: number; d: string }> = {
    M: {
      w: 780,
      d: 'M70 0 L70 700 L175 700 L390 250 L605 700 L710 700 L710 0 L615 0 L615 510 L425 120 L355 120 L165 510 L165 0 Z',
    },
    E: {
      w: 580,
      d: 'M80 0 L80 700 L520 700 L520 612 L180 612 L180 400 L470 400 L470 315 L180 315 L180 88 L525 88 L525 0 Z',
    },
    R: {
      w: 620,
      d: 'M80 0 L80 700 L345 700 C490 700 565 625 565 500 C565 405 515 335 425 310 L575 0 L465 0 L330 295 L180 295 L180 0 Z M180 380 L335 380 C425 380 465 422 465 500 C465 578 425 615 335 615 L180 615 Z',
    },
    I: { w: 260, d: 'M80 0 L80 700 L180 700 L180 0 Z' },
    D: {
      w: 660,
      d: 'M80 0 L80 700 L315 700 C510 700 610 570 610 350 C610 130 510 0 315 0 Z M180 88 L310 88 C445 88 508 180 508 350 C508 520 445 612 310 612 L180 612 Z',
    },
    A: {
      w: 640,
      d: 'M40 0 L270 700 L370 700 L600 0 L495 0 L440 175 L200 175 L145 0 Z M228 260 L412 260 L320 565 Z',
    },
    N: {
      w: 660,
      d: 'M80 0 L80 700 L180 700 L485 180 L485 700 L580 700 L580 0 L485 0 L175 520 L175 0 Z',
    },
    S: {
      w: 580,
      d: 'M295 -12 C160 -12 72 60 65 180 L162 180 C168 110 218 72 298 72 C378 72 428 112 428 175 C428 242 385 268 275 302 C145 342 82 400 82 515 C82 630 170 712 298 712 C425 712 505 640 512 530 L415 530 C408 592 365 628 295 628 C225 628 180 590 180 525 C180 465 220 432 325 398 C458 355 528 298 528 182 C528 60 438 -12 295 -12 Z',
    },
    T: {
      w: 560,
      d: 'M40 612 L40 700 L520 700 L520 612 L330 612 L330 0 L230 0 L230 612 Z',
    },
    U: {
      w: 650,
      d: 'M80 700 L180 700 L180 245 C180 130 235 76 325 76 C415 76 470 130 470 245 L470 700 L570 700 L570 240 C570 75 475 -12 325 -12 C175 -12 80 75 80 240 Z',
    },
    O: {
      w: 700,
      d: 'M350 -12 C168 -12 58 128 58 350 C58 572 168 712 350 712 C532 712 642 572 642 350 C642 128 532 -12 350 -12 Z M350 76 C472 76 540 182 540 350 C540 518 472 624 350 624 C228 624 160 518 160 350 C160 182 228 76 350 76 Z',
    },
    B: {
      w: 610,
      d: 'M80 0 L80 700 L345 700 C478 700 548 635 548 522 C548 442 505 388 438 368 C518 345 568 282 568 192 C568 72 488 0 355 0 Z M180 402 L330 402 C412 402 452 442 452 512 C452 582 412 615 330 615 L180 615 Z M180 85 L342 85 C428 85 470 125 470 198 C470 272 428 318 342 318 L180 318 Z',
    },
    C: {
      w: 630,
      d: 'M365 -12 C175 -12 60 130 60 350 C60 570 175 712 365 712 C495 712 582 640 602 515 L502 515 C488 588 438 625 365 625 C235 625 162 518 162 350 C162 182 235 75 365 75 C442 75 492 115 505 190 L605 190 C585 62 498 -12 365 -12 Z',
    },
    G: {
      w: 670,
      d: 'M365 -12 C175 -12 60 130 60 350 C60 570 175 712 365 712 C498 712 585 642 608 525 L508 525 C490 592 440 625 365 625 C235 625 162 518 162 350 C162 182 235 75 365 75 C468 75 522 142 528 265 L355 265 L355 348 L620 348 L620 0 L540 0 L528 88 C490 22 435 -12 365 -12 Z',
    },
    L: { w: 510, d: 'M80 0 L80 700 L180 700 L180 88 L475 88 L475 0 Z' },
    H: {
      w: 660,
      d: 'M80 0 L80 700 L180 700 L180 400 L480 400 L480 700 L580 700 L580 0 L480 0 L480 312 L180 312 L180 0 Z',
    },
    a: {
      w: 520,
      d: 'M245 -12 C130 -12 62 55 62 152 C62 252 135 305 265 318 L362 328 L362 358 C362 418 325 452 258 452 C198 452 162 425 152 375 L68 375 C78 468 150 526 262 526 C382 526 452 465 452 352 L452 0 L368 0 L364 68 C332 18 292 -12 245 -12 Z M262 62 C322 62 362 108 362 182 L362 255 L278 246 C192 236 155 206 155 152 C155 95 198 62 262 62 Z',
    },
    e: {
      w: 530,
      d: 'M278 -12 C135 -12 52 95 52 256 C52 420 138 526 272 526 C408 526 488 428 488 262 L488 228 L145 228 C152 122 202 64 282 64 C342 64 382 92 398 140 L485 140 C465 42 388 -12 278 -12 Z M148 302 L396 302 C390 398 345 452 272 452 C202 452 156 398 148 302 Z',
    },
    r: {
      w: 360,
      d: 'M78 0 L78 514 L165 514 L168 430 C192 492 238 524 298 524 C318 524 335 520 345 515 L345 425 C330 432 312 435 292 435 C215 435 168 380 168 278 L168 0 Z',
    },
    i: {
      w: 240,
      d: 'M75 0 L75 514 L165 514 L165 0 Z M72 605 L72 700 L168 700 L168 605 Z',
    },
    d: {
      w: 560,
      d: 'M255 -12 C125 -12 52 95 52 256 C52 418 125 526 255 526 C322 526 372 494 398 442 L398 700 L488 700 L488 0 L402 0 L398 72 C370 20 322 -12 255 -12 Z M272 66 C348 66 398 142 398 256 C398 370 348 448 272 448 C195 448 145 372 145 256 C145 140 195 66 272 66 Z',
    },
    n: {
      w: 540,
      d: 'M78 0 L78 514 L165 514 L168 442 C198 498 248 526 318 526 C418 526 472 460 472 345 L472 0 L382 0 L382 325 C382 405 348 448 288 448 C215 448 168 398 168 312 L168 0 Z',
    },
    s: {
      w: 460,
      d: 'M235 -12 C125 -12 55 48 52 142 L138 142 C142 90 180 62 238 62 C298 62 335 88 335 135 C335 182 298 198 212 218 C110 242 62 288 62 375 C62 465 132 526 238 526 C342 526 408 468 412 380 L328 380 C322 428 288 454 235 454 C182 454 148 428 148 382 C148 340 182 320 265 300 C370 275 422 232 422 142 C422 48 348 -12 235 -12 Z',
    },
    t: {
      w: 360,
      d: 'M122 125 L122 438 L42 438 L42 514 L122 514 L122 650 L212 650 L212 514 L322 514 L322 438 L212 438 L212 135 C212 88 235 72 275 72 L325 72 L325 0 L255 0 C165 0 122 42 122 125 Z',
    },
    u: {
      w: 540,
      d: 'M72 514 L162 514 L162 192 C162 112 198 68 258 68 C330 68 378 118 378 205 L378 514 L468 514 L468 0 L382 0 L378 72 C348 18 298 -12 228 -12 C128 -12 72 55 72 172 Z',
    },
    o: {
      w: 550,
      d: 'M275 -12 C132 -12 52 95 52 256 C52 418 132 526 275 526 C418 526 498 418 498 256 C498 95 418 -12 275 -12 Z M275 66 C362 66 405 142 405 256 C405 370 362 448 275 448 C188 448 145 370 145 256 C145 142 188 66 275 66 Z',
    },
    g: {
      w: 550,
      d: 'M268 -205 C160 -205 92 -152 80 -68 L168 -68 C178 -112 215 -135 272 -135 C352 -135 395 -90 395 -8 L395 68 C365 18 318 -12 252 -12 C125 -12 52 95 52 256 C52 418 125 526 252 526 C320 526 368 494 398 442 L402 514 L485 514 L485 -8 C485 -140 402 -205 268 -205 Z M272 66 C348 66 395 142 395 256 C395 370 348 448 272 448 C195 448 145 370 145 256 C145 142 195 66 272 66 Z',
    },
    l: { w: 240, d: 'M75 0 L75 700 L165 700 L165 0 Z' },
    c: {
      w: 500,
      d: 'M278 -12 C135 -12 52 95 52 256 C52 418 135 526 278 526 C392 526 462 462 478 355 L392 355 C378 418 338 450 278 450 C192 450 145 372 145 256 C145 140 192 64 278 64 C342 64 382 98 395 162 L480 162 C465 52 392 -12 278 -12 Z',
    },
    m: {
      w: 790,
      d: 'M72 0 L72 514 L158 514 L162 442 C188 498 232 526 292 526 C355 526 402 492 422 435 C450 495 498 526 562 526 C652 526 708 460 708 345 L708 0 L618 0 L618 325 C618 405 588 448 532 448 C472 448 432 400 432 312 L432 0 L345 0 L345 325 C345 405 315 448 260 448 C200 448 162 400 162 312 L162 0 Z',
    },
    p: {
      w: 560,
      d: 'M78 -195 L78 514 L165 514 L168 442 C198 495 245 526 312 526 C440 526 512 418 512 256 C512 95 440 -12 312 -12 C245 -12 198 18 168 72 L168 -195 Z M292 66 C368 66 418 142 418 256 C418 370 368 448 292 448 C215 448 168 370 168 256 C168 142 215 66 292 66 Z',
    },
    h: {
      w: 540,
      d: 'M78 0 L78 700 L168 700 L168 442 C198 498 248 526 318 526 C418 526 472 460 472 345 L472 0 L382 0 L382 325 C382 405 348 448 288 448 C215 448 168 398 168 312 L168 0 Z',
    },
    y: {
      w: 520,
      d: 'M42 514 L138 514 L262 128 L382 514 L475 514 L295 -38 C262 -140 218 -195 128 -195 L88 -195 L88 -118 L122 -118 C172 -118 195 -92 215 -32 L222 -5 Z',
    },
    f: {
      w: 350,
      d: 'M122 0 L122 438 L42 438 L42 514 L122 514 L122 565 C122 658 175 712 268 712 L328 712 L328 635 L278 635 C232 635 212 612 212 560 L212 514 L322 514 L322 438 L212 438 L212 0 Z',
    },
    '2': {
      w: 560,
      d: 'M65 0 L65 82 L325 322 C398 388 425 432 425 492 C425 568 375 618 292 618 C212 618 165 568 158 492 L65 492 C72 622 162 708 295 708 C432 708 522 622 522 495 C522 412 482 350 385 262 L195 88 L522 88 L522 0 Z',
    },
    '0': {
      w: 590,
      d: 'M295 -12 C138 -12 62 122 62 348 C62 574 138 708 295 708 C452 708 528 574 528 348 C528 122 452 -12 295 -12 Z M295 75 C392 75 432 175 432 348 C432 522 392 622 295 622 C198 622 158 522 158 348 C158 175 198 75 295 75 Z',
    },
    '6': {
      w: 580,
      d: 'M312 -12 C152 -12 65 112 65 328 C65 562 165 708 325 708 C435 708 505 642 520 538 L428 538 C415 595 378 625 322 625 C218 625 165 528 160 368 C195 422 252 452 325 452 C448 452 528 362 528 222 C528 80 438 -12 312 -12 Z M308 72 C388 72 435 132 435 222 C435 312 388 370 308 370 C228 370 175 312 175 222 C175 132 228 72 308 72 Z',
    },
    '.': { w: 240, d: 'M72 0 L72 105 L172 105 L172 0 Z' },
    '-': { w: 380, d: 'M65 245 L65 330 L315 330 L315 245 Z' },
  };

  const glyphRecords: Record<string, RetrievedGlyph> = {};
  for (const [ch, def] of Object.entries(subsetPaths)) {
    const cmds = parseFontPathString(def.d);
    glyphRecords[ch] = {
      char: ch,
      unicode: ch.charCodeAt(0),
      origin: 'pdf',
      advanceWidth: def.w,
      commands: cmds,
      pathString: def.d,
      presentInDocumentText: true,
    };
  }

  const compiled = compileHybridOtfFont(
    'MeridianBrand',
    {
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      capHeight: 700,
      xHeight: 520,
      avgAdvanceWidth: 540,
    },
    glyphRecords
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const embeddedBrandFont = await pdfDoc.embedFont(compiled.bytes, { subset: false });

  const page = pdfDoc.addPage([612, 792]);
  page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: 0, y: 690, width: 612, height: 102, color: rgb(0.08, 0.13, 0.24) });

  page.drawText('MERIDIAN STUDIO', {
    x: 54,
    y: 744,
    size: 26,
    font: embeddedBrandFont,
    color: rgb(1, 1, 1),
  });
  page.drawText('BRAND GUIDELINES 2026', {
    x: 54,
    y: 714,
    size: 11,
    font: embeddedBrandFont,
    color: rgb(0.75, 0.84, 0.98),
  });

  page.drawText('Custom Editorial Typography', {
    x: 54,
    y: 635,
    size: 20,
    font: embeddedBrandFont,
    color: rgb(0.07, 0.09, 0.15),
  });

  page.drawText('Meridian is a custom geometric font embedded inside this document.', {
    x: 54,
    y: 594,
    size: 12.5,
    font: embeddedBrandFont,
    color: rgb(0.22, 0.25, 0.32),
  });
  page.drawText(
    'Only letters used on this sheet exist in the file - other letters and signs are missing.',
    {
      x: 54,
      y: 572,
      size: 12.5,
      font: embeddedBrandFont,
      color: rgb(0.22, 0.25, 0.32),
    }
  );

  page.drawText('CORE DESIGN STANDARDS', {
    x: 54,
    y: 520,
    size: 13,
    font: embeddedBrandFont,
    color: rgb(0.11, 0.31, 0.85),
  });
  page.drawText('- Clean geometric outlines for modern editorial systems.', {
    x: 54,
    y: 492,
    size: 12,
    font: embeddedBrandFont,
    color: rgb(0.18, 0.21, 0.28),
  });
  page.drawText('- Consistent cap height and balanced forms across headings.', {
    x: 54,
    y: 468,
    size: 12,
    font: embeddedBrandFont,
    color: rgb(0.18, 0.21, 0.28),
  });
  page.drawText('- Retrieve existing letters and generate missing signs.', {
    x: 54,
    y: 444,
    size: 12,
    font: embeddedBrandFont,
    color: rgb(0.18, 0.21, 0.28),
  });

  return pdfDoc.save();
}
