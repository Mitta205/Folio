import {
  CustomFontAsset,
  FontAuditEntry,
  FontResolutionStatus,
  PdfFontFamily,
  StudioDocument,
  TextBlock,
  fontFamilyToCss,
} from '../types/pdf';

/**
 * Curated open-source Google Fonts that Folio can load dynamically in-browser
 * whenever a PDF references them directly.
 */
const DIRECT_GOOGLE_FONTS: Record<string, string> = {
  roboto: 'Roboto',
  'open sans': 'Open Sans',
  lato: 'Lato',
  montserrat: 'Montserrat',
  inter: 'Inter',
  poppins: 'Poppins',
  'source sans pro': 'Source Sans 3',
  'source sans 3': 'Source Sans 3',
  'source serif pro': 'Source Serif 4',
  'source serif 4': 'Source Serif 4',
  'source code pro': 'Source Code Pro',
  merriweather: 'Merriweather',
  lora: 'Lora',
  'playfair display': 'Playfair Display',
  'eb garamond': 'EB Garamond',
  'pt sans': 'PT Sans',
  'pt serif': 'PT Serif',
  'libre baskerville': 'Libre Baskerville',
  'fira sans': 'Fira Sans',
  'fira code': 'Fira Code',
  'jetbrains mono': 'JetBrains Mono',
  'ibm plex sans': 'IBM Plex Sans',
  'ibm plex serif': 'IBM Plex Serif',
  'ibm plex mono': 'IBM Plex Mono',
  nunito: 'Nunito',
  raleway: 'Raleway',
  oswald: 'Oswald',
  'work sans': 'Work Sans',
  'dm sans': 'DM Sans',
  'plus jakarta sans': 'Plus Jakarta Sans',
  'crimson pro': 'Crimson Pro',
  'crimson text': 'Crimson Text',
  bitter: 'Bitter',
  rubik: 'Rubik',
  ubuntu: 'Ubuntu',
  'noto sans': 'Noto Sans',
  'noto serif': 'Noto Serif',
  'space grotesk': 'Space Grotesk',
  manrope: 'Manrope',
  outfit: 'Outfit',
  barlow: 'Barlow',
  mulish: 'Mulish',
  archivo: 'Archivo',
  karla: 'Karla',
  arimo: 'Arimo',
  tinos: 'Tinos',
  cousine: 'Cousine',
  carlito: 'Carlito',
  caladea: 'Caladea',
};

/**
 * Metric-compatible open-source web alternatives for common proprietary/desktop PDF fonts.
 */
const METRIC_EQUIVALENTS: Record<string, { googleFont: string; note: string }> = {
  calibri: { googleFont: 'Carlito', note: 'Metric-matched with Carlito' },
  cambria: { googleFont: 'Caladea', note: 'Metric-matched with Caladea' },
  arial: { googleFont: 'Arimo', note: 'Metric-matched with Arimo' },
  'times new roman': { googleFont: 'Tinos', note: 'Metric-matched with Tinos' },
  'courier new': { googleFont: 'Cousine', note: 'Metric-matched with Cousine' },
  garamond: { googleFont: 'EB Garamond', note: 'Visual match via EB Garamond' },
  'adobe garamond': { googleFont: 'EB Garamond', note: 'Visual match via EB Garamond' },
  'minion pro': { googleFont: 'Crimson Pro', note: 'Visual match via Crimson Pro' },
  'myriad pro': { googleFont: 'Source Sans 3', note: 'Visual match via Source Sans 3' },
  'proxima nova': { googleFont: 'Montserrat', note: 'Closest match via Montserrat' },
  futura: { googleFont: 'Outfit', note: 'Geometric match via Outfit' },
  avenir: { googleFont: 'Nunito', note: 'Geometric match via Nunito' },
  'avenir next': { googleFont: 'Nunito', note: 'Geometric match via Nunito' },
  gotham: { googleFont: 'Montserrat', note: 'Geometric match via Montserrat' },
  'helvetica neue': { googleFont: 'Arimo', note: 'Metric match via Arimo' },
  frutiger: { googleFont: 'Source Sans 3', note: 'Humanist match via Source Sans 3' },
  'gill sans': { googleFont: 'Lato', note: 'Humanist match via Lato' },
  optima: { googleFont: 'DM Sans', note: 'Clean fallback via DM Sans' },
  palatino: { googleFont: 'Crimson Pro', note: 'Editorial serif match via Crimson Pro' },
  baskerville: { googleFont: 'Libre Baskerville', note: 'Visual match via Libre Baskerville' },
  georgia: { googleFont: 'Lora', note: 'Editorial match via Lora' },
  consolas: { googleFont: 'IBM Plex Mono', note: 'Monospace match via IBM Plex Mono' },
  menlo: { googleFont: 'IBM Plex Mono', note: 'Monospace match via IBM Plex Mono' },
};

