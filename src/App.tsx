import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, SlidersHorizontal, Sparkles, Upload, X } from 'lucide-react';
import {
  AssistantMessage,
  AssistantStatusResponse,
  CustomFontAsset,
  NoteOverlay,
  OverlayItem,
  PageDescriptor,
  ProposedAiEdit,
  RotationAngle,
  SavedSignature,
  SearchMatch,
  SelectionTarget,
  StoredDocumentSummary,
  StudioDocument,
  StudioMode,
  TextBlock,
  ToastMessage,
  ToolType,
  createId,
} from './types/pdf';
import {
  clearPdfJsCache,
  extractPageTextBlocks,
  getSourcePageMeta,
} from './lib/pdfEngine';
import {
  buildDocumentFontAudit,
  ensureGoogleFontLoaded,
  registerCustomFontInBrowser,
  unregisterCustomFontFamilyFromBrowser,
} from './lib/fontRegistry';
import { SAMPLE_PDF_CATALOG, generateSamplePdfBytes } from './lib/samplePdfs';
import {
  deleteCustomFontFromDb,
  deleteDocumentFromDb,
  deleteSignatureFromDb,
  listCustomFonts,
  listDocumentSummaries,
  listSavedSignatures,
  loadDocumentFromDb,
  saveCustomFontToDb,
  saveDocumentToDb,
  saveSignatureToDb,
} from './lib/storage';
import { exportStudioDocumentToPdf, triggerPdfDownload } from './lib/pdfExporter';
import {
  ActiveToolDefaults,
  PdfPageCanvas,
  PendingPlacementAsset,
} from './components/PdfPageCanvas';
import { StudioToolbar } from './components/StudioToolbar';
import { LeftRailTab, LeftStudioRail } from './components/LeftStudioRail';
import { FormatInspector } from './components/FormatInspector';
import { AssistantPanel } from './components/AssistantPanel';
import { SignatureModal } from './components/SignatureModal';
import { OrganizePagesView } from './components/OrganizePagesView';
import { MissingFontsWorkspace } from './components/MissingFontsWorkspace';
import { FindReplaceBar } from './components/FindReplaceBar';
import { generateCustomFontDemoPdfBytes } from './lib/fontForgeEngine';

const MAX_HISTORY = 40;

function clonePages(pages: PageDescriptor[]): PageDescriptor[] {
  return pages.map((p) => ({
    ...p,
    textBlocks: p.textBlocks.map((b) => ({
      ...b,
      detectedFontDescriptor: b.detectedFontDescriptor ? { ...b.detectedFontDescriptor } : undefined,
      originalRect: { ...b.originalRect },
      originalLineRects: b.originalLineRects.map((r) => ({ ...r })),
      originalStyle: { ...b.originalStyle },
      style: { ...b.style },
    })),
    overlays: p.overlays.map((o) =>
      o.type === 'ink'
        ? { ...o, points: o.points.map((pt) => ({ ...pt })) }
        : { ...o }
    ),
  }));
}

