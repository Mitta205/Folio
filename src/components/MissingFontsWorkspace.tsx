import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  AssistantStatusResponse,
  CustomFontAsset,
  FontAuditEntry,
  StudioDocument,
} from '../types/pdf';
import {
  DIGIT_CHARS,
  FONT_STYLE_LABELS,
  FontStyleVariant,
  HybridRetrievalResult,
  LOWERCASE_CHARS,
  RetrievedGlyph,
  SIGN_CHARS,
  TARGET_CHARSET,
  UPPERCASE_CHARS,
  adjustGlyphCommandsWeight,
  buildHybridFontFamilyArtifacts,
  commandsToPathString,
  compileHybridOtfFont,
  glyphCommandsToSvgD,
  obliqueGlyphCommands,
  parseFontPathString,
  runHybridFontRetrieval,
  triggerOtfDownload,
} from '../lib/fontForgeEngine';

interface MissingFontsWorkspaceProps {
  doc: StudioDocument;
  fontAudit: FontAuditEntry[];
  customFonts: CustomFontAsset[];
  assistantStatus: AssistantStatusResponse | null;
  openrouterSessionToken: string | null;
  onConnectOpenRouter: () => void;
  onInstallHybridFont: (params: {
    familyName: string;
    targetPdfFamily: string;
    fileName: string;
    bytes: Uint8Array;
    faces?: Array<{
      fileName: string;
      bytes: Uint8Array;
      fontWeight: number;
      fontStyle: 'normal' | 'italic';
    }>;
  }) => Promise<void>;
  onUploadFontForFamily: (targetPdfFamily?: string) => void;
  onLoadCustomFontDemoPdf: () => Promise<void>;
  onTriggerOpenPdf: () => void;
  onReturnToEditor: () => void;
}

const GLYPH_RECOMMENDED_MODELS = [
  {
    id: 'anthropic/claude-sonnet-5.5',
    label: 'Claude Sonnet 5.5',
    reason: 'Recommended · Best SVG & Bezier Curves',
  },
  {
    id: 'anthropic/claude-opus-5.5',
    label: 'Claude Opus 5.5',
    reason: 'Highest Precision Curves',
  },
  {
    id: 'deepseek/deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash',
    reason: 'Fastest & Lowest Cost',
  },
  {
    id: 'openai/gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    reason: 'Clean Geometric Outlines',
  },
  {
    id: 'google/gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    reason: 'Fast Full-Set Generation',
  },
] as const;

type CharsetFilter = 'all' | 'upper' | 'lower' | 'digits' | 'signs' | 'missing';