const PDF_STANDARD_FAMILIES: Record<string, { canonical: string; category: PdfFontFamily }> = {
  helvetica: { canonical: 'Helvetica', category: 'sans' },
  times: { canonical: 'Times Roman', category: 'serif' },
  'times roman': { canonical: 'Times Roman', category: 'serif' },
  courier: { canonical: 'Courier', category: 'mono' },
};

const POSTSCRIPT_ALIASES: Record<string, string> = {
  timesnewromanpsmt: 'Times New Roman',
  timesnewromanps: 'Times New Roman',
  timesnewroman: 'Times New Roman',
  timesroman: 'Times Roman',
  arialmt: 'Arial',
  arialunicode: 'Arial',
  couriernewpsmt: 'Courier New',
  couriernew: 'Courier New',
  helveticaneue: 'Helvetica Neue',
  minionpro: 'Minion Pro',
  myriadpro: 'Myriad Pro',
  proximanova: 'Proxima Nova',
  avenirnext: 'Avenir Next',
  segoeui: 'Segoe UI',
  opensans: 'Open Sans',
  sourcesanspro: 'Source Sans Pro',
  sourcesans3: 'Source Sans 3',
  sourceserifpro: 'Source Serif Pro',
  ebgaramond: 'EB Garamond',
  adobegaramondpro: 'Adobe Garamond',
  playfairdisplay: 'Playfair Display',
  ibmplexsans: 'IBM Plex Sans',
  ibmplexserif: 'IBM Plex Serif',
  ibmplexmono: 'IBM Plex Mono',
  jetbrainsmono: 'JetBrains Mono',
  plusjakartasans: 'Plus Jakarta Sans',
  dmsans: 'DM Sans',
  worksans: 'Work Sans',
  librebaskerville: 'Libre Baskerville',
  notosans: 'Noto Sans',
  notoserif: 'Noto Serif',
  ptsans: 'PT Sans',
  ptserif: 'PT Serif',
  firasans: 'Fira Sans',
  firacode: 'Fira Code',
  gillsans: 'Gill Sans',
  palatinolinotype: 'Palatino',
};

const loadedGoogleFonts = new Set<string>();
const registeredCustomFontIds = new Set<string>();
const systemFontCheckCache = new Map<string, boolean>();

export interface ParsedPdfFont {
  rawName: string;
  canonicalFamily: string;
  fallbackCategory: PdfFontFamily;
  bold: boolean;
  italic: boolean;
  isPdfStandard: boolean;
}

export function inferCategoryFromName(name: string): PdfFontFamily {
  const lower = name.toLowerCase();
  if (
    lower.includes('courier') ||
    lower.includes('mono') ||
    lower.includes('consolas') ||
    lower.includes('menlo') ||
    lower.includes('code') ||
    lower.includes('cousine')
  ) {
    return 'mono';
  }
  if (
    lower.includes('times') ||
    lower.includes('serif') ||
    lower.includes('georgia') ||
    lower.includes('garamond') ||
    lower.includes('palatino') ||
    lower.includes('cambria') ||
    lower.includes('baskerville') ||
    lower.includes('minion') ||
    lower.includes('merriweather') ||
    lower.includes('lora') ||
    lower.includes('playfair') ||
    lower.includes('crimson') ||
    lower.includes('tinos') ||
    lower.includes('caladea') ||
    lower.includes('bitter')
  ) {
    if (!lower.includes('sans-serif') && !lower.includes('sans')) {
      return 'serif';
    }
  }
  return 'sans';
}