export default function App() {
  const [doc, setDoc] = useState<StudioDocument | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  // Navigation & workspace chrome state
  const [mode, setMode] = useState<StudioMode>('edit');
  const [activeTool, setActiveTool] = useState<ToolType>('editText');
  const [zoom, setZoom] = useState(1.15);
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [leftRailTab, setLeftRailTab] = useState<LeftRailTab>('pages');
  const [rightInspectorOpen, setRightInspectorOpen] = useState(true);
  const [rightDockTab, setRightDockTab] = useState<'inspector' | 'assistant'>('inspector');
  const [activePageId, setActivePageId] = useState<string | null>(null);

  // Editing, selection & tool state
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [pendingAsset, setPendingAsset] = useState<PendingPlacementAsset | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFontAsset[]>([]);
  const [recentDocs, setRecentDocs] = useState<StoredDocumentSummary[]>([]);
  const [isDragOverFile, setIsDragOverFile] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Assistant & OpenRouter OAuth PKCE session state (opaque token held strictly in memory)
  const [openrouterSessionToken, setOpenrouterSessionToken] = useState<string | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatusResponse | null>(null);
  const [assistantProvider, setAssistantProvider] = useState<'openrouter' | 'builtin'>('builtin');
  const [openrouterModel, setOpenrouterModel] = useState('deepseek/deepseek-v4.1-flash');
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);

  // Undo / Redo history stacks (store snapshots of doc.pages)
  const [pastPages, setPastPages] = useState<PageDescriptor[][]>([]);
  const [futurePages, setFuturePages] = useState<PageDescriptor[][]>([]);

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Tool default styling
  const [toolDefaults, setToolDefaults] = useState<ActiveToolDefaults>({
    markupColor: '#FACC15',
    inkColor: '#1E3A8A',
    inkWidth: 2.5,
    shapeStrokeColor: '#1D4ED8',
    shapeFillColor: 'transparent',
    shapeStrokeWidth: 2,
    noteColor: '#D97706',
    textColor: '#111827',
    fontSize: 12,
  });

  // Refs for DOM elements and pan scrolling
  const viewportRef = useRef<HTMLDivElement>(null);
  const openPdfInputRef = useRef<HTMLInputElement>(null);
  const mergePdfInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const pendingFontBindFamilyRef = useRef<string | undefined>(undefined);
  const panStateRef = useRef<{ startX: number; startY: number; scrollL: number; scrollT: number } | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = createId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const refreshRecentSummaries = useCallback(async () => {
    const summaries = await listDocumentSummaries();
    setRecentDocs(summaries);
  }, []);

  const fetchAssistantStatus = useCallback(
    async (overrideToken?: string | null) => {
      try {
        const token = overrideToken !== undefined ? overrideToken : openrouterSessionToken;
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch('/api/assistant/status', { headers });
        if (!res.ok) return;
        const data = (await res.json()) as AssistantStatusResponse;
        setAssistantStatus(data);
        if (data.recommendedModels?.length > 0) {
          setOpenrouterModel((curr) =>
            curr && curr.includes('/') ? curr : data.recommendedModels[0].id
          );
        }
      } catch {
        // Offline / server starting
      }
    },
    [openrouterSessionToken]
  );

  // Fetch initial assistant & OpenRouter connection status
  useEffect(() => {
    fetchAssistantStatus();
  }, [fetchAssistantStatus]);

  // Listen for OpenRouter OAuth PKCE popup postMessage callback
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        origin !== window.location.origin
      ) {
        return;
      }
      const data = event.data as {
        type?: string;
        sessionToken?: string;
        error?: string;
      } | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'OPENROUTER_OAUTH_SUCCESS' && data.sessionToken) {
        setOpenrouterSessionToken(data.sessionToken);
        setAssistantProvider('openrouter');
        setAssistantError(null);
        fetchAssistantStatus(data.sessionToken);
        pushToast('Connected OpenRouter account', 'success');
      } else if (data.type === 'OPENROUTER_OAUTH_ERROR') {
        setAssistantError(data.error || 'OpenRouter authorization failed.');
        pushToast('OpenRouter connection was not completed', 'warning');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [fetchAssistantStatus, pushToast]);

  const handleConnectOpenRouter = async () => {
    setAssistantError(null);
    try {
      const res = await fetch('/api/auth/openrouter/url');
      if (!res.ok) throw new Error('Could not initialize OpenRouter OAuth flow.');
      const { url } = (await res.json()) as { url: string };
      const popup = window.open(url, 'openrouter_oauth', 'width=560,height=680');
      if (!popup) {
        setAssistantError('Popup was blocked by your browser. Please allow popups and try again.');
      }
    } catch (err) {
      setAssistantError(err instanceof Error ? err.message : 'Failed to start OpenRouter OAuth.');
    }
  };

  const handleDisconnectOpenRouter = async () => {
    try {
      const headers: Record<string, string> = {};
      if (openrouterSessionToken) {
        headers.Authorization = `Bearer ${openrouterSessionToken}`;
      }
      await fetch('/api/auth/openrouter/disconnect', { method: 'POST', headers });
    } catch {
      // Clear local state regardless
    }
    setOpenrouterSessionToken(null);
    setAssistantProvider('builtin');
    await fetchAssistantStatus(null);
    pushToast('Disconnected OpenRouter session', 'info');
  };

  /**
   * Builds a new StudioDocument from raw PDF bytes and extracts text blocks + PostScript font names for every page.
   */
  const createDocumentFromPdfBytes = useCallback(
    async (bytes: Uint8Array, title: string): Promise<StudioDocument> => {
      const sourceId = createId('src');
      const meta = await getSourcePageMeta(sourceId, bytes);
      const pages: PageDescriptor[] = [];

      for (const m of meta) {
        let blocks: TextBlock[] = [];
        try {
          blocks = await extractPageTextBlocks(sourceId, bytes, m.pageNumber, 0);
        } catch {
          blocks = [];
        }
        pages.push({
          id: createId('pg'),
          sourceId,
          sourcePageNumber: m.pageNumber,
          rotation: 0,
          width: m.width,
          height: m.height,
          textBlocks: blocks,
          textExtracted: true,
          overlays: [],
        });
      }

      const now = Date.now();
      return {
        id: createId('doc'),
        title: title.replace(/\.pdf$/i, ''),
        createdAt: now,
        updatedAt: now,
        pages,
        sources: {
          [sourceId]: { id: sourceId, name: title, bytes },
        },
      };
    },
    []
  );

  const activateDocument = useCallback((nextDoc: StudioDocument) => {
    setDoc(nextDoc);
    setPastPages([]);
    setFuturePages([]);
    setSelection(null);
    setEditingBlockId(null);
    setActivePageId(nextDoc.pages[0]?.id || null);
    setFindQuery('');
    setAssistantMessages([]);
    setAssistantError(null);
  }, []);

  const loadSamplePdf = useCallback(
    async (sampleId: string, silent = false) => {
      try {
        setBootLoading(true);
        const def = SAMPLE_PDF_CATALOG.find((s) => s.id === sampleId) || SAMPLE_PDF_CATALOG[0];
        const bytes = await generateSamplePdfBytes(def.id);
        const built = await createDocumentFromPdfBytes(bytes, def.title);
        activateDocument(built);
        await saveDocumentToDb(built);
        await refreshRecentSummaries();
        if (!silent) {
          pushToast(`Loaded sample: ${def.title}`, 'success');
        }
      } catch {
        pushToast('Could not generate sample document', 'error');
      } finally {
        setBootLoading(false);
      }
    },
    [activateDocument, createDocumentFromPdfBytes, pushToast, refreshRecentSummaries]
  );

  // Initial startup: load saved signatures, custom fonts, + most recent draft or default sample PDF
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [sigs, fonts, summaries] = await Promise.all([
          listSavedSignatures(),
          listCustomFonts(),
          listDocumentSummaries(),
        ]);
        if (!mounted) return;
        setSavedSignatures(sigs);
        setCustomFonts(fonts);
        setRecentDocs(summaries);
        await Promise.all(fonts.map((f) => registerCustomFontInBrowser(f)));

        if (summaries.length > 0) {
          const latest = await loadDocumentFromDb(summaries[0].id);
          if (mounted && latest && latest.pages.length > 0) {
            activateDocument(latest);
            setBootLoading(false);
            return;
          }
        }
        await loadSamplePdf('sample-proposal', true);
      } catch {
        if (mounted) {
          await loadSamplePdf('sample-proposal', true);
        }
      }
    })();

    return () => {
      mounted = false;
      clearPdfJsCache();
    };
  }, []);

  // Live Document Font Audit
  const fontAudit = useMemo(() => {
    if (!doc) return [];
    return buildDocumentFontAudit(doc, customFonts);
  }, [doc, customFonts]);

  // Custom Font Upload Handler (.ttf / .otf)
  const triggerUploadFont = (targetPdfFamily?: string) => {
    pendingFontBindFamilyRef.current = targetPdfFamily;
    fontInputRef.current?.click();
  };

  const handleCustomFontFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const rawBase = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, '').replace(/[-_]+/g, ' ').trim();
      const targetFamily = pendingFontBindFamilyRef.current;
      const familyName = targetFamily || rawBase || 'Custom Font';

      const asset: CustomFontAsset = {
        id: createId('fnt'),
        familyName,
        fileName: file.name,
        boundPdfFamilies: targetFamily ? [targetFamily] : [familyName],
        bytes,
        createdAt: Date.now(),
      };

      await registerCustomFontInBrowser(asset);
      await saveCustomFontToDb(asset);
      const updatedFonts = await listCustomFonts();
      setCustomFonts(updatedFonts);
      pushToast(
        targetFamily
          ? `Embedded "${file.name}" for ${targetFamily}`
          : `Installed studio font "${familyName}"`,
        'success'
      );
    } catch {
      pushToast('Could not load font file. Please use a valid .ttf or .otf file.', 'error');
    } finally {
      pendingFontBindFamilyRef.current = undefined;
    }
  };

  const handleDeleteCustomFont = async (fontId: string) => {
    await deleteCustomFontFromDb(fontId);
    setCustomFonts(await listCustomFonts());
    pushToast('Removed uploaded font', 'info');
  };

  const handleInstallHybridFont = async (params: {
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
  }) => {
    const existing = await listCustomFonts();
    const targetLower = params.targetPdfFamily.toLowerCase();
    const removedIds: string[] = [];
    for (const prev of existing) {
      if (
        prev.fileName.endsWith('-Hybrid.otf') &&
        (prev.familyName.toLowerCase() === targetLower ||
          prev.boundPdfFamilies.some((bf) => bf.toLowerCase() === targetLower))
      ) {
        await deleteCustomFontFromDb(prev.id);
        removedIds.push(prev.id);
      }
    }

    unregisterCustomFontFamilyFromBrowser(params.familyName, removedIds);

    const facesToInstall =
      params.faces && params.faces.length > 0
        ? params.faces
        : [
            {
              fileName: params.fileName,
              bytes: params.bytes,
              fontWeight: 400,
              fontStyle: 'normal' as const,
            },
          ];

    const boundFamilies = Array.from(new Set([params.targetPdfFamily, params.familyName]));
    const now = Date.now();
    for (let i = 0; i < facesToInstall.length; i++) {
      const f = facesToInstall[i];
      const asset: CustomFontAsset = {
        id: createId('fnt'),
        familyName: params.familyName,
        fileName: f.fileName,
        boundPdfFamilies: boundFamilies,
        bytes: f.bytes,
        createdAt: now + i,
        fontWeight: f.fontWeight,
        fontStyle: f.fontStyle,
      };
      await registerCustomFontInBrowser(asset);
      await saveCustomFontToDb(asset);
    }

    const updatedFonts = await listCustomFonts();
    setCustomFonts(updatedFonts);
    const weightSummary =
      facesToInstall.length > 1 ? `${facesToInstall.length} styles (Regular, Bold, Italic)` : params.fileName;
    pushToast(`Installed hybrid font family for ${params.targetPdfFamily} (${weightSummary})`, 'success');
  };

  const handleLoadCustomFontDemoPdf = async () => {
    try {
      const bytes = await generateCustomFontDemoPdfBytes();
      const built = await createDocumentFromPdfBytes(bytes, 'Meridian Brand Guidelines (Custom Font)');
      activateDocument(built);
      await saveDocumentToDb(built);
      await refreshRecentSummaries();
      pushToast('Loaded demo PDF with embedded custom font subset (MeridianBrand)', 'success');
    } catch {
      pushToast('Could not generate custom-font demo PDF', 'error');
    }
  };

  // Debounced IndexedDB Auto-Save whenever document changes
  useEffect(() => {
    if (!doc) return;
    setSaveStatus('saving');
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(async () => {
      await saveDocumentToDb(doc);
      await refreshRecentSummaries();
      setSaveStatus('saved');
    }, 600);

    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [doc, refreshRecentSummaries]);

  // Helper to mutate doc.pages with optional Undo history recording
  const mutatePages = useCallback(
    (updater: (pages: PageDescriptor[]) => PageDescriptor[], recordHistory = true) => {
      setDoc((prev) => {
        if (!prev) return prev;
        if (recordHistory) {
          setPastPages((hist) => [...hist.slice(-(MAX_HISTORY - 1)), clonePages(prev.pages)]);
          setFuturePages([]);
        }
        const nextPages = updater(prev.pages);
        return {
          ...prev,
          updatedAt: Date.now(),
          pages: nextPages,
        };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (!doc || pastPages.length === 0) return;
    const previous = pastPages[pastPages.length - 1];
    setPastPages((p) => p.slice(0, -1));
    setFuturePages((f) => [clonePages(doc.pages), ...f.slice(0, MAX_HISTORY - 1)]);
    setDoc((prev) => (prev ? { ...prev, pages: previous, updatedAt: Date.now() } : prev));
    setEditingBlockId(null);
  }, [doc, pastPages]);

  const handleRedo = useCallback(() => {
    if (!doc || futurePages.length === 0) return;
    const next = futurePages[0];
    setFuturePages((f) => f.slice(1));
    setPastPages((p) => [...p.slice(-(MAX_HISTORY - 1)), clonePages(doc.pages)]);
    setDoc((prev) => (prev ? { ...prev, pages: next, updatedAt: Date.now() } : prev));
    setEditingBlockId(null);
  }, [doc, futurePages]);

  // --- TEXT BLOCK HANDLERS ---
  const handleUpdateTextBlock = useCallback(
    (
      pageId: string,
      blockId: string,
      patch: Partial<TextBlock>,
      recordHistory = true
    ) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId
              ? p
              : {
                  ...p,
                  textBlocks: p.textBlocks.map((b) =>
                    b.id === blockId ? { ...b, ...patch } : b
                  ),
                }
          ),
        recordHistory
      );
    },
    [mutatePages]
  );

  const handleAddTextBlock = useCallback(
    (pageId: string, block: TextBlock) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId ? p : { ...p, textBlocks: [...p.textBlocks, block] }
          ),
        true
      );
    },
    [mutatePages]
  );

  const handleDeleteTextBlock = useCallback(
    (pageId: string, blockId: string) => {
      mutatePages(
        (pages) =>
          pages.map((p) => {
            if (p.id !== pageId) return p;
            const target = p.textBlocks.find((b) => b.id === blockId);
            if (!target) return p;
            if (target.isOriginal) {
              return {
                ...p,
                textBlocks: p.textBlocks.map((b) =>
                  b.id === blockId ? { ...b, text: '', isModified: true } : b
                ),
              };
            }
            return {
              ...p,
              textBlocks: p.textBlocks.filter((b) => b.id !== blockId),
            };
          }),
        true
      );
      setSelection(null);
      setEditingBlockId(null);
    },
    [mutatePages]
  );

  const handleRevertTextBlock = useCallback(
    (pageId: string, blockId: string) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId
              ? p
              : {
                  ...p,
                  textBlocks: p.textBlocks.map((b) =>
                    b.id === blockId
                      ? {
                          ...b,
                          text: b.originalText,
                          x: b.originalRect.x,
                          y: b.originalRect.y,
                          width: b.originalRect.width,
                          height: b.originalRect.height,
                          style: { ...b.originalStyle },
                          isModified: false,
                        }
                      : b
                  ),
                }
          ),
        true
      );
      setEditingBlockId(null);
      pushToast('Reverted block to original PDF text', 'info');
    },
    [mutatePages, pushToast]
  );

  const handleDuplicateTextBlock = useCallback(
    (pageId: string, blockId: string) => {
      if (!doc) return;
      const page = doc.pages.find((p) => p.id === pageId);
      const source = page?.textBlocks.find((b) => b.id === blockId);
      if (!source) return;
      const copy: TextBlock = {
        ...source,
        id: createId('tb'),
        isOriginal: false,
        isModified: true,
        originalLineRects: [],
        x: Math.min(page!.width - 40, source.x + 16),
        y: Math.min(page!.height - 24, source.y + 18),
        style: { ...source.style, backgroundColor: 'transparent' },
      };
      handleAddTextBlock(pageId, copy);
      setSelection({ pageId, kind: 'textBlock', itemId: copy.id });
    },
    [doc, handleAddTextBlock]
  );

  const handleSampledColors = useCallback(
    (pageId: string, colors: Map<string, { bg: string; fg: string }>) => {
      setDoc((prev) => {
        if (!prev) return prev;
        let changed = false;
        const nextPages = prev.pages.map((p) => {
          if (p.id !== pageId) return p;
          const nextBlocks = p.textBlocks.map((b) => {
            const sample = colors.get(b.id);
            if (!sample) return b;
            const needsBgUpdate = b.style.sampledBackgroundColor !== sample.bg;
            const needsFgUpdate = !b.isModified && b.style.color !== sample.fg;
            if (!needsBgUpdate && !needsFgUpdate) return b;
            changed = true;
            return {
              ...b,
              originalStyle: {
                ...b.originalStyle,
                sampledBackgroundColor: sample.bg,
                color: sample.fg,
              },
              style: {
                ...b.style,
                sampledBackgroundColor: sample.bg,
                color: b.isModified ? b.style.color : sample.fg,
              },
            };
          });
          return { ...p, textBlocks: nextBlocks };
        });
        return changed ? { ...prev, pages: nextPages } : prev;
      });
    },
    []
  );

  // --- OVERLAY HANDLERS ---
  const handleAddOverlay = useCallback(
    (pageId: string, overlay: OverlayItem) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId ? p : { ...p, overlays: [...p.overlays, overlay] }
          ),
        true
      );
    },
    [mutatePages]
  );

  const handleUpdateOverlay = useCallback(
    (
      pageId: string,
      overlayId: string,
      patch: Partial<OverlayItem>,
      recordHistory = true
    ) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId
              ? p
              : {
                  ...p,
                  overlays: p.overlays.map((o) =>
                    o.id === overlayId ? ({ ...o, ...patch } as OverlayItem) : o
                  ),
                }
          ),
        recordHistory
      );
    },
    [mutatePages]
  );

  const handleDeleteOverlay = useCallback(
    (pageId: string, overlayId: string) => {
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId
              ? p
              : { ...p, overlays: p.overlays.filter((o) => o.id !== overlayId) }
          ),
        true
      );
      setSelection(null);
    },
    [mutatePages]
  );

  const handleApplySimilarFont = useCallback(
    (targetPdfFamily: string, similarGoogleFamily: string) => {
      ensureGoogleFontLoaded(similarGoogleFamily);
      const targetLower = targetPdfFamily.toLowerCase();
      mutatePages(
        (pages) =>
          pages.map((p) => ({
            ...p,
            textBlocks: p.textBlocks.map((b) => {
              const blockFam = (b.style.customFontFamily || b.detectedFontFamily || '').toLowerCase();
              if (blockFam !== targetLower) return b;
              return {
                ...b,
                isModified: true,
                style: {
                  ...b.style,
                  customFontId: undefined,
                  customFontFamily: similarGoogleFamily,
                },
              };
            }),
          })),
        true
      );
      pushToast(`Applied similar font ${similarGoogleFamily} for ${targetPdfFamily}`, 'success');
    },
    [mutatePages, pushToast]
  );

  // --- ASSISTANT RUN & DIFF APPLICATION ---
  const scrollToPage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    const el = viewportRef.current?.querySelector(`[data-page-id="${pageId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  const activePageIndex = useMemo(() => {
    if (!doc) return 0;
    const idx = doc.pages.findIndex((p) => p.id === activePageId);
    return idx >= 0 ? idx : 0;
  }, [doc, activePageId]);

  const activePage = doc?.pages[activePageIndex] || null;

  const handleRunAssistant = async (params: {
    action: 'summarize' | 'edit' | 'chat';
    prompt: string;
    scope: 'selected' | 'page' | 'document';
  }) => {
    if (!doc || assistantBusy) return;
    setAssistantError(null);

    const blocksToSend: Array<{ id: string; pageId: string; pageNumber: number; text: string }> = [];

    if (params.scope === 'selected' && selection?.kind === 'textBlock') {
      const pgIdx = doc.pages.findIndex((p) => p.id === selection.pageId);
      const pg = doc.pages[pgIdx];
      const blk = pg?.textBlocks.find((b) => b.id === selection.itemId);
      if (pg && blk && blk.text.trim()) {
        blocksToSend.push({
          id: blk.id,
          pageId: pg.id,
          pageNumber: pgIdx + 1,
          text: blk.text,
        });
      }
    } else if (params.scope === 'page' && activePage) {
      activePage.textBlocks.forEach((b) => {
        if (b.text.trim()) {
          blocksToSend.push({
            id: b.id,
            pageId: activePage.id,
            pageNumber: activePageIndex + 1,
            text: b.text,
          });
        }
      });
    } else {
      doc.pages.forEach((p, idx) => {
        p.textBlocks.forEach((b) => {
          if (b.text.trim()) {
            blocksToSend.push({
              id: b.id,
              pageId: p.id,
              pageNumber: idx + 1,
              text: b.text,
            });
          }
        });
      });
    }

    if (blocksToSend.length === 0) {
      setAssistantError('No text blocks were found in the selected scope.');
      return;
    }

    const userMsg: AssistantMessage = {
      id: createId('msg'),
      role: 'user',
      action: params.action,
      content: params.prompt,
      createdAt: Date.now(),
    };
    setAssistantMessages((prev) => [...prev, userMsg]);
    setAssistantBusy(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (openrouterSessionToken) {
        headers.Authorization = `Bearer ${openrouterSessionToken}`;
      }

      const res = await fetch('/api/assistant/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: params.action,
          prompt: params.prompt,
          provider: assistantProvider,
          model: assistantProvider === 'openrouter' ? openrouterModel : undefined,
          scope: params.scope,
          documentTitle: doc.title,
          blocks: blocksToSend,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        providerUsed?: string;
        modelUsed?: string;
        reply?: string;
        edits?: Array<{
          blockId: string;
          pageId: string;
          pageNumber: number;
          reason: string;
          originalText: string;
          proposedText: string;
        }>;
      };

      if (!res.ok) {
        setAssistantError(data.error || `Assistant error (${res.status}).`);
        return;
      }

      const edits: ProposedAiEdit[] = (data.edits || []).map((e) => ({
        id: createId('ed'),
        ...e,
        status: 'pending',
      }));

      const replyMsg: AssistantMessage = {
        id: createId('msg'),
        role: 'assistant',
        action: params.action,
        content: data.reply || 'Done.',
        providerLabel:
          data.providerUsed === 'openrouter'
            ? `OpenRouter · ${data.modelUsed}`
            : 'Built-in Assistant',
        edits,
        createdAt: Date.now(),
      };
      setAssistantMessages((prev) => [...prev, replyMsg]);
    } catch {
      setAssistantError('Network error while contacting the assistant server.');
    } finally {
      setAssistantBusy(false);
    }
  };

  const handleApplyAiEdit = (messageId: string, edit: ProposedAiEdit) => {
    handleUpdateTextBlock(
      edit.pageId,
      edit.blockId,
      { text: edit.proposedText, isModified: true },
      true
    );
    setAssistantMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId
          ? m
          : {
              ...m,
              edits: m.edits?.map((e) =>
                e.id === edit.id ? { ...e, status: 'applied' } : e
              ),
            }
      )
    );
    scrollToPage(edit.pageId);
    setSelection({ pageId: edit.pageId, kind: 'textBlock', itemId: edit.blockId });
    pushToast(`Applied edit on Page ${edit.pageNumber}`, 'success');
  };

  const handleDismissAiEdit = (messageId: string, editId: string) => {
    setAssistantMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId
          ? m
          : {
              ...m,
              edits: m.edits?.map((e) =>
                e.id === editId ? { ...e, status: 'dismissed' } : e
              ),
            }
      )
    );
  };

  const handleApplyAllAiEdits = (messageId: string) => {
    const targetMsg = assistantMessages.find((m) => m.id === messageId);
    const pending = (targetMsg?.edits || []).filter((e) => e.status === 'pending');
    if (pending.length === 0) return;

    const patchByKey = new Map<string, string>();
    pending.forEach((e) => patchByKey.set(`${e.pageId}::${e.blockId}`, e.proposedText));

    mutatePages(
      (pages) =>
        pages.map((p) => ({
          ...p,
          textBlocks: p.textBlocks.map((b) => {
            const proposed = patchByKey.get(`${p.id}::${b.id}`);
            if (proposed === undefined) return b;
            return { ...b, text: proposed, isModified: true };
          }),
        })),
      true
    );

    setAssistantMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId
          ? m
          : {
              ...m,
              edits: m.edits?.map((e) =>
                e.status === 'pending' ? { ...e, status: 'applied' } : e
              ),
            }
      )
    );
    pushToast(`Applied ${pending.length} edits to PDF`, 'success');
  };

  const handleAddSummaryAsNote = (summaryText: string) => {
    if (!doc || !doc.pages[0]) return;
    const targetPage = activePage || doc.pages[0];
    const note: NoteOverlay = {
      id: createId('note'),
      type: 'note',
      x: Math.max(28, targetPage.width - 36),
      y: 36,
      color: '#1D4ED8',
      author: 'Folio Assistant',
      content: summaryText,
      createdAt: Date.now(),
    };
    handleAddOverlay(targetPage.id, note);
    setSelection({ pageId: targetPage.id, kind: 'overlay', itemId: note.id });
    pushToast('Pinned summary as sticky note on page', 'success');
  };

  // --- PAGE ORGANIZER HANDLERS ---
  const handleReorderPages = useCallback(
    (fromIdx: number, toIdx: number) => {
      mutatePages((pages) => {
        const next = [...pages];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        return next;
      }, true);
    },
    [mutatePages]
  );

  const handleRotatePages = useCallback(
    async (pageIds: string[], delta: 90 | -90) => {
      if (!doc) return;
      const idSet = new Set(pageIds);
      const updated = await Promise.all(
        doc.pages.map(async (p) => {
          if (!idSet.has(p.id)) return p;
          const nextRot = (((p.rotation + delta) % 360) + 360) % 360 as RotationAngle;
          const nextW = p.height;
          const nextH = p.width;

          let nextBlocks = p.textBlocks;
          if (p.sourceId && doc.sources[p.sourceId]) {
            try {
              const extracted = await extractPageTextBlocks(
                p.sourceId,
                doc.sources[p.sourceId].bytes,
                p.sourcePageNumber,
                nextRot
              );
              const userAdded = p.textBlocks.filter((b) => !b.isOriginal);
              nextBlocks = [...extracted, ...userAdded];
            } catch {
              // Keep existing blocks if extraction fails
            }
          }

          return {
            ...p,
            rotation: nextRot,
            width: nextW,
            height: nextH,
            textBlocks: nextBlocks,
          };
        })
      );
      mutatePages(() => updated, true);
      pushToast(`Rotated ${pageIds.length} ${pageIds.length === 1 ? 'page' : 'pages'}`, 'info');
    },
    [doc, mutatePages, pushToast]
  );

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      mutatePages((pages) => {
        const idx = pages.findIndex((p) => p.id === pageId);
        if (idx === -1) return pages;
        const orig = pages[idx];
        const clone: PageDescriptor = {
          ...clonePages([orig])[0],
          id: createId('pg'),
        };
        const next = [...pages];
        next.splice(idx + 1, 0, clone);
        return next;
      }, true);
      pushToast('Duplicated page', 'info');
    },
    [mutatePages, pushToast]
  );

  const handleDeletePages = useCallback(
    (pageIds: string[]) => {
      if (!doc || doc.pages.length - pageIds.length < 1) {
        pushToast('Document must contain at least one page', 'warning');
        return;
      }
      const removeSet = new Set(pageIds);
      mutatePages((pages) => pages.filter((p) => !removeSet.has(p.id)), true);
      setSelection(null);
      setEditingBlockId(null);
      pushToast(`Removed ${pageIds.length} ${pageIds.length === 1 ? 'page' : 'pages'}`, 'info');
    },
    [doc, mutatePages, pushToast]
  );

  const handleInsertBlankPage = useCallback(
    (afterIndex?: number) => {
      const blank: PageDescriptor = {
        id: createId('pg'),
        sourceId: null,
        sourcePageNumber: 0,
        rotation: 0,
        width: 612,
        height: 792,
        textBlocks: [],
        textExtracted: true,
        overlays: [],
      };
      mutatePages((pages) => {
        const next = [...pages];
        const insertAt = afterIndex !== undefined ? afterIndex + 1 : next.length;
        next.splice(insertAt, 0, blank);
        return next;
      }, true);
      setActivePageId(blank.id);
      pushToast('Inserted blank Letter page', 'success');
    },
    [mutatePages, pushToast]
  );

  // --- FILE OPEN / MERGE / IMAGE / EXPORT ---
  const handleOpenPdfFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        pushToast('Please select a valid .pdf file', 'error');
        return;
      }
      try {
        setBootLoading(true);
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const built = await createDocumentFromPdfBytes(bytes, file.name);
        activateDocument(built);
        await saveDocumentToDb(built);
        await refreshRecentSummaries();
        pushToast(`Opened ${file.name} (${built.pages.length} pages)`, 'success');
      } catch {
        pushToast('Could not parse this PDF file', 'error');
      } finally {
        setBootLoading(false);
      }
    },
    [activateDocument, createDocumentFromPdfBytes, pushToast, refreshRecentSummaries]
  );

  const handleMergePdfFile = useCallback(
    async (file: File) => {
      if (!doc) return;
      try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const sourceId = createId('src');
        const meta = await getSourcePageMeta(sourceId, bytes);
        const appended: PageDescriptor[] = [];

        for (const m of meta) {
          let blocks: TextBlock[] = [];
          try {
            blocks = await extractPageTextBlocks(sourceId, bytes, m.pageNumber, 0);
          } catch {
            blocks = [];
          }
          appended.push({
            id: createId('pg'),
            sourceId,
            sourcePageNumber: m.pageNumber,
            rotation: 0,
            width: m.width,
            height: m.height,
            textBlocks: blocks,
            textExtracted: true,
            overlays: [],
          });
        }

        setPastPages((hist) => [...hist.slice(-(MAX_HISTORY - 1)), clonePages(doc.pages)]);
        setFuturePages([]);
        setDoc((prev) =>
          prev
            ? {
                ...prev,
                updatedAt: Date.now(),
                sources: {
                  ...prev.sources,
                  [sourceId]: { id: sourceId, name: file.name, bytes },
                },
                pages: [...prev.pages, ...appended],
              }
            : prev
        );
        pushToast(`Merged ${appended.length} pages from ${file.name}`, 'success');
      } catch {
        pushToast('Could not merge selected PDF file', 'error');
      }
    },
    [doc, pushToast]
  );

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        setPendingAsset({
          kind: 'image',
          dataUrl,
          aspectRatio: (img.naturalWidth || 300) / Math.max(1, img.naturalHeight || 200),
          label: file.name,
        });
        setMode('insert');
        setActiveTool('image');
        pushToast('Click anywhere on a page to place your image', 'info');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleExportPdf = useCallback(
    async (pageIdsSubset?: string[]) => {
      if (!doc) return;
      try {
        setExporting(true);
        const filter = pageIdsSubset ? new Set(pageIdsSubset) : undefined;
        const bytes = await exportStudioDocumentToPdf(doc, filter, customFonts);
        const suffix = pageIdsSubset ? ` (extracted ${pageIdsSubset.length}p)` : '';
        triggerPdfDownload(bytes, `${doc.title || 'document'}${suffix}.pdf`);
        pushToast(
          pageIdsSubset
            ? `Extracted ${pageIdsSubset.length} pages to PDF`
            : `Exported ${doc.title}.pdf`,
          'success'
        );
      } catch {
        pushToast('Export failed — please try again', 'error');
      } finally {
        setExporting(false);
      }
    },
    [doc, customFonts, pushToast]
  );

  // --- FIND & REPLACE ENGINE ---
  const searchMatches = useMemo<SearchMatch[]>(() => {
    if (!doc || !findQuery.trim()) return [];
    const q = matchCase ? findQuery : findQuery.toLowerCase();
    const matches: SearchMatch[] = [];

    doc.pages.forEach((p, pageIndex) => {
      p.textBlocks.forEach((b) => {
        const hay = matchCase ? b.text : b.text.toLowerCase();
        let start = 0;
        while (start < hay.length) {
          const found = hay.indexOf(q, start);
          if (found === -1) break;
          matches.push({
            pageId: p.id,
            pageIndex,
            blockId: b.id,
            startIndex: found,
            length: findQuery.length,
          });
          start = found + Math.max(1, q.length);
        }
      });
    });

    return matches;
  }, [doc, findQuery, matchCase]);

  const safeMatchIndex =
    searchMatches.length > 0 ? activeMatchIndex % searchMatches.length : 0;
  const activeSearchMatch = searchMatches[safeMatchIndex] || null;

  useEffect(() => {
    if (activeSearchMatch) {
      scrollToPage(activeSearchMatch.pageId);
    }
  }, [activeSearchMatch?.pageId, activeSearchMatch?.blockId, scrollToPage]);

  const handleReplaceOne = () => {
    if (!doc || !activeSearchMatch) return;
    const page = doc.pages.find((p) => p.id === activeSearchMatch.pageId);
    const block = page?.textBlocks.find((b) => b.id === activeSearchMatch.blockId);
    if (!page || !block) return;

    const before = block.text.slice(0, activeSearchMatch.startIndex);
    const after = block.text.slice(activeSearchMatch.startIndex + activeSearchMatch.length);
    handleUpdateTextBlock(
      page.id,
      block.id,
      { text: `${before}${replaceText}${after}`, isModified: true },
      true
    );
    pushToast('Replaced 1 occurrence', 'success');
  };

  const handleReplaceAll = () => {
    if (!doc || !findQuery.trim() || searchMatches.length === 0) return;
    const count = searchMatches.length;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, matchCase ? 'g' : 'gi');

    mutatePages(
      (pages) =>
        pages.map((p) => ({
          ...p,
          textBlocks: p.textBlocks.map((b) => {
            if (!regex.test(b.text)) return b;
            regex.lastIndex = 0;
            return {
              ...b,
              text: b.text.replace(regex, replaceText),
              isModified: true,
            };
          }),
        })),
      true
    );
    pushToast(`Replaced ${count} occurrence${count === 1 ? '' : 's'}`, 'success');
  };

  // Global Note Numbering Map
  const noteNumbersById = useMemo(() => {
    const map = new Map<string, number>();
    if (!doc) return map;
    let counter = 1;
    for (const p of doc.pages) {
      for (const o of p.overlays) {
        if (o.type === 'note') {
          map.set(o.id, counter++);
        }
      }
    }
    return map;
  }, [doc]);

  // Eyedropper pick handler
  const handleEyedropperPick = (hex: string) => {
    setEyedropperActive(false);
    if (selection?.kind === 'textBlock' && doc) {
      const page = doc.pages.find((p) => p.id === selection.pageId);
      const block = page?.textBlocks.find((b) => b.id === selection.itemId);
      if (page && block) {
        handleUpdateTextBlock(
          page.id,
          block.id,
          { style: { ...block.style, color: hex }, isModified: true },
          true
        );
      }
    } else {
      setToolDefaults((prev) => ({ ...prev, textColor: hex, inkColor: hex, shapeStrokeColor: hex }));
    }
    pushToast(`Sampled color ${hex}`, 'info');
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === 'Escape') {
        setEyedropperActive(false);
        setPendingAsset(null);
        setEditingBlockId(null);
        setSignatureModalOpen(false);
        setFindOpen(false);
        return;
      }

      if (inInput) return;

      if ((e.key === 'Backspace' || e.key === 'Delete') && selection) {
        e.preventDefault();
        if (selection.kind === 'textBlock') {
          handleDeleteTextBlock(selection.pageId, selection.itemId);
        } else {
          handleDeleteOverlay(selection.pageId, selection.itemId);
        }
        return;
      }

      if (
        selection &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        doc
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const page = doc.pages.find((p) => p.id === selection.pageId);
        if (!page) return;

        if (selection.kind === 'textBlock') {
          const b = page.textBlocks.find((tb) => tb.id === selection.itemId);
          if (b) {
            handleUpdateTextBlock(
              page.id,
              b.id,
              { x: Math.max(0, b.x + dx), y: Math.max(0, b.y + dy), isModified: true },
              true
            );
          }
        } else {
          const o = page.overlays.find((ov) => ov.id === selection.itemId);
          if (o && o.type !== 'ink') {
            handleUpdateOverlay(
              page.id,
              o.id,
              { x: Math.max(0, o.x + dx), y: Math.max(0, o.y + dy) },
              true
            );
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    doc,
    selection,
    handleUndo,
    handleRedo,
    handleDeleteTextBlock,
    handleDeleteOverlay,
    handleUpdateTextBlock,
    handleUpdateOverlay,
  ]);

  const handleFitWidth = () => {
    const vp = viewportRef.current;
    const pg = doc?.pages.find((p) => p.id === activePageId) || doc?.pages[0];
    if (!vp || !pg) return;
    const avail = Math.max(320, vp.clientWidth - 96);
    const ideal = Math.max(0.5, Math.min(2.2, Math.round((avail / pg.width) * 100) / 100));
    setZoom(ideal);
  };

  const handleModeSwitch = (nextMode: StudioMode) => {
    setMode(nextMode);
    setPendingAsset(null);
    setEyedropperActive(false);
    if (nextMode === 'edit') setActiveTool('editText');
    else if (nextMode === 'annotate') setActiveTool('highlight');
    else if (nextMode === 'insert') setActiveTool('select');
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDragOverFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOverFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOverFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleOpenPdfFile(file);
      }}
      className="h-screen w-screen flex flex-col overflow-hidden bg-[#EEF0F4] text-[#111827]"
    >
      {/* Hidden native file inputs */}
      <input
        ref={openPdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleOpenPdfFile(f);
        }}
        className="hidden"
      />
      <input
        ref={mergePdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleMergePdfFile(f);
        }}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleImageFileSelect}
        className="hidden"
      />
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        onChange={handleCustomFontFileChange}
        className="hidden"
      />

      {/* TOP BAR CONTRACT: Clean single-row, 3-zone header */}
      <header className="h-[52px] bg-white border-b border-[#E2E5EC] px-5 flex items-center justify-between gap-8 shrink-0 z-30">
        {/* Zone 1: Brand wordmark + editable document name */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-[17px] font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            Folio
          </span>
          {doc && (
            <>
              <span className="text-[#CBD5E1] select-none" aria-hidden="true">
                /
              </span>
              <input
                type="text"
                value={doc.title}
                onChange={(e) =>
                  setDoc((prev) =>
                    prev ? { ...prev, title: e.target.value, updatedAt: Date.now() } : prev
                  )
                }
                aria-label="Document filename"
                className="text-sm font-medium text-[#374151] hover:text-[#111827] bg-transparent hover:bg-[#F8F9FB] focus:bg-white border border-transparent focus:border-[#1D4ED8] rounded px-1.5 py-0.5 truncate max-w-[220px] focus:outline-none transition-colors"
              />
              <span className="hidden sm:inline text-[11px] text-[#6B7280] whitespace-nowrap shrink-0">
                {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
              </span>
            </>
          )}
        </div>

        {/* Zone 2: Clean single-line Studio Mode Tabs */}
        <nav className="flex items-center gap-6 h-full" aria-label="Editor workspace modes">
          {(
            [
              { id: 'edit', label: 'Edit' },
              { id: 'annotate', label: 'Annotate' },
              { id: 'insert', label: 'Sign & Insert' },
              { id: 'organize', label: 'Organize Pages' },
              {
                id: 'fonts',
                label:
                  fontAudit.filter((f) => f.status === 'missing').length > 0
                    ? `Missing Fonts (${fontAudit.filter((f) => f.status === 'missing').length})`
                    : 'Missing Fonts',
              },
            ] as Array<{ id: StudioMode; label: string }>
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeSwitch(item.id)}
                className={`h-full text-[13px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center ${
                  active
                    ? 'border-[#1D4ED8] text-[#111827]'
                    : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            disabled={!doc || exporting}
            onClick={() => handleExportPdf()}
            className="h-9 px-4 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{exporting ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </header>

      {/* SECONDARY CONTEXTUAL STUDIO TOOLBAR */}
      {doc && (
        <StudioToolbar
          mode={mode}
          activeTool={activeTool}
          zoom={zoom}
          canUndo={pastPages.length > 0}
          canRedo={futurePages.length > 0}
          leftRailOpen={leftRailOpen}
          rightInspectorOpen={rightInspectorOpen}
          activePageIndex={activePageIndex}
          totalPages={doc.pages.length}
          findOpen={findOpen}
          onSelectTool={(t) => {
            setActiveTool(t);
            if (t !== 'signature' && t !== 'image') setPendingAsset(null);
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onZoomChange={setZoom}
          onFitWidth={handleFitWidth}
          onToggleLeftRail={() => setLeftRailOpen((v) => !v)}
          onToggleRightInspector={() => setRightInspectorOpen((v) => !v)}
          onToggleFind={() => setFindOpen((v) => !v)}
          onTriggerOpenPdf={() => openPdfInputRef.current?.click()}
          onOpenSignatureModal={() => setSignatureModalOpen(true)}
          onTriggerImageUpload={() => imageInputRef.current?.click()}
        />
      )}

      {/* MAIN STUDIO WORKSPACE */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {bootLoading || !doc ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-[#EEF0F4]">
            <Loader2 className="w-6 h-6 text-[#1D4ED8] animate-spin" />
            <p className="text-sm font-medium text-[#4B5563]">Preparing PDF studio...</p>
          </div>
        ) : mode === 'organize' ? (
          <OrganizePagesView
            doc={doc}
            onReorderPages={handleReorderPages}
            onRotatePages={handleRotatePages}
            onDuplicatePage={handleDuplicatePage}
            onDeletePages={handleDeletePages}
            onInsertBlankPage={handleInsertBlankPage}
            onTriggerMergePdf={() => mergePdfInputRef.current?.click()}
            onExtractSelected={(ids) => handleExportPdf(ids)}
            onOpenPageInEditor={(pageId) => {
              setMode('edit');
              setActiveTool('editText');
              window.setTimeout(() => scrollToPage(pageId), 60);
            }}
          />
        ) : mode === 'fonts' ? (
          <MissingFontsWorkspace
            doc={doc}
            fontAudit={fontAudit}
            customFonts={customFonts}
            assistantStatus={assistantStatus}
            openrouterSessionToken={openrouterSessionToken}
            onConnectOpenRouter={handleConnectOpenRouter}
            onInstallHybridFont={handleInstallHybridFont}
            onUploadFontForFamily={triggerUploadFont}
            onLoadCustomFontDemoPdf={handleLoadCustomFontDemoPdf}
            onTriggerOpenPdf={() => openPdfInputRef.current?.click()}
            onReturnToEditor={() => {
              setMode('edit');
              setActiveTool('editText');
            }}
          />
        ) : (
          <>
            {/* LEFT STUDIO RAIL (Pages / Notes / Fonts / Files) */}
            {leftRailOpen && (
              <LeftStudioRail
                doc={doc}
                activeTab={leftRailTab}
                activePageId={activePageId}
                recentDocs={recentDocs}
                noteNumbersById={noteNumbersById}
                fontAudit={fontAudit}
                customFonts={customFonts}
                onChangeTab={setLeftRailTab}
                onSelectPage={scrollToPage}
                onReorderPages={handleReorderPages}
                onRotatePage={(id, delta) => handleRotatePages([id], delta)}
                onDuplicatePage={handleDuplicatePage}
                onDeletePage={(id) => handleDeletePages([id])}
                onInsertBlankPage={() => handleInsertBlankPage()}
                onSelectNote={(pageId, noteId) => {
                  scrollToPage(pageId);
                  setSelection({ pageId, kind: 'overlay', itemId: noteId });
                }}
                onTriggerOpenPdf={() => openPdfInputRef.current?.click()}
                onTriggerMergePdf={() => mergePdfInputRef.current?.click()}
                onLoadSamplePdf={(sampleId) => loadSamplePdf(sampleId)}
                onLoadSavedDoc={async (docId) => {
                  const loaded = await loadDocumentFromDb(docId);
                  if (loaded) {
                    activateDocument(loaded);
                    pushToast(`Switched to ${loaded.title}`, 'info');
                  }
                }}
                onDeleteSavedDoc={async (docId) => {
                  await deleteDocumentFromDb(docId);
                  await refreshRecentSummaries();
                  pushToast('Deleted saved draft', 'info');
                }}
                onUploadFontForFamily={triggerUploadFont}
                onApplySimilarFont={handleApplySimilarFont}
                onDeleteCustomFont={handleDeleteCustomFont}
              />
            )}

            {/* CENTER CONTINUOUS DOCUMENT STAGE */}
            <main className="flex-1 relative flex flex-col min-w-0 overflow-hidden bg-[#EEF0F4]">
              {(pendingAsset || eyedropperActive) && (
                <div className="bg-[#111827] text-white px-4 py-2 text-xs flex items-center justify-between shrink-0 z-20">
                  <span>
                    {eyedropperActive
                      ? 'Eyedropper active — click anywhere on a PDF page to sample its color.'
                      : `Click anywhere on a PDF page to place your ${
                          pendingAsset?.kind === 'signature' ? 'signature' : 'image'
                        }.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingAsset(null);
                      setEyedropperActive(false);
                    }}
                    className="text-xs font-medium text-[#93C5FD] hover:text-white flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              )}

              <FindReplaceBar
                isOpen={findOpen}
                query={findQuery}
                replaceText={replaceText}
                matchCase={matchCase}
                totalMatches={searchMatches.length}
                activeMatchIndex={safeMatchIndex}
                onQueryChange={(q) => {
                  setFindQuery(q);
                  setActiveMatchIndex(0);
                }}
                onReplaceTextChange={setReplaceText}
                onToggleMatchCase={() => setMatchCase((v) => !v)}
                onPrev={() =>
                  setActiveMatchIndex((i) =>
                    searchMatches.length > 0
                      ? (i - 1 + searchMatches.length) % searchMatches.length
                      : 0
                  )
                }
                onNext={() =>
                  setActiveMatchIndex((i) =>
                    searchMatches.length > 0 ? (i + 1) % searchMatches.length : 0
                  )
                }
                onReplaceOne={handleReplaceOne}
                onReplaceAll={handleReplaceAll}
                onClose={() => setFindOpen(false)}
              />

              <div
                ref={viewportRef}
                onPointerDown={(e) => {
                  if (activeTool === 'hand' && viewportRef.current) {
                    panStateRef.current = {
                      startX: e.clientX,
                      startY: e.clientY,
                      scrollL: viewportRef.current.scrollLeft,
                      scrollT: viewportRef.current.scrollTop,
                    };
                  }
                }}
                onPointerMove={(e) => {
                  if (!panStateRef.current || !viewportRef.current) return;
                  const dx = e.clientX - panStateRef.current.startX;
                  const dy = e.clientY - panStateRef.current.startY;
                  viewportRef.current.scrollLeft = panStateRef.current.scrollL - dx;
                  viewportRef.current.scrollTop = panStateRef.current.scrollT - dy;
                }}
                onPointerUp={() => {
                  panStateRef.current = null;
                }}
                onPointerLeave={() => {
                  panStateRef.current = null;
                }}
                className={`flex-1 overflow-auto studio-scroll py-8 px-10 ${
                  activeTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                <div className="flex flex-col items-center gap-8 pb-16">
                  {doc.pages.map((page, idx) => {
                    const sourceBytes = page.sourceId
                      ? doc.sources[page.sourceId]?.bytes || null
                      : null;
                    const pageMatches = searchMatches.filter((m) => m.pageId === page.id);
                    return (
                      <div
                        key={page.id}
                        onPointerDownCapture={() => {
                          if (activePageId !== page.id) setActivePageId(page.id);
                        }}
                      >
                        <PdfPageCanvas
                          page={page}
                          pageIndex={idx}
                          sourceBytes={sourceBytes}
                          zoom={zoom}
                          activeTool={activeTool}
                          toolDefaults={toolDefaults}
                          selection={selection}
                          editingBlockId={editingBlockId}
                          eyedropperActive={eyedropperActive}
                          pendingAsset={pendingAsset}
                          searchMatches={pageMatches}
                          activeSearchMatch={activeSearchMatch}
                          noteNumbersById={noteNumbersById}
                          customFonts={customFonts}
                          highlightedBlockId={highlightedBlockId}
                          onSelect={setSelection}
                          onStartEditBlock={(pId, bId) => {
                            setActivePageId(pId);
                            setEditingBlockId(bId);
                          }}
                          onStopEditBlock={() => setEditingBlockId(null)}
                          onUpdateTextBlock={handleUpdateTextBlock}
                          onAddTextBlock={handleAddTextBlock}
                          onDeleteTextBlock={handleDeleteTextBlock}
                          onRevertTextBlock={handleRevertTextBlock}
                          onDuplicateTextBlock={handleDuplicateTextBlock}
                          onAddOverlay={handleAddOverlay}
                          onUpdateOverlay={handleUpdateOverlay}
                          onDeleteOverlay={handleDeleteOverlay}
                          onSampledColors={handleSampledColors}
                          onEyedropperPick={handleEyedropperPick}
                          onClearPendingAsset={() => setPendingAsset(null)}
                          onSelectTool={setActiveTool}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </main>

            {/* RIGHT DOCK: Inspector | Assistant */}
            {rightInspectorOpen && (
              <aside className="w-[304px] shrink-0 bg-white border-l border-[#E2E5EC] flex flex-col h-full overflow-hidden">
                <div className="grid grid-cols-2 border-b border-[#E2E5EC] shrink-0">
                  <button
                    type="button"
                    onClick={() => setRightDockTab('inspector')}
                    className={`h-10 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                      rightDockTab === 'inspector'
                        ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#EFF6FF]/40'
                        : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Inspector</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightDockTab('assistant')}
                    className={`h-10 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                      rightDockTab === 'assistant'
                        ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#EFF6FF]/40'
                        : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Assistant</span>
                  </button>
                </div>

                {rightDockTab === 'inspector' ? (
                  <FormatInspector
                    doc={doc}
                    activePage={activePage}
                    selection={selection}
                    activeTool={activeTool}
                    toolDefaults={toolDefaults}
                    eyedropperActive={eyedropperActive}
                    customFonts={customFonts}
                    fontAudit={fontAudit}
                    onToggleEyedropper={() => setEyedropperActive((v) => !v)}
                    onUpdateToolDefaults={(patch) =>
                      setToolDefaults((prev) => ({ ...prev, ...patch }))
                    }
                    onUpdateTextBlock={handleUpdateTextBlock}
                    onRevertTextBlock={handleRevertTextBlock}
                    onDuplicateTextBlock={handleDuplicateTextBlock}
                    onDeleteTextBlock={handleDeleteTextBlock}
                    onUpdateOverlay={handleUpdateOverlay}
                    onDeleteOverlay={handleDeleteOverlay}
                    onInsertBlankPage={() => handleInsertBlankPage()}
                    onTriggerMergePdf={() => mergePdfInputRef.current?.click()}
                    onExportPdf={() => handleExportPdf()}
                    onUploadFontForFamily={triggerUploadFont}
                    onOpenFontsAudit={() => {
                      setLeftRailOpen(true);
                      setLeftRailTab('fonts');
                    }}
                  />
                ) : (
                  <AssistantPanel
                    status={assistantStatus}
                    provider={assistantProvider}
                    selectedModel={openrouterModel}
                    hasSelectedBlock={selection?.kind === 'textBlock'}
                    activePageNumber={activePageIndex + 1}
                    totalPages={doc.pages.length}
                    messages={assistantMessages}
                    busy={assistantBusy}
                    error={assistantError}
                    onChangeProvider={setAssistantProvider}
                    onChangeModel={setOpenrouterModel}
                    onConnectOpenRouter={handleConnectOpenRouter}
                    onDisconnectOpenRouter={handleDisconnectOpenRouter}
                    onRunRequest={handleRunAssistant}
                    onApplyEdit={handleApplyAiEdit}
                    onDismissEdit={handleDismissAiEdit}
                    onApplyAllEdits={handleApplyAllAiEdits}
                    onFocusEditBlock={(pageId, blockId) => {
                      scrollToPage(pageId);
                      setSelection({ pageId, kind: 'textBlock', itemId: blockId });
                    }}
                    onHoverEditBlock={setHighlightedBlockId}
                    onCopySummary={async (text) => {
                      try {
                        await navigator.clipboard.writeText(text);
                        pushToast('Copied summary to clipboard', 'success');
                      } catch {
                        pushToast('Could not copy to clipboard', 'warning');
                      }
                    }}
                    onAddSummaryAsNote={handleAddSummaryAsNote}
                    onClearError={() => setAssistantError(null)}
                  />
                )}
              </aside>
            )}
          </>
        )}
      </div>

      {/* SIGNATURE STUDIO MODAL */}
      <SignatureModal
        isOpen={signatureModalOpen}
        savedSignatures={savedSignatures}
        onClose={() => setSignatureModalOpen(false)}
        onSaveAndPlace={async (sig) => {
          await saveSignatureToDb(sig);
          const list = await listSavedSignatures();
          setSavedSignatures(list);
          setPendingAsset({
            kind: 'signature',
            dataUrl: sig.dataUrl,
            aspectRatio: sig.aspectRatio,
            label: sig.label,
          });
          setSignatureModalOpen(false);
          setMode('insert');
          setActiveTool('signature');
          pushToast('Click anywhere on a page to place your signature', 'info');
        }}
        onPlaceExisting={(sig) => {
          setPendingAsset({
            kind: 'signature',
            dataUrl: sig.dataUrl,
            aspectRatio: sig.aspectRatio,
            label: sig.label,
          });
          setSignatureModalOpen(false);
          setMode('insert');
          setActiveTool('signature');
          pushToast('Click anywhere on a page to place your signature', 'info');
        }}
        onDeleteSaved={async (id) => {
          await deleteSignatureFromDb(id);
          setSavedSignatures(await listSavedSignatures());
        }}
      />

      {/* DRAG-AND-DROP PDF OVERLAY */}
      {isDragOverFile && (
        <div className="fixed inset-0 z-50 bg-[#1D4ED8]/10 backdrop-blur-[2px] border-2 border-dashed border-[#1D4ED8] flex items-center justify-center pointer-events-none">
          <div className="bg-white border border-[#E2E5EC] rounded-xl shadow-lg px-8 py-6 text-center">
            <Upload className="w-7 h-7 text-[#1D4ED8] mx-auto mb-2" />
            <p className="font-display text-sm font-semibold text-[#111827]">
              Drop PDF to open in Folio
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Runs locally in your browser with automatic draft saving
            </p>
          </div>
        </div>
      )}

      {/* NON-INTRUSIVE TOAST STACK */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto bg-[#111827] text-white text-xs font-medium px-3.5 py-2.5 rounded-lg shadow-lg flex items-center gap-2 max-w-[320px]"
          >
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