export const MissingFontsWorkspace: React.FC<MissingFontsWorkspaceProps> = ({
  doc,
  fontAudit,
  customFonts,
  assistantStatus,
  openrouterSessionToken,
  onConnectOpenRouter,
  onInstallHybridFont,
  onUploadFontForFamily,
  onLoadCustomFontDemoPdf,
  onTriggerOpenPdf,
  onReturnToEditor,
}) => {
  // Primary list: fonts that are NOT installed locally (missing, or recently bound via hybrid/custom TTF)
  const notInstalledFonts = useMemo(
    () => fontAudit.filter((f) => f.status === 'missing' || f.status === 'custom'),
    [fontAudit]
  );
  const otherFonts = useMemo(
    () => fontAudit.filter((f) => f.status !== 'missing' && f.status !== 'custom'),
    [fontAudit]
  );

  const [selectedFamily, setSelectedFamily] = useState<string | null>(
    notInstalledFonts[0]?.canonicalFamily || null
  );
  const [retrieval, setRetrieval] = useState<HybridRetrievalResult | null>(null);
  const [retrieving, setRetrieving] = useState(false);

  // Active formatting style (always defaults to 'regular' so standard unformatted font is built)
  const [activeStyle, setActiveStyle] = useState<FontStyleVariant>('regular');
  // Editable glyph maps stored strictly per formatting style (PDF extracted + AI synthesized)
  const [glyphMapsByStyle, setGlyphMapsByStyle] = useState<
    Partial<Record<FontStyleVariant, Record<string, RetrievedGlyph>>>
  >({});
  const glyphMap = useMemo(
    () => glyphMapsByStyle[activeStyle] || {},
    [glyphMapsByStyle, activeStyle]
  );

  const [charsetFilter, setCharsetFilter] = useState<CharsetFilter>('all');
  const [selectedMissingChars, setSelectedMissingChars] = useState<Set<string>>(new Set());
  const [focusedChar, setFocusedChar] = useState<string | null>(null);

  // AI Glyph Synthesis state
  const openrouterConnected = Boolean(assistantStatus?.openrouterConnected);
  const [aiProvider, setAiProvider] = useState<'openrouter' | 'builtin'>(
    openrouterConnected ? 'openrouter' : 'builtin'
  );
  const [aiModel, setAiModel] = useState<string>(GLYPH_RECOMMENDED_MODELS[0].id);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthProgress, setSynthProgress] = useState<string | null>(null);
  const [synthError, setSynthError] = useState<string | null>(null);
  const cancelSynthRef = useRef(false);

  // Live compiled preview FontFace state + manual vector stroke thickness adjustment
  const [previewFontFamily, setPreviewFontFamily] = useState<string | null>(null);
  const [thicknessOffset, setThicknessOffset] = useState<number>(0);
  const [previewSampleText, setPreviewSampleText] = useState(
    'Quick zephyrs blow, vexing daft Jim! 0123456789? @#$%'
  );
  const [installing, setInstalling] = useState(false);
  const [installedNotice, setInstalledNotice] = useState<string | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);

  // Sync default provider if OpenRouter becomes connected
  useEffect(() => {
    if (openrouterConnected) {
      setAiProvider('openrouter');
    }
  }, [openrouterConnected]);

  // Keep selectedFamily synced when document changes
  useEffect(() => {
    const exists = fontAudit.some((f) => f.canonicalFamily === selectedFamily);
    if (!exists) {
      setSelectedFamily(notInstalledFonts[0]?.canonicalFamily || null);
      setRetrieval(null);
      setActiveStyle('regular');
      setGlyphMapsByStyle({});
      setFocusedChar(null);
      setInstalledNotice(null);
    }
  }, [doc.id, fontAudit, notInstalledFonts, selectedFamily]);

  const activeAuditEntry = useMemo(
    () => fontAudit.find((f) => f.canonicalFamily === selectedFamily) || null,
    [fontAudit, selectedFamily]
  );

  // Find descriptor from first matching block in doc (preferring upright regular block)
  const activeDescriptor = useMemo(() => {
    if (!selectedFamily) return undefined;
    const lower = selectedFamily.toLowerCase();
    let fallback: StudioDocument['pages'][number]['textBlocks'][number]['detectedFontDescriptor'];
    for (const page of doc.pages) {
      for (const b of page.textBlocks) {
        const fam = (b.detectedFontFamily || b.style.customFontFamily || '').toLowerCase();
        if (fam === lower && b.detectedFontDescriptor) {
          if (!fallback) fallback = b.detectedFontDescriptor;
          const desc = b.detectedFontDescriptor;
          if (!desc.isItalic && (!desc.fontWeight || desc.fontWeight < 600)) {
            return desc;
          }
        }
      }
    }
    return fallback;
  }, [doc.pages, selectedFamily]);

  // Reset retrieval when switching fonts
  const handleSelectFont = (family: string) => {
    if (family === selectedFamily) return;
    cancelSynthRef.current = true;
    setSelectedFamily(family);
    setRetrieval(null);
    setActiveStyle('regular');
    setThicknessOffset(0);
    setGlyphMapsByStyle({});
    setSelectedMissingChars(new Set());
    setFocusedChar(null);
    setSynthError(null);
    setInstalledNotice(null);
    setPreviewFontFamily(null);
  };

  const handleSelectStyleVariant = (variant: FontStyleVariant) => {
    if (variant === activeStyle || !retrieval) return;
    cancelSynthRef.current = true;
    setActiveStyle(variant);
    setSelectedMissingChars(new Set());
    setInstalledNotice(null);
    setSynthError(null);
    const nextMap = glyphMapsByStyle[variant] || retrieval.glyphsByStyle[variant] || {};
    const firstAvailable = TARGET_CHARSET.find((c) => nextMap[c]?.origin !== 'missing');
    setFocusedChar(firstAvailable || TARGET_CHARSET[0] || null);
  };

  // Step 1: Run Hybrid Text Retrieval from inside the PDF binary
  const handleRunHybridRetrieval = async () => {
    if (!activeAuditEntry) return;
    setRetrieving(true);
    setSynthError(null);
    setInstalledNotice(null);
    try {
      const result = await runHybridFontRetrieval(
        doc,
        activeAuditEntry.canonicalFamily,
        activeAuditEntry.rawPdfFonts,
        activeDescriptor
      );
      setRetrieval(result);
      setActiveStyle(result.activeStyle);
      setThicknessOffset(0);
      setGlyphMapsByStyle({ ...result.glyphsByStyle });
      setSelectedMissingChars(new Set());
      setFocusedChar(result.extractedChars[0] || result.missingChars[0] || null);
    } catch (err) {
      setSynthError(
        err instanceof Error ? err.message : 'Failed to inspect embedded glyphs inside this PDF.'
      );
    } finally {
      setRetrieving(false);
    }
  };

  // Re-compile a live browser preview FontFace whenever extracted/AI glyphs or thickness change
  const glyphSignature = useMemo(() => {
    return (
      `${activeStyle}|${thicknessOffset}|` +
      TARGET_CHARSET.map((c) => {
        const g = glyphMap[c];
        return g && g.origin !== 'missing' ? `${c}:${g.origin}:${g.commands.length}` : '';
      }).join('|')
    );
  }, [activeStyle, thicknessOffset, glyphMap]);

  useEffect(() => {
    if (!retrieval) return;
    const availableCount = Object.values(glyphMap).filter(
      (g) => g.origin !== 'missing' && g.commands.length >= 3
    ).length;
    if (availableCount === 0) {
      setPreviewFontFamily(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const previewName = `FolioPreview_${Date.now().toString(36)}`;
      try {
        const compiled = compileHybridOtfFont(
          previewName,
          retrieval.metrics,
          glyphMap,
          activeStyle,
          thicknessOffset
        );
        const copy = new Uint8Array(compiled.bytes.byteLength);
        copy.set(compiled.bytes);
        const face = new FontFace(previewName, copy.buffer);
        face
          .load()
          .then((loaded) => {
            if (cancelled) return;
            document.fonts.add(loaded);
            setPreviewFontFamily(previewName);
          })
          .catch(() => {
            // Ignore transient preview errors
          });
      } catch {
        // Ignore compile errors during partial state
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [retrieval, glyphSignature, activeStyle, thicknessOffset]);

  // Derived glyph statistics (core 92 ASCII + extended accented PDF chars + cross-style count)
  const stats = useMemo(() => {
    let pdfCount = 0;
    let aiCount = 0;
    let missingCount = 0;
    const missingList: string[] = [];
    const coreSet = new Set(TARGET_CHARSET);
    for (const ch of TARGET_CHARSET) {
      const g = glyphMap[ch];
      if (!g || g.origin === 'missing') {
        missingCount++;
        missingList.push(ch);
      } else if (g.origin === 'pdf') {
        pdfCount++;
      } else {
        aiCount++;
      }
    }
    let extraPdfCount = 0;
    for (const [ch, g] of Object.entries(glyphMap)) {
      if (!coreSet.has(ch) && g && g.origin === 'pdf' && g.commands.length >= 3) {
        extraPdfCount++;
      }
    }
    let anyStyleGlyphCount = 0;
    for (const map of Object.values(glyphMapsByStyle)) {
      if (!map) continue;
      for (const g of Object.values(map)) {
        if (g && g.origin !== 'missing' && g.commands.length >= 3) {
          anyStyleGlyphCount++;
        }
      }
    }
    return {
      pdfCount,
      aiCount,
      missingCount,
      missingList,
      extraPdfCount,
      anyStyleGlyphCount,
      total: TARGET_CHARSET.length,
    };
  }, [glyphMap, glyphMapsByStyle]);

  // One-click normalization: derive Standard Regular outlines from an extracted Bold/Italic PDF style
  const handleDeriveRegularFromStyle = (sourceVariant: FontStyleVariant) => {
    if (!retrieval || sourceVariant === 'regular') return;
    const srcMap = glyphMapsByStyle[sourceVariant] || retrieval.glyphsByStyle[sourceVariant];
    if (!srcMap) return;

    const measuredReg = retrieval.estimatedRegularStemWidth || 86;
    const measuredSrc = retrieval.styleStemWidths[sourceVariant];
    const boldDelta =
      measuredSrc !== undefined && measuredSrc > measuredReg + 14
        ? Math.max(14, Math.min(34, Math.round((measuredSrc - measuredReg) / 2)))
        : Math.max(18, Math.min(30, Math.round(measuredReg * 0.28)));
    const isSrcBold = sourceVariant === 'bold' || sourceVariant === 'boldItalic';
    const isSrcItalic = sourceVariant === 'italic' || sourceVariant === 'boldItalic';

    setGlyphMapsByStyle((prevAll) => {
      const nextReg: Record<string, RetrievedGlyph> = { ...(prevAll.regular || {}) };
      for (const [ch, g] of Object.entries(srcMap)) {
        if (!g || g.origin === 'missing' || g.commands.length < 3) continue;
        if (nextReg[ch] && nextReg[ch].origin === 'pdf' && nextReg[ch].commands.length >= 3) {
          continue;
        }
        let cmds = g.commands;
        let adv = g.advanceWidth;
        if (isSrcItalic) {
          cmds = obliqueGlyphCommands(cmds, -0.2);
        }
        if (isSrcBold) {
          const thinned = adjustGlyphCommandsWeight(cmds, -Math.round(boldDelta * 0.8), adv);
          cmds = thinned.commands;
          adv = thinned.advanceWidth;
        }
        nextReg[ch] = {
          ...g,
          origin: 'pdf',
          styleVariant: 'regular',
          commands: cmds,
          advanceWidth: adv,
          pathString: commandsToPathString(cmds),
        };
      }
      return { ...prevAll, regular: nextReg };
    });
    setActiveStyle('regular');
    setInstalledNotice(null);
  };

  // Pick up to 10 diverse extracted PDF reference glyphs strictly from a single style bucket.
  // If Standard Regular has 0 PDF glyphs (e.g. PDF only embedded Bold/Italic), borrow the closest
  // detected PDF style as structural references and inform the AI via `referenceStyle` to normalize them.
  const buildReferenceGlyphsPayload = (
    currentMap: Record<string, RetrievedGlyph>,
    targetStyle: FontStyleVariant
  ): {
    referenceGlyphs: Array<{ char: string; advanceWidth: number; path: string }>;
    referenceStyle: FontStyleVariant;
  } => {
    const preferredOrder = [
      'H', 'O', 'E', 'R', 'S', 'M', 'A', 'n', 'o', 'a', 'e', 'g', 'd', 's', '0', '2',
    ];

    const collectFromMap = (map: Record<string, RetrievedGlyph>) => {
      const refs: Array<{ char: string; advanceWidth: number; path: string }> = [];
      const seen = new Set<string>();
      for (const ch of preferredOrder) {
        const g = map[ch];
        if (g && g.origin === 'pdf' && g.pathString) {
          refs.push({ char: ch, advanceWidth: g.advanceWidth, path: g.pathString });
          seen.add(ch);
          if (refs.length >= 10) return refs;
        }
      }
      for (const ch of TARGET_CHARSET) {
        if (seen.has(ch)) continue;
        const g = map[ch];
        if (g && g.origin === 'pdf' && g.pathString) {
          refs.push({ char: ch, advanceWidth: g.advanceWidth, path: g.pathString });
          seen.add(ch);
          if (refs.length >= 10) break;
        }
      }
      return refs;
    };

    const directRefs = collectFromMap(currentMap);
    if (directRefs.length > 0 || !retrieval) {
      return { referenceGlyphs: directRefs, referenceStyle: targetStyle };
    }

    const fallbackOrder: FontStyleVariant[] =
      targetStyle === 'regular'
        ? ['italic', 'bold', 'boldItalic']
        : ['regular', 'bold', 'italic', 'boldItalic'];
    for (const fallbackStyle of fallbackOrder) {
      if (fallbackStyle === targetStyle) continue;
      const fallbackMap = retrieval.glyphsByStyle[fallbackStyle];
      if (!fallbackMap) continue;
      const refs = collectFromMap(fallbackMap);
      if (refs.length > 0) {
        return { referenceGlyphs: refs, referenceStyle: fallbackStyle };
      }
    }

    return { referenceGlyphs: [], referenceStyle: targetStyle };
  };

  // Step 2: Synthesize missing characters in clean batches using OpenRouter or Built-in AI
  const runSynthesisForChars = async (charsToGenerate: string[]) => {
    if (!retrieval || charsToGenerate.length === 0 || synthesizing) return;
    setSynthesizing(true);
    setSynthError(null);
    setInstalledNotice(null);
    cancelSynthRef.current = false;

    const targetStyle = activeStyle;
    const BATCH_SIZE = 14;
    const batches: string[][] = [];
    for (let i = 0; i < charsToGenerate.length; i += BATCH_SIZE) {
      batches.push(charsToGenerate.slice(i, i + BATCH_SIZE));
    }

    const { referenceGlyphs: refPayload, referenceStyle } = buildReferenceGlyphsPayload(
      glyphMap,
      targetStyle
    );
    const targetStemWidth =
      targetStyle === 'regular'
        ? retrieval.estimatedRegularStemWidth
        : targetStyle === 'italic'
        ? retrieval.styleStemWidths.italic || retrieval.estimatedRegularStemWidth
        : retrieval.styleStemWidths[targetStyle] ||
          Math.min(165, Math.round(retrieval.estimatedRegularStemWidth * 1.48));

    // Normalize font descriptor metadata so Bold/Italic PDF descriptors never leak into Regular synthesis
    const effectiveDescriptor = retrieval.descriptor
      ? targetStyle === 'regular'
        ? { ...retrieval.descriptor, isItalic: false, fontWeight: 400 }
        : targetStyle === 'bold'
        ? {
            ...retrieval.descriptor,
            isItalic: false,
            fontWeight: Math.max(700, retrieval.descriptor.fontWeight || 700),
          }
        : targetStyle === 'italic'
        ? { ...retrieval.descriptor, isItalic: true, fontWeight: 400 }
        : {
            ...retrieval.descriptor,
            isItalic: true,
            fontWeight: Math.max(700, retrieval.descriptor.fontWeight || 700),
          }
      : undefined;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (openrouterSessionToken) {
      headers.Authorization = `Bearer ${openrouterSessionToken}`;
    }

    let generatedTotal = 0;

    try {
      for (let bIdx = 0; bIdx < batches.length; bIdx++) {
        if (cancelSynthRef.current) break;
        const batch = batches[bIdx];
        setSynthProgress(
          `Synthesizing ${FONT_STYLE_LABELS[targetStyle]} batch ${bIdx + 1} of ${batches.length} (${batch
            .slice(0, 6)
            .join(' ')}${batch.length > 6 ? '...' : ''})`
        );

        const res = await fetch('/api/assistant/synthesize-glyphs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: aiProvider,
            model: aiProvider === 'openrouter' ? aiModel : undefined,
            fontName: retrieval.canonicalFamily,
            descriptor: effectiveDescriptor,
            metrics: retrieval.metrics,
            referenceGlyphs: refPayload,
            missingChars: batch,
            targetStyle,
            referenceStyle,
            targetStemWidth,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          glyphs?: Array<{ char: string; advanceWidth: number; path: string }>;
        };

        if (!res.ok) {
          throw new Error(data.error || `Glyph synthesis failed (${res.status}).`);
        }

        const returned = Array.isArray(data.glyphs) ? data.glyphs : [];
        if (returned.length > 0) {
          setGlyphMapsByStyle((prevAll) => {
            const prevStyleMap = prevAll[targetStyle] || {};
            const nextStyleMap = { ...prevStyleMap };
            for (const item of returned) {
              const cmds = parseFontPathString(item.path);
              if (cmds.length < 3) continue;
              const existing = nextStyleMap[item.char];
              nextStyleMap[item.char] = {
                char: item.char,
                unicode: item.char.charCodeAt(0),
                origin: 'ai',
                styleVariant: targetStyle,
                advanceWidth: item.advanceWidth,
                commands: cmds,
                pathString: commandsToPathString(cmds),
                presentInDocumentText: existing?.presentInDocumentText || false,
              };
              generatedTotal++;
            }
            return { ...prevAll, [targetStyle]: nextStyleMap };
          });
        }
      }

      if (!cancelSynthRef.current && generatedTotal === 0) {
        setSynthError(
          'The AI model returned no valid vector outlines. Try switching to Claude Sonnet 5.5 or Built-in Model.'
        );
      }
    } catch (err) {
      setSynthError(err instanceof Error ? err.message : 'Glyph synthesis failed.');
    } finally {
      setSynthesizing(false);
      setSynthProgress(null);
      cancelSynthRef.current = false;
    }
  };

  // Step 3a: Compile full multi-weight hybrid .otf family (Regular + Bold + Italic + Bold Italic)
  // and install directly into Folio editor + PDF exporter
  const handleInstallCompiledFont = async () => {
    if (!retrieval) return;
    setInstalling(true);
    setSynthError(null);
    try {
      const familyFaces = buildHybridFontFamilyArtifacts({
        familyName: retrieval.canonicalFamily,
        metrics: retrieval.metrics,
        glyphMapsByStyle,
        styleStemWidths: retrieval.styleStemWidths,
        estimatedRegularStemWidth: retrieval.estimatedRegularStemWidth,
        thicknessOffsetUnits: thicknessOffset,
      });
      if (familyFaces.length === 0) {
        setSynthError('Extract or synthesize at least one glyph before compiling.');
        return;
      }
      const primaryFace =
        familyFaces.find((f) => f.styleVariant === 'regular') || familyFaces[0];
      await onInstallHybridFont({
        familyName: primaryFace.familyName,
        targetPdfFamily: retrieval.canonicalFamily,
        fileName: primaryFace.fileName,
        bytes: primaryFace.bytes,
        faces: familyFaces.map((f) => ({
          fileName: f.fileName,
          bytes: f.bytes,
          fontWeight: f.fontWeight,
          fontStyle: f.fontStyle,
        })),
      });
      const thicknessNote =
        thicknessOffset !== 0
          ? ` with ${thicknessOffset > 0 ? `+${thicknessOffset}` : thicknessOffset}u thickness`
          : '';
      setInstalledNotice(
        `Installed "${primaryFace.familyName}" multi-weight family (${familyFaces.length} styles: Regular, Bold, Italic, Bold Italic${thicknessNote}) — bold headings and regular body text now match automatically in editor & PDF export.`
      );
    } catch (err) {
      setSynthError(err instanceof Error ? err.message : 'Could not compile hybrid font.');
    } finally {
      setInstalling(false);
    }
  };

  // Step 3b: Export downloadable .OTF font file (with current style & thickness adjustment)
  const handleExportOtf = () => {
    if (!retrieval) return;
    setSynthError(null);
    try {
      const compiled = compileHybridOtfFont(
        retrieval.canonicalFamily,
        retrieval.metrics,
        glyphMap,
        activeStyle,
        thicknessOffset
      );
      if (compiled.glyphCount === 0) {
        setSynthError('No glyphs available to export yet.');
        return;
      }
      triggerOtfDownload(compiled.bytes, compiled.fileName);
    } catch (err) {
      setSynthError(err instanceof Error ? err.message : 'Could not export .OTF file.');
    }
  };

  const visibleChars = useMemo(() => {
    switch (charsetFilter) {
      case 'upper':
        return UPPERCASE_CHARS;
      case 'lower':
        return LOWERCASE_CHARS;
      case 'digits':
        return DIGIT_CHARS;
      case 'signs':
        return SIGN_CHARS;
      case 'missing':
        return stats.missingList;
      case 'all':
      default:
        return TARGET_CHARSET;
    }
  }, [charsetFilter, stats.missingList]);

  const availableOpenRouterModels = useMemo(() => {
    const recIds = new Set<string>(GLYPH_RECOMMENDED_MODELS.map((m) => m.id));
    const extras = (assistantStatus?.openrouterModels || [])
      .filter((m) => !recIds.has(m.id))
      .slice(0, 40);
    return { recommended: GLYPH_RECOMMENDED_MODELS, extras };
  }, [assistantStatus?.openrouterModels]);

  const focusedGlyph = focusedChar ? glyphMap[focusedChar] : null;
  const existingInstalledCustom = activeAuditEntry
    ? customFonts.find(
        (cf) =>
          cf.familyName.toLowerCase() === activeAuditEntry.canonicalFamily.toLowerCase() ||
          cf.boundPdfFamilies.some(
            (bf) => bf.toLowerCase() === activeAuditEntry.canonicalFamily.toLowerCase()
          )
      )
    : null;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-[#F4F5F7]">
      {/* LEFT COLUMN: Not Installed Fonts in File */}
      <aside className="w-[300px] shrink-0 bg-white border-r border-[#E2E5EC] flex flex-col h-full overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#E2E5EC] flex items-center justify-between">
          <div>
            <h2 className="font-display text-[13px] font-semibold text-[#111827]">
              Not Installed Fonts
            </h2>
            <p className="text-[11px] text-[#6B7280] mt-0.5">
              Select a font to run Hybrid Retrieval
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#6B7280]">
            {notInstalledFonts.length}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2">
          {notInstalledFonts.length === 0 ? (
            <div className="p-4 rounded-lg border border-[#E2E5EC] bg-[#F8F9FB] text-center space-y-3">
              <CheckCircle2 className="w-6 h-6 text-[#16A34A] mx-auto" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#111827]">
                  All fonts in this PDF are installed
                </p>
                <p className="text-[11px] leading-relaxed text-[#6B7280]">
                  Open a PDF with custom or missing fonts, or load our demo PDF containing an embedded custom brand font subset to test Hybrid Font Retrieval.
                </p>
              </div>
              <div className="space-y-1.5 pt-1">
                <button
                  type="button"
                  disabled={loadingDemo}
                  onClick={async () => {
                    setLoadingDemo(true);
                    try {
                      await onLoadCustomFontDemoPdf();
                    } finally {
                      setLoadingDemo(false);
                    }
                  }}
                  className="w-full h-8 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md flex items-center justify-center gap-1.5 transition-colors"
                >
                  {loadingDemo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FilePlus2 className="w-3.5 h-3.5" />
                  )}
                  Load Custom-Font Demo PDF
                </button>
                <button
                  type="button"
                  onClick={onTriggerOpenPdf}
                  className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-white hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Local PDF
                </button>
              </div>
            </div>
          ) : (
            notInstalledFonts.map((entry) => {
              const isSelected = entry.canonicalFamily === selectedFamily;
              const isCustomInstalled = entry.status === 'custom';
              return (
                <button
                  key={entry.canonicalFamily}
                  type="button"
                  onClick={() => handleSelectFont(entry.canonicalFamily)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors space-y-1.5 ${
                    isSelected
                      ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                      : 'border-[#E2E5EC] bg-[#F8F9FB] hover:bg-white hover:border-[#CBD5E1]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#111827] truncate">
                        {entry.canonicalFamily}
                      </div>
                      {entry.rawPdfFonts[0] && (
                        <div className="text-[10px] font-mono text-[#6B7280] truncate">
                          {entry.rawPdfFonts[0]}
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-[#6B7280] shrink-0">
                      {entry.blockCount} blk
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        isCustomInstalled ? 'text-[#16A34A]' : 'text-[#B45309]'
                      }`}
                    >
                      {isCustomInstalled ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <AlertTriangle className="w-3 h-3" />
                      )}
                      {isCustomInstalled ? 'Hybrid / Custom Ready' : 'Not Installed'}
                    </span>
                    {entry.isEmbeddedInPdf && (
                      <span className="text-[10px] font-mono text-[#4B5563]">Embedded</span>
                    )}
                  </div>
                </button>
              );
            })
          )}

          {/* Other detected fonts (available for inspection if user clicks) */}
          {otherFonts.length > 0 && (
            <div className="pt-4 mt-2 border-t border-[#E2E5EC] space-y-1.5">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Available Fonts in File ({otherFonts.length})
              </div>
              {otherFonts.map((entry) => {
                const isSelected = entry.canonicalFamily === selectedFamily;
                return (
                  <button
                    key={entry.canonicalFamily}
                    type="button"
                    onClick={() => handleSelectFont(entry.canonicalFamily)}
                    className={`w-full text-left px-2.5 py-2 rounded-md border text-xs transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/60 text-[#111827]'
                        : 'border-transparent hover:bg-[#F8F9FB] text-[#4B5563]'
                    }`}
                  >
                    <span className="truncate font-medium">{entry.canonicalFamily}</span>
                    <span className="text-[10px] font-mono text-[#6B7280] shrink-0">
                      {entry.status === 'standard'
                        ? 'PDF Std'
                        : entry.status === 'web'
                        ? 'Web'
                        : 'Local'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Quick Demo Loader Footer when fonts already exist */}
        {notInstalledFonts.length > 0 && (
          <div className="p-3 border-t border-[#E2E5EC] bg-[#F8F9FB]">
            <button
              type="button"
              onClick={onReturnToEditor}
              className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-white hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md transition-colors"
            >
              Back to PDF Editor
            </button>
          </div>
        )}
      </aside>

      {/* MAIN STAGE: Hybrid Font Retrieval & AI Missing-Glyph Synthesizer */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto studio-scroll">
        {!activeAuditEntry ? (
          <div className="flex-1 flex items-center justify-center p-10">
            <div className="max-w-md text-center space-y-3">
              <Type className="w-8 h-8 text-[#9CA3AF] mx-auto" />
              <h3 className="font-display text-base font-semibold text-[#111827]">
                Select a not-installed font to begin
              </h3>
              <p className="text-xs leading-relaxed text-[#6B7280]">
                Hybrid Text Retrieval extracts every real vector letter embedded inside the PDF, maps out which letters and signs are missing, lets a recommended OpenRouter AI model synthesize the missing outlines, and compiles a usable <span className="font-mono">.otf</span> font file for both Folio and export.
              </p>
            </div>
          </div>
        ) : !retrieval ? (
          /* PRE-RETRIEVAL LANDING VIEW FOR SELECTED FONT */
          <div className="max-w-3xl w-full mx-auto px-8 py-10 space-y-6">
            <div className="bg-white border border-[#E2E5EC] rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[#6B7280]">
                    Selected Document Font
                  </div>
                  <h1 className="font-display text-xl font-bold text-[#111827] tracking-tight">
                    {activeAuditEntry.canonicalFamily}
                  </h1>
                  <div className="text-xs font-mono text-[#6B7280]">
                    {activeAuditEntry.rawPdfFonts.join(' · ') || activeAuditEntry.canonicalFamily}
                    {activeAuditEntry.isEmbeddedInPdf ? ' · Embedded font stream detected' : ''}
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#6B7280] shrink-0">
                  Used in {activeAuditEntry.blockCount} text block
                  {activeAuditEntry.blockCount === 1 ? '' : 's'}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-[#4B5563]">
                {activeAuditEntry.installAdvice}
              </p>

              {/* Hybrid Retrieval Mode Callout Card */}
              <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/60 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <Wand2 className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-[#111827]">
                      Hybrid Text Retrieval Mode
                    </h2>
                    <p className="text-xs leading-relaxed text-[#374151]">
                      Pulls every existing letter and symbol directly from inside this PDF, highlights which characters and signs are missing, lets a recommended OpenRouter AI model synthesize matching outlines for the missing glyphs, and compiles a real installable <span className="font-mono">.otf</span> font file for Folio and export.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={retrieving}
                    onClick={handleRunHybridRetrieval}
                    className="h-9 px-4 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md inline-flex items-center gap-2 transition-colors"
                  >
                    {retrieving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {retrieving
                      ? 'Extracting Embedded Glyphs...'
                      : 'Start Hybrid Text Retrieval'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onUploadFontForFamily(activeAuditEntry.canonicalFamily)}
                    className="h-9 px-3.5 text-xs font-medium text-[#111827] bg-white hover:bg-[#F8F9FB] border border-[#E2E5EC] rounded-md inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#4B5563]" />
                    Or Upload Original .TTF / .OTF
                  </button>
                </div>
              </div>

              {existingInstalledCustom && (
                <div className="text-xs text-[#16A34A] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Currently bound to <span className="font-mono">{existingInstalledCustom.fileName}</span>. You can still run Hybrid Retrieval to rebuild or export an updated .OTF file.
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ACTIVE HYBRID RETRIEVAL + AI SYNTHESIS WORKBENCH */
          <div className="max-w-5xl w-full mx-auto px-7 py-6 space-y-5">
            {/* Top Font Header & Actions */}
            <div className="bg-white border border-[#E2E5EC] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-lg font-bold text-[#111827] tracking-tight">
                      {retrieval.canonicalFamily}
                    </h1>
                    <span className="text-[11px] font-mono text-[#6B7280]">
                      UPM {retrieval.metrics.unitsPerEm} · Cap {retrieval.metrics.capHeight} · x-h{' '}
                      {retrieval.metrics.xHeight}
                    </span>
                  </div>
                  <p className="text-xs text-[#4B5563]">{retrieval.embeddedSourceNote}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRunHybridRetrieval}
                    disabled={retrieving || synthesizing}
                    title="Re-scan PDF font streams"
                    className="h-8 px-2.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${retrieving ? 'animate-spin' : ''}`} />
                    Re-scan
                  </button>
                  <button
                    type="button"
                    onClick={handleExportOtf}
                    disabled={stats.pdfCount + stats.aiCount + stats.extraPdfCount === 0}
                    className="h-8 px-3 text-xs font-medium text-[#111827] bg-white hover:bg-[#F8F9FB] disabled:opacity-40 border border-[#D4DAE4] rounded-md inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export .OTF
                  </button>
                  <button
                    type="button"
                    onClick={handleInstallCompiledFont}
                    disabled={installing || stats.anyStyleGlyphCount === 0}
                    className="h-8 px-3.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-md inline-flex items-center gap-1.5 transition-colors"
                  >
                    {installing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Use Font in Editor
                  </button>
                </div>
              </div>

              {/* Detected Formatting Styles Isolation Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#ECEFF4]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-medium text-[#6B7280] mr-1">
                    Formatting Style:
                  </span>
                  {(
                    [
                      'regular',
                      ...retrieval.detectedStyles
                        .map((s) => s.variant)
                        .filter((v) => v !== 'regular'),
                    ] as FontStyleVariant[]
                  ).map((variant) => {
                    const detectedInfo = retrieval.detectedStyles.find(
                      (s) => s.variant === variant
                    );
                    const pdfCountForVariant = detectedInfo?.glyphCount ?? 0;
                    const isActive = activeStyle === variant;
                    return (
                      <button
                        key={variant}
                        type="button"
                        disabled={synthesizing}
                        onClick={() => handleSelectStyleVariant(variant)}
                        className={`h-7 px-2.5 text-[11px] font-medium rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                          isActive
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A]'
                            : 'border-[#E2E5EC] bg-[#F8F9FB] text-[#4B5563] hover:text-[#111827] hover:bg-white'
                        }`}
                      >
                        <span>
                          {variant === 'regular'
                            ? 'Standard Regular (Unformatted)'
                            : FONT_STYLE_LABELS[variant]}
                        </span>
                        <span className="font-mono text-[10px] opacity-75">
                          {pdfCountForVariant} PDF
                        </span>
                      </button>
                    );
                  })}
                  {activeStyle === 'regular' &&
                    stats.pdfCount === 0 &&
                    retrieval.detectedStyles.some((s) => s.variant !== 'regular' && s.glyphCount > 0) && (() => {
                      const donor = [...retrieval.detectedStyles]
                        .filter((s) => s.variant !== 'regular' && s.glyphCount > 0)
                        .sort((a, b) => b.glyphCount - a.glyphCount)[0];
                      return donor ? (
                        <button
                          type="button"
                          disabled={synthesizing}
                          onClick={() => handleDeriveRegularFromStyle(donor.variant)}
                          className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] transition-colors whitespace-nowrap"
                        >
                          Derive Regular from {donor.label} ({donor.glyphCount})
                        </button>
                      ) : null;
                    })()}
                </div>
                <span className="text-[11px] text-[#6B7280]">
                  Target stem:{' '}
                  <span className="font-mono text-[#111827]">
                    ~
                    {activeStyle === 'regular'
                      ? retrieval.estimatedRegularStemWidth
                      : retrieval.styleStemWidths[activeStyle] ||
                        Math.min(165, Math.round(retrieval.estimatedRegularStemWidth * 1.48))}
                    u
                  </span>
                </span>
              </div>

              {/* 3-Column Retrieval Metrics Strip */}
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4]/60 px-3.5 py-2.5">
                  <div className="text-[11px] text-[#166534] font-medium">Extracted from PDF</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-[#14532D] mt-0.5">
                    {stats.pdfCount}
                    <span className="text-xs font-normal text-[#166534]/80 ml-1">
                      / {stats.total} glyphs
                      {stats.extraPdfCount > 0 ? ` (+${stats.extraPdfCount} accented)` : ''}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/60 px-3.5 py-2.5">
                  <div className="text-[11px] text-[#1E40AF] font-medium">AI Synthesized</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-[#1E3A8A] mt-0.5">
                    {stats.aiCount}
                    <span className="text-xs font-normal text-[#1E40AF]/80 ml-1">filled</span>
                  </div>
                </div>
                <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB]/70 px-3.5 py-2.5">
                  <div className="text-[11px] text-[#92400E] font-medium">
                    Missing Letters & Signs
                  </div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-[#78350F] mt-0.5">
                    {stats.missingCount}
                    <span className="text-xs font-normal text-[#92400E]/80 ml-1">remaining</span>
                  </div>
                </div>
              </div>

              {installedNotice && (
                <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs text-[#166534] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" />
                    <span>{installedNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnToEditor}
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
                  >
                    Open in Editor →
                  </button>
                </div>
              )}

              {synthError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B] flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{synthError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSynthError(null)}
                    aria-label="Dismiss error"
                    className="text-[#991B1B]/70 hover:text-[#991B1B]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* AI Missing-Glyph Synthesis Control Bar */}
            <div className="bg-white border border-[#E2E5EC] rounded-xl p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[13px] font-semibold text-[#111827]">
                    AI Missing-Glyph Synthesizer ({FONT_STYLE_LABELS[activeStyle]})
                  </h2>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">
                    {activeStyle === 'regular'
                      ? 'Synthesizes uniform Standard Regular (unformatted, non-bold, upright) outlines matched to your isolated PDF glyph geometry.'
                      : `Synthesizes uniform ${FONT_STYLE_LABELS[activeStyle]} outlines strictly matched to this formatting style.`}
                  </p>
                </div>

                {/* Provider toggle */}
                <div className="flex items-center gap-2">
                  <div className="grid grid-cols-2 h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAiProvider('openrouter')}
                      className={`px-2.5 rounded font-medium transition-colors whitespace-nowrap ${
                        aiProvider === 'openrouter'
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      OpenRouter{openrouterConnected ? ' · On' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiProvider('builtin')}
                      className={`px-2.5 rounded font-medium transition-colors whitespace-nowrap ${
                        aiProvider === 'builtin'
                          ? 'bg-white text-[#111827] shadow-xs'
                          : 'text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      Built-in Model
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {aiProvider === 'openrouter' ? (
                  openrouterConnected ? (
                    <div className="flex-1 min-w-[260px]">
                      <select
                        value={aiModel}
                        onChange={(e) => setAiModel(e.target.value)}
                        aria-label="Select OpenRouter AI model for glyph synthesis"
                        className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
                      >
                        <optgroup label="Recommended for Vector Glyph Geometry">
                          {availableOpenRouterModels.recommended.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label} — {m.reason}
                            </option>
                          ))}
                        </optgroup>
                        {availableOpenRouterModels.extras.length > 0 && (
                          <optgroup label="Other OpenRouter Models">
                            {availableOpenRouterModels.extras.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label} ({m.id})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  ) : (
                    <div className="flex-1 min-w-[260px] flex items-center justify-between gap-3 px-3 py-2 rounded-md bg-[#F8F9FB] border border-[#E2E5EC] text-xs text-[#4B5563]">
                      <span>
                        Connect OpenRouter for <strong className="text-[#111827]">Claude Sonnet 5.5</strong> (recommended for crisp vector glyph paths), or use Built-in Model.
                      </span>
                      <button
                        type="button"
                        onClick={onConnectOpenRouter}
                        className="h-7 px-2.5 text-[11px] font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Connect OpenRouter
                      </button>
                    </div>
                  )
                ) : (
                  <div className="flex-1 min-w-[260px] px-3 py-2 rounded-md bg-[#F8F9FB] border border-[#E2E5EC] text-xs text-[#4B5563]">
                    Using built-in zero-setup model for vector glyph synthesis. Switch to OpenRouter + Claude Sonnet 5.5 for highest Bezier accuracy.
                  </div>
                )}

                {synthesizing ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelSynthRef.current = true;
                    }}
                    className="h-9 px-3.5 text-xs font-medium text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    {selectedMissingChars.size > 0 && (
                      <button
                        type="button"
                        disabled={aiProvider === 'openrouter' && !openrouterConnected}
                        onClick={() => runSynthesisForChars(Array.from(selectedMissingChars))}
                        className="h-9 px-3 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] disabled:opacity-40 border border-[#BFDBFE] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Fill Selected ({selectedMissingChars.size})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={
                        stats.missingCount === 0 ||
                        (aiProvider === 'openrouter' && !openrouterConnected)
                      }
                      onClick={() => runSynthesisForChars(stats.missingList)}
                      className="h-9 px-4 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      {stats.missingCount === 0
                        ? 'All Glyphs Complete'
                        : `Fill All Missing (${stats.missingCount})`}
                    </button>
                  </div>
                )}
              </div>

              {synthProgress && (
                <div className="flex items-center gap-2 text-xs text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] rounded-md px-3 py-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{synthProgress}</span>
                </div>
              )}
            </div>

            {/* Live Hybrid Font Type Tester + Optical Thickness Adjustment */}
            <div className="bg-white border border-[#E2E5EC] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] font-medium text-[#6B7280]">
                  Live Hybrid Font Preview (Compiled .OTF)
                </span>
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-[11px] text-[#4B5563]">
                    <span>Stroke Thickness</span>
                    <input
                      type="range"
                      min={-20}
                      max={40}
                      step={2}
                      value={thicknessOffset}
                      onChange={(e) => setThicknessOffset(Number(e.target.value))}
                      aria-label="Adjust font vector stroke thickness"
                      className="w-28 accent-[#1D4ED8] cursor-pointer"
                    />
                    <span className="font-mono text-[11px] tabular-nums text-[#111827] w-11 text-right">
                      {thicknessOffset === 0
                        ? '0u'
                        : `${thicknessOffset > 0 ? '+' : ''}${thicknessOffset}u`}
                    </span>
                  </label>
                  {thicknessOffset !== 0 && (
                    <button
                      type="button"
                      onClick={() => setThicknessOffset(0)}
                      className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
                    >
                      Reset
                    </button>
                  )}
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {stats.pdfCount + stats.aiCount} / {stats.total} active glyphs
                  </span>
                </div>
              </div>
              <input
                type="text"
                value={previewSampleText}
                onChange={(e) => setPreviewSampleText(e.target.value)}
                aria-label="Test text in compiled hybrid font"
                className="w-full px-3.5 py-3 text-[24px] leading-snug bg-[#F8F9FB] border border-[#E2E5EC] focus:border-[#1D4ED8] rounded-lg text-[#111827] focus:outline-none"
                style={{
                  fontFamily: previewFontFamily ? `"${previewFontFamily}", sans-serif` : undefined,
                }}
              />
            </div>

            {/* Character & Sign Coverage Matrix */}
            <div className="bg-white border border-[#E2E5EC] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      { id: 'all', label: `All (${TARGET_CHARSET.length})` },
                      { id: 'missing', label: `Missing (${stats.missingCount})` },
                      { id: 'upper', label: 'A–Z' },
                      { id: 'lower', label: 'a–z' },
                      { id: 'digits', label: '0–9' },
                      { id: 'signs', label: 'Signs' },
                    ] as Array<{ id: CharsetFilter; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCharsetFilter(tab.id)}
                      className={`h-7 px-2.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        charsetFilter === tab.id
                          ? 'bg-[#111827] text-white'
                          : 'bg-[#F8F9FB] text-[#4B5563] hover:text-[#111827] border border-[#E2E5EC]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3 text-[11px] text-[#6B7280]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-[#16A34A]" />
                    From PDF
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs bg-[#1D4ED8]" />
                    AI Generated
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-xs border border-dashed border-[#D97706] bg-[#FFFBEB]" />
                    Missing
                  </span>
                </div>
              </div>

              {/* Focused Glyph Inspector Bar */}
              {focusedGlyph && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#F8F9FB] border border-[#E2E5EC] text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-sm text-[#111827]">
                      "{focusedGlyph.char}"
                    </span>
                    <span className="font-mono text-[11px] text-[#6B7280]">
                      U+{focusedGlyph.unicode.toString(16).toUpperCase().padStart(4, '0')} · Width{' '}
                      {focusedGlyph.advanceWidth} ·{' '}
                      {FONT_STYLE_LABELS[focusedGlyph.styleVariant || activeStyle]}
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        focusedGlyph.origin === 'pdf'
                          ? 'text-[#16A34A]'
                          : focusedGlyph.origin === 'ai'
                          ? 'text-[#1D4ED8]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {focusedGlyph.origin === 'pdf'
                        ? 'Authentic PDF Vector'
                        : focusedGlyph.origin === 'ai'
                        ? 'AI Synthesized Vector'
                        : 'Missing from File'}
                    </span>
                  </div>

                  {focusedGlyph.origin !== 'pdf' && (
                    <button
                      type="button"
                      disabled={
                        synthesizing || (aiProvider === 'openrouter' && !openrouterConnected)
                      }
                      onClick={() => runSynthesisForChars([focusedGlyph.char])}
                      className="h-7 px-2.5 text-[11px] font-medium text-[#1D4ED8] bg-white hover:bg-[#EFF6FF] disabled:opacity-40 border border-[#BFDBFE] rounded inline-flex items-center gap-1 transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {focusedGlyph.origin === 'ai' ? 'Regenerate Glyph' : 'Synthesize This Glyph'}
                    </button>
                  )}
                </div>
              )}

              {/* Vector Glyph Grid */}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-2">
                {visibleChars.map((ch) => {
                  const g = glyphMap[ch];
                  const origin = g?.origin || 'missing';
                  const isFocused = focusedChar === ch;
                  const isMissingSelected = selectedMissingChars.has(ch);
                  const svgD =
                    g && g.commands.length >= 3 ? glyphCommandsToSvgD(g.commands, 800) : '';

                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setFocusedChar(ch);
                        if (origin === 'missing') {
                          setSelectedMissingChars((prev) => {
                            const next = new Set(prev);
                            if (next.has(ch)) next.delete(ch);
                            else next.add(ch);
                            return next;
                          });
                        }
                      }}
                      title={`"${ch}" — ${
                        origin === 'pdf'
                          ? 'Extracted from PDF'
                          : origin === 'ai'
                          ? 'Synthesized by AI'
                          : 'Missing (click to select)'
                      }`}
                      className={`h-[68px] rounded-lg border flex flex-col items-center justify-between p-1.5 transition-colors relative ${
                        origin === 'pdf'
                          ? isFocused
                            ? 'border-[#16A34A] bg-[#F0FDF4]'
                            : 'border-[#DCFCE7] bg-white hover:border-[#86EFAC]'
                          : origin === 'ai'
                          ? isFocused
                            ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                            : 'border-[#DBEAFE] bg-white hover:border-[#93C5FD]'
                          : isMissingSelected
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] border-dashed'
                          : isFocused
                          ? 'border-[#D97706] bg-[#FFFBEB] border-dashed'
                          : 'border-[#FDE68A] bg-[#FFFBEB]/40 hover:bg-[#FFFBEB] border-dashed'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between text-[9px] font-mono leading-none">
                        <span className="text-[#6B7280]">{ch}</span>
                        <span
                          className={
                            origin === 'pdf'
                              ? 'text-[#16A34A] font-semibold'
                              : origin === 'ai'
                              ? 'text-[#1D4ED8] font-semibold'
                              : 'text-[#D97706]'
                          }
                        >
                          {origin === 'pdf' ? 'PDF' : origin === 'ai' ? 'AI' : '—'}
                        </span>
                      </div>

                      <div className="flex-1 w-full flex items-center justify-center overflow-hidden">
                        {svgD ? (
                          <svg
                            viewBox={`-40 0 ${Math.max(760, (g?.advanceWidth || 600) + 120)} 1020`}
                            className="w-full h-10"
                          >
                            {/* Subtle baseline guide */}
                            <line
                              x1="-40"
                              y1="800"
                              x2="1200"
                              y2="800"
                              stroke="#E2E5EC"
                              strokeWidth="18"
                            />
                            <path
                              d={svgD}
                              fill={origin === 'ai' ? '#1E3A8A' : '#111827'}
                              fillRule="evenodd"
                            />
                          </svg>
                        ) : (
                          <span className="text-lg font-medium text-[#D97706]/45 select-none">
                            {ch}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