/**
 * Strips PDF 6-letter subset prefixes (e.g. 'ABCDEF+Garamond-BoldItalic') and
 * normalizes PostScript identifiers into clean human-readable font family names.
 */
export function parsePdfFontName(
  rawFontName: string,
  styleFontFamily?: string
): ParsedPdfFont {
  const rawClean = (rawFontName || '').trim();
  const withoutSubset = rawClean.replace(/^[A-Z]{6}\+/, '');
  const combinedForFlags = `${withoutSubset} ${styleFontFamily || ''}`.toLowerCase();

  const bold =
    /bold|black|heavy|demi|semibold|extrabold|ultrabold|medium/.test(combinedForFlags) ||
    /[-_,](bd|b)\b/.test(combinedForFlags);
  const italic =
    /italic|oblique|slant/.test(combinedForFlags) || /[-_,](it|i)\b/.test(combinedForFlags);

  // Strip style suffixes & PostScript endings to isolate base family name
  let base = withoutSubset
    .replace(/[-_,](BoldItalic|BoldOblique|Bold|Italic|Oblique|Regular|Roman|Medium|SemiBold|Light|Thin|Black|Heavy|Book|Condensed|Narrow|ExtraBold|ExtraLight|MT|PSMT|PS|Std|Pro)$/gi, '')
    .replace(/(BoldItalic|BoldOblique|Bold|Italic|Oblique|Regular|PSMT|MT)$/gi, '')
    .replace(/[-_]+/g, ' ')
    .trim();

  // If pdf.js only exposed internal resource IDs like g_d0_f1, fall back to styleFontFamily
  if (!base || /^g_d\d+_f\d+$/i.test(base) || /^f\d+$/i.test(base)) {
    const sf = (styleFontFamily || '').replace(/['"]/g, '').trim();
    if (sf && sf !== 'sans-serif' && sf !== 'serif' && sf !== 'monospace') {
      base = sf;
    } else if (sf === 'serif') {
      base = 'Times Roman';
    } else if (sf === 'monospace') {
      base = 'Courier';
    } else {
      base = 'Helvetica';
    }
  }

  // Insert spaces into CamelCase PostScript names (e.g., "SourceSansPro" -> "Source Sans Pro")
  const compactKey = base.toLowerCase().replace(/[^a-z0-9]/g, '');
  let canonicalFamily = POSTSCRIPT_ALIASES[compactKey];
  if (!canonicalFamily) {
    canonicalFamily = base
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  const lowerCanonical = canonicalFamily.toLowerCase();
  const standardMatch = PDF_STANDARD_FAMILIES[lowerCanonical];
  const fallbackCategory = standardMatch
    ? standardMatch.category
    : inferCategoryFromName(`${canonicalFamily} ${styleFontFamily || ''}`);

  return {
    rawName: rawClean || canonicalFamily,
    canonicalFamily: standardMatch ? standardMatch.canonical : canonicalFamily,
    fallbackCategory,
    bold,
    italic,
    isPdfStandard: Boolean(standardMatch),
  };
}

/**
 * Dynamically injects a Google Fonts stylesheet link once per family.
 */
export function ensureGoogleFontLoaded(googleFamily: string): void {
  if (typeof document === 'undefined' || loadedGoogleFonts.has(googleFamily)) return;
  loadedGoogleFonts.add(googleFamily);
  const encoded = encodeURIComponent(googleFamily).replace(/%20/g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,400;0,600;0,700;1,400;1,700&display=swap`;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.dataset.folioFont = googleFamily;
  document.head.appendChild(link);
}

/**
 * Measures canvas glyph width differentials against three baseline fonts to
 * detect whether a desktop/system font is installed locally on the user's OS.
 */
export function isSystemFontInstalled(familyName: string): boolean {
  if (typeof document === 'undefined') return false;
  const key = familyName.toLowerCase().trim();
  if (systemFontCheckCache.has(key)) {
    return systemFontCheckCache.get(key)!;
  }

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const testString = 'mmmmmmmmmmlliWW1234567890@#%&';
    const baselines = ['monospace', 'sans-serif', 'serif'];

    const installed = baselines.some((base) => {
      ctx.font = `48px ${base}`;
      const baseWidth = ctx.measureText(testString).width;
      ctx.font = `48px "${familyName.replace(/"/g, '')}", ${base}`;
      const testedWidth = ctx.measureText(testString).width;
      return Math.abs(testedWidth - baseWidth) > 0.5;
    });

    systemFontCheckCache.set(key, installed);
    return installed;
  } catch {
    return false;
  }
}

/**
 * Registers an uploaded TTF/OTF font asset into the browser's FontFaceSet so
 * live inline text editing immediately renders in the exact uploaded font.
 */
export async function registerCustomFontInBrowser(asset: CustomFontAsset): Promise<void> {
  if (typeof FontFace === 'undefined' || registeredCustomFontIds.has(asset.id)) return;
  try {
    const copy = new Uint8Array(asset.bytes.byteLength);
    copy.set(asset.bytes);
    const face = new FontFace(asset.familyName, copy.buffer);
    await face.load();
    document.fonts.add(face);
    registeredCustomFontIds.add(asset.id);
  } catch {
    // Gracefully skip invalid font files without crashing the studio
  }
}

export interface FontResolutionResult {
  status: FontResolutionStatus;
  activeCssFamily: string;
  matchedFontLabel: string;
  installAdvice: string;
  customFontId?: string;
  googleFontFamily?: string;
}

export function resolveFontForFamily(
  canonicalFamily: string,
  fallbackCategory: PdfFontFamily,
  customFonts: CustomFontAsset[]
): FontResolutionResult {
  const lower = canonicalFamily.toLowerCase().trim();
  const categoryFallbackCss = fontFamilyToCss(fallbackCategory);

  // Tier 1: User-uploaded custom TTF/OTF bound to this family or matching name
  const matchedCustom = customFonts.find(
    (cf) =>
      cf.familyName.toLowerCase() === lower ||
      cf.boundPdfFamilies.some((bf) => bf.toLowerCase() === lower)
  );
  if (matchedCustom) {
    return {
      status: 'custom',
      activeCssFamily: `"${matchedCustom.familyName}", ${categoryFallbackCss}`,
      matchedFontLabel: `${matchedCustom.familyName} (Embedded TTF/OTF)`,
      installAdvice: `Using uploaded font "${matchedCustom.fileName}". Exported PDFs will embed this exact font.`,
      customFontId: matchedCustom.id,
    };
  }

  // Tier 2: Built-in PDF Standard 14 Fonts (Helvetica, Times Roman, Courier)
  if (PDF_STANDARD_FAMILIES[lower]) {
    const std = PDF_STANDARD_FAMILIES[lower];
    return {
      status: 'standard',
      activeCssFamily: fontFamilyToCss(std.category),
      matchedFontLabel: `${std.canonical} (PDF Standard)`,
      installAdvice: `Native PDF standard font — retained automatically during editing and vector export.`,
    };
  }

  // Tier 3: Exact Direct Google Font match
  const directGoogle = DIRECT_GOOGLE_FONTS[lower];
  if (directGoogle) {
    ensureGoogleFontLoaded(directGoogle);
    return {
      status: 'web',
      activeCssFamily: `"${directGoogle}", ${categoryFallbackCss}`,
      matchedFontLabel: `${directGoogle} (Web Font Loaded)`,
      installAdvice: `Loaded live via Google Fonts for editing. Upload ${directGoogle}.ttf to also embed exact glyphs in exported PDFs.`,
      googleFontFamily: directGoogle,
    };
  }

  // Tier 4a: Locally Installed System Font on User's OS
  if (isSystemFontInstalled(canonicalFamily)) {
    return {
      status: 'system',
      activeCssFamily: `"${canonicalFamily}", ${categoryFallbackCss}`,
      matchedFontLabel: `${canonicalFamily} (Installed on Device)`,
      installAdvice: `Detected locally on your device for live editing. Upload its .ttf/.otf file if you want exact embedding inside exported PDFs.`,
    };
  }

  // Tier 4b: Missing Font — Provide Metric Equivalent + Clear Install Guidance
  const equiv = METRIC_EQUIVALENTS[lower];
  if (equiv) {
    ensureGoogleFontLoaded(equiv.googleFont);
    return {
      status: 'missing',
      activeCssFamily: `"${equiv.googleFont}", ${categoryFallbackCss}`,
      matchedFontLabel: `Substituted (${equiv.googleFont})`,
      installAdvice: `Install "${canonicalFamily}" on your device or upload its .ttf/.otf file to retain the exact original font (${equiv.note}).`,
      googleFontFamily: equiv.googleFont,
    };
  }

  return {
    status: 'missing',
    activeCssFamily: categoryFallbackCss,
    matchedFontLabel: `Substituted (${fallbackCategory})`,
    installAdvice: `Install "${canonicalFamily}" on your system or upload its .ttf/.otf file below to preserve exact typography.`,
  };
}

/**
 * Scans every page of the active StudioDocument and returns a complete Font Audit
 * with usage counts, resolution tiers, and installation guidance.
 */
export function buildDocumentFontAudit(
  doc: StudioDocument,
  customFonts: CustomFontAsset[]
): FontAuditEntry[] {
  const map = new Map<
    string,
    {
      canonicalFamily: string;
      rawPdfFonts: Set<string>;
      fallbackCategory: PdfFontFamily;
      blockCount: number;
    }
  >();

  for (const page of doc.pages) {
    for (const block of page.textBlocks) {
      const canonical =
        block.style.customFontFamily ||
        block.detectedFontFamily ||
        (block.style.fontFamily === 'serif'
          ? 'Times Roman'
          : block.style.fontFamily === 'mono'
          ? 'Courier'
          : 'Helvetica');
      const key = canonical.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.blockCount += 1;
        if (block.detectedPdfFont) existing.rawPdfFonts.add(block.detectedPdfFont);
      } else {
        map.set(key, {
          canonicalFamily: canonical,
          rawPdfFonts: new Set(block.detectedPdfFont ? [block.detectedPdfFont] : []),
          fallbackCategory: block.style.fontFamily,
          blockCount: 1,
        });
      }
    }
  }

  const entries: FontAuditEntry[] = [];
  for (const item of map.values()) {
    const res = resolveFontForFamily(item.canonicalFamily, item.fallbackCategory, customFonts);
    entries.push({
      canonicalFamily: item.canonicalFamily,
      rawPdfFonts: Array.from(item.rawPdfFonts),
      fallbackCategory: item.fallbackCategory,
      blockCount: item.blockCount,
      ...res,
    });
  }

  // Sort missing fonts to the top for visibility, then by usage count
  const rank: Record<FontResolutionStatus, number> = {
    missing: 0,
    custom: 1,
    web: 2,
    system: 3,
    standard: 4,
  };
  return entries.sort((a, b) => rank[a.status] - rank[b.status] || b.blockCount - a.blockCount);
}

/**
 * Resolves the exact CSS font-family stack for rendering a specific TextBlock
 * on the interactive PDF page canvas and inline textarea editor.
 */
export function resolveBlockCssFont(
  block: TextBlock,
  customFonts: CustomFontAsset[]
): string {
  // 1. Explicit custom uploaded font ID selected by user
  if (block.style.customFontId) {
    const cf = customFonts.find((f) => f.id === block.style.customFontId);
    if (cf) {
      return `"${cf.familyName}", ${fontFamilyToCss(block.style.fontFamily)}`;
    }
  }

  // 2. Explicit family override or detected PDF font family
  const targetFamily = block.style.customFontFamily || block.detectedFontFamily;
  if (targetFamily) {
    const res = resolveFontForFamily(targetFamily, block.style.fontFamily, customFonts);
    return res.activeCssFamily;
  }

  return fontFamilyToCss(block.style.fontFamily);
}

/**
 * Finds the custom font asset (if any) that should be embedded via fontkit
 * when exporting a given TextBlock into a vector PDF.
 */
export function findCustomFontForBlock(
  block: TextBlock,
  customFonts: CustomFontAsset[]
): CustomFontAsset | null {
  if (block.style.customFontId) {
    const explicit = customFonts.find((f) => f.id === block.style.customFontId);
    if (explicit) return explicit;
  }
  const family = (block.style.customFontFamily || block.detectedFontFamily || '').toLowerCase();
  if (!family) return null;
  return (
    customFonts.find(
      (cf) =>
        cf.familyName.toLowerCase() === family ||
        cf.boundPdfFamilies.some((bf) => bf.toLowerCase() === family)
    ) || null
  );
}
