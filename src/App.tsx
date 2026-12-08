import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, SlidersHorizontal, Sparkles, Upload, X } from 'lucide-react';
import {
  AssistantMessage,
  AssistantStatusResponse,
  CustomFontAsset,
  HistoryEntry,
  HybridFontMetadata,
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
  StudioSettings,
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
import { EyedropperTarget, FormatInspector } from './components/FormatInspector';
import { AssistantPanel } from './components/AssistantPanel';
import { SignatureModal } from './components/SignatureModal';
import { OrganizePagesView } from './components/OrganizePagesView';
import { MissingFontsWorkspace } from './components/MissingFontsWorkspace';
import { SettingsWorkspace } from './components/SettingsWorkspace';
import { HistoryPanel } from './components/HistoryPanel';
import { FindReplaceBar } from './components/FindReplaceBar';
import { generateCustomFontDemoPdfBytes } from './lib/fontForgeEngine';
import {
  DEFAULT_STUDIO_SETTINGS,
  applyStudioAppearance,
  loadSavedOpenRouterModel,
  loadSavedOpenRouterToken,
  loadStudioSettings,
  saveOpenRouterModel,
  saveOpenRouterToken,
  saveStudioSettings,
} from './lib/settings';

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
  const [settings, setSettings] = useState<StudioSettings>(() => loadStudioSettings());
  const settingsRef = useRef<StudioSettings>(settings);
  settingsRef.current = settings;

  const [doc, setDoc] = useState<StudioDocument | null>(null);
  const docRef = useRef<StudioDocument | null>(null);
  docRef.current = doc;

  const [bootLoading, setBootLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  // Navigation & workspace chrome state
  const [mode, setMode] = useState<StudioMode>('edit');
  const [activeTool, setActiveTool] = useState<ToolType>('editText');
  const [zoom, setZoom] = useState<number>(() =>
    typeof settings.defaultZoom === 'number' ? settings.defaultZoom : 1.15
  );
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const appliedInitialFitRef = useRef(false);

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
  const [eyedropperTarget, setEyedropperTarget] = useState<EyedropperTarget>('text');
  const [pendingAsset, setPendingAsset] = useState<PendingPlacementAsset | null>(null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFontAsset[]>([]);
  const [recentDocs, setRecentDocs] = useState<StoredDocumentSummary[]>([]);
  const [isDragOverFile, setIsDragOverFile] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Assistant & OpenRouter OAuth PKCE session state (opaque session token persisted in localStorage)
  const [openrouterSessionToken, setOpenrouterSessionToken] = useState<string | null>(() =>
    loadSavedOpenRouterToken()
  );
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatusResponse | null>(null);
  const [openrouterModel, setOpenrouterModel] = useState<string>(() =>
    loadSavedOpenRouterModel('deepseek/deepseek-v4.1-flash')
  );
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);

  // Named History timeline (coupled with Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y and on-screen HistoryPanel)
  const [historyState, setHistoryState] = useState<{
    entries: HistoryEntry[];
    index: number;
  }>({ entries: [], index: -1 });
  const historyStateRef = useRef(historyState);
  historyStateRef.current = historyState;
  const [historyCollapsed, setHistoryCollapsed] = useState(false);

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Tool default styling (including Pen, Marker, Pencil, Eraser, and customizable shape colors)
  const [toolDefaults, setToolDefaults] = useState<ActiveToolDefaults>({
    markupColor: '#FACC15',
    inkColor: '#1E3A8A',
    inkWidth: 2.5,
    markerColor: '#FACC15',
    markerWidth: 14,
    markerOpacity: 0.42,
    pencilColor: '#374151',
    pencilWidth: 1.5,
    eraserRadius: 14,
    shapeStrokeColor: '#1D4ED8',
    shapeFillColor: 'transparent',
    shapeStrokeWidth: 2,
    shapeOpacity: 1,
    noteColor: '#D97706',
    textColor: '#111827',
    fontSize: 12,
  });

  // Refs for DOM elements, zoom scroll anchoring, and pan scrolling
  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomAnchorRef = useRef<{ ratioX: number; ratioY: number } | null>(null);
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

  // Apply theme, accent color, and density immediately whenever settings change
  useEffect(() => {
    applyStudioAppearance(settings);
    saveStudioSettings(settings);
  }, [settings]);

  const handleUpdateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_STUDIO_SETTINGS });
    pushToast('Restored default studio settings', 'info');
  }, [pushToast]);

  const handleChangeOpenRouterModel = useCallback((nextModel: string) => {
    setOpenrouterModel(nextModel);
    saveOpenRouterModel(nextModel);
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

        // If a stored local token is no longer recognized by the server, clear it cleanly
        if (token && !data.openrouterConnected) {
          saveOpenRouterToken(null);
          setOpenrouterSessionToken(null);
        }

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

  // Fetch initial assistant & saved OpenRouter connection status
  useEffect(() => {
    fetchAssistantStatus();
  }, [fetchAssistantStatus]);

  // Listen for OpenRouter OAuth PKCE popup postMessage callback & persist connection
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
        saveOpenRouterToken(data.sessionToken);
        setOpenrouterSessionToken(data.sessionToken);
        setAssistantError(null);
        fetchAssistantStatus(data.sessionToken);
        pushToast('Connected & saved OpenRouter account', 'success');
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
    saveOpenRouterToken(null);
    setOpenrouterSessionToken(null);
    await fetchAssistantStatus(null);
    pushToast('Disconnected saved OpenRouter session', 'info');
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
    docRef.current = nextDoc;
    setDoc(nextDoc);
    const initialHistory = {
      entries: [
        {
          id: createId('hist'),
          label: 'Opened document',
          detail: `${nextDoc.pages.length} ${nextDoc.pages.length === 1 ? 'page' : 'pages'}`,
          timestamp: Date.now(),
          pages: clonePages(nextDoc.pages),
        },
      ],
      index: 0,
    };
    historyStateRef.current = initialHistory;
    setHistoryState(initialHistory);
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

  const handleDeleteCustomFontFamily = async (fontIds: string[], familyName: string) => {
    for (const id of fontIds) {
      await deleteCustomFontFromDb(id);
    }
    unregisterCustomFontFamilyFromBrowser(familyName, fontIds);
    setCustomFonts(await listCustomFonts());
    pushToast(`Removed saved font "${familyName}"`, 'info');
  };

  const handleInstallHybridFont = async (params: {
    familyName: string;
    targetPdfFamily: string;
    fileName: string;
    bytes: Uint8Array;
    hybridMetadata?: HybridFontMetadata;
    faces?: Array<{
      fileName: string;
      bytes: Uint8Array;
      fontWeight: number;
      fontStyle: 'normal' | 'italic';
      hybridMetadata?: HybridFontMetadata;
    }>;
  }) => {
    const existing = await listCustomFonts();
    const targetLower = params.targetPdfFamily.toLowerCase();
    const removedIds: string[] = [];
    for (const prev of existing) {
      if (
        (prev.fileName.endsWith('-Hybrid.otf') || prev.hybridMetadata?.isHybrid) &&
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
              hybridMetadata: params.hybridMetadata,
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
        hybridMetadata: f.hybridMetadata || params.hybridMetadata,
      };
      await registerCustomFontInBrowser(asset);
      await saveCustomFontToDb(asset);
    }

    const updatedFonts = await listCustomFonts();
    setCustomFonts(updatedFonts);
    const weightSummary =
      facesToInstall.length > 1
        ? `${facesToInstall.length} styles (Regular, Bold, Italic)`
        : params.fileName;
    pushToast(
      `Saved hybrid font family "${params.familyName}" (${weightSummary})`,
      'success'
    );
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

  // Debounced IndexedDB Auto-Save whenever document changes (respects settings.autoSaveMs)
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
    }, Math.max(300, settings.autoSaveMs || 600));

    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [doc, refreshRecentSummaries, settings.autoSaveMs]);

  // Helper to mutate doc.pages with named Undo/Redo history timeline recording
  const mutatePages = useCallback(
    (
      updater: (pages: PageDescriptor[]) => PageDescriptor[],
      recordHistory = true,
      actionLabel = 'Edited document',
      actionDetail?: string
    ) => {
      const currentDoc = docRef.current;
      if (!currentDoc) return;
      const nextPages = updater(currentDoc.pages);
      const nextDoc: StudioDocument = {
        ...currentDoc,
        updatedAt: Date.now(),
        pages: nextPages,
      };
      docRef.current = nextDoc;
      setDoc(nextDoc);

      if (recordHistory) {
        const maxSteps = Math.max(10, settingsRef.current.maxHistorySteps || 50);
        const snapshot = clonePages(nextPages);
        const prevHist = historyStateRef.current;
        const base =
          prevHist.entries.length === 0
            ? [
                {
                  id: createId('hist'),
                  label: 'Initial state',
                  timestamp: Date.now(),
                  pages: clonePages(currentDoc.pages),
                },
              ]
            : prevHist.entries.slice(0, prevHist.index + 1);
        const combined: HistoryEntry[] = [
          ...base,
          {
            id: createId('hist'),
            label: actionLabel,
            detail: actionDetail,
            timestamp: Date.now(),
            pages: snapshot,
          },
        ];
        const trimmed =
          combined.length > maxSteps ? combined.slice(combined.length - maxSteps) : combined;
        const nextHist = {
          entries: trimmed,
          index: trimmed.length - 1,
        };
        historyStateRef.current = nextHist;
        setHistoryState(nextHist);
      }
    },
    []
  );

  const handleJumpToHistory = useCallback((targetIndex: number) => {
    const { entries, index } = historyStateRef.current;
    if (targetIndex < 0 || targetIndex >= entries.length || targetIndex === index) return;
    const targetEntry = entries[targetIndex];
    const restoredPages = clonePages(targetEntry.pages);
    const currentDoc = docRef.current;
    if (currentDoc) {
      const nextDoc: StudioDocument = {
        ...currentDoc,
        pages: restoredPages,
        updatedAt: Date.now(),
      };
      docRef.current = nextDoc;
      setDoc(nextDoc);
    }
    const nextHist = { entries, index: targetIndex };
    historyStateRef.current = nextHist;
    setHistoryState(nextHist);
    setEditingBlockId(null);
  }, []);

  const handleUndo = useCallback(() => {
    const { index } = historyStateRef.current;
    if (index > 0) handleJumpToHistory(index - 1);
  }, [handleJumpToHistory]);

  const handleRedo = useCallback(() => {
    const { entries, index } = historyStateRef.current;
    if (index < entries.length - 1) handleJumpToHistory(index + 1);
  }, [handleJumpToHistory]);

  // --- TEXT BLOCK HANDLERS ---
  const handleUpdateTextBlock = useCallback(
    (
      pageId: string,
      blockId: string,
      patch: Partial<TextBlock>,
      recordHistory = true
    ) => {
      const label =
        patch.text !== undefined
          ? 'Edited text'
          : patch.style !== undefined
          ? 'Styled text'
          : patch.x !== undefined || patch.y !== undefined
          ? 'Moved text'
          : 'Updated text';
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
        recordHistory,
        label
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
        true,
        'Added text box'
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
        true,
        'Deleted text'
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
        true,
        'Reverted text block'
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
        if (!changed) return prev;
        const nextDoc = { ...prev, pages: nextPages };
        docRef.current = nextDoc;
        return nextDoc;
      });
    },
    []
  );

  // --- OVERLAY HANDLERS ---
  const handleAddOverlay = useCallback(
    (pageId: string, overlay: OverlayItem) => {
      const label =
        overlay.type === 'ink'
          ? overlay.brushType === 'marker'
            ? 'Drew marker stroke'
            : overlay.brushType === 'pencil'
            ? 'Drew pencil stroke'
            : 'Drew pen stroke'
          : overlay.type === 'shape'
          ? `Added ${
              overlay.shapeKind === 'roundedRect'
                ? 'rounded box'
                : overlay.shapeKind === 'rect'
                ? 'rectangle'
                : overlay.shapeKind
            }`
          : overlay.type === 'note'
          ? 'Added sticky note'
          : overlay.type === 'signature'
          ? 'Placed signature'
          : overlay.type === 'image'
          ? 'Placed image'
          : `Added ${overlay.type}`;
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId ? p : { ...p, overlays: [...p.overlays, overlay] }
          ),
        true,
        label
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
        recordHistory,
        'Updated annotation'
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
        true,
        'Deleted item'
      );
      setSelection(null);
    },
    [mutatePages]
  );

  const handleEraseOverlays = useCallback(
    (pageId: string, overlayIds: string[]) => {
      if (overlayIds.length === 0) return;
      const removeSet = new Set(overlayIds);
      mutatePages(
        (pages) =>
          pages.map((p) =>
            p.id !== pageId
              ? p
              : { ...p, overlays: p.overlays.filter((o) => !removeSet.has(o.id)) }
          ),
        true,
        `Erased ${overlayIds.length} ${overlayIds.length === 1 ? 'item' : 'items'}`
      );
      setSelection((prev) =>
        prev && prev.pageId === pageId && prev.kind === 'overlay' && removeSet.has(prev.itemId)
          ? null
          : prev
      );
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
        true,
        `Swapped font to ${similarGoogleFamily}`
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

    if (!assistantStatus?.openrouterConnected) {
      setAssistantError('Connect OpenRouter via OAuth first to run AI actions.');
      return;
    }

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
          provider: 'openrouter',
          model: openrouterModel,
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
        providerLabel: `OpenRouter · ${data.modelUsed || openrouterModel}`,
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
      true,
      `Applied ${pending.length} AI edits`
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
      mutatePages(
        (pages) => {
          const next = [...pages];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return next;
        },
        true,
        'Reordered pages'
      );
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
      mutatePages(
        () => updated,
        true,
        `Rotated ${pageIds.length} ${pageIds.length === 1 ? 'page' : 'pages'}`
      );
      pushToast(`Rotated ${pageIds.length} ${pageIds.length === 1 ? 'page' : 'pages'}`, 'info');
    },
    [doc, mutatePages, pushToast]
  );

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      mutatePages(
        (pages) => {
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
        },
        true,
        'Duplicated page'
      );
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
      mutatePages(
        (pages) => pages.filter((p) => !removeSet.has(p.id)),
        true,
        `Removed ${pageIds.length} ${pageIds.length === 1 ? 'page' : 'pages'}`
      );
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
      mutatePages(
        (pages) => {
          const next = [...pages];
          const insertAt = afterIndex !== undefined ? afterIndex + 1 : next.length;
          next.splice(insertAt, 0, blank);
          return next;
        },
        true,
        'Inserted blank page'
      );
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
      const currentDoc = docRef.current;
      if (!currentDoc) return;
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

        const nextPages = [...currentDoc.pages, ...appended];
        const nextDoc: StudioDocument = {
          ...currentDoc,
          updatedAt: Date.now(),
          sources: {
            ...currentDoc.sources,
            [sourceId]: { id: sourceId, name: file.name, bytes },
          },
          pages: nextPages,
        };
        docRef.current = nextDoc;
        setDoc(nextDoc);

        const maxSteps = Math.max(10, settingsRef.current.maxHistorySteps || 50);
        const prevHist = historyStateRef.current;
        const base = prevHist.entries.slice(0, prevHist.index + 1);
        const combined: HistoryEntry[] = [
          ...base,
          {
            id: createId('hist'),
            label: `Merged ${appended.length} pages`,
            detail: file.name,
            timestamp: Date.now(),
            pages: clonePages(nextPages),
          },
        ];
        const trimmed =
          combined.length > maxSteps ? combined.slice(combined.length - maxSteps) : combined;
        const nextHist = { entries: trimmed, index: trimmed.length - 1 };
        historyStateRef.current = nextHist;
        setHistoryState(nextHist);

        pushToast(`Merged ${appended.length} pages from ${file.name}`, 'success');
      } catch {
        pushToast('Could not merge selected PDF file', 'error');
      }
    },
    [pushToast]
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

  // Eyedropper toggle & target-aware pick handler
  const handleToggleEyedropper = useCallback(
    (target: EyedropperTarget = 'text') => {
      setEyedropperActive((prev) => {
        if (prev && eyedropperTarget === target) return false;
        setEyedropperTarget(target);
        return true;
      });
    },
    [eyedropperTarget]
  );

  const handleEyedropperPick = (hex: string) => {
    setEyedropperActive(false);

    if (eyedropperTarget === 'shapeStroke') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (page && ov && ov.type === 'shape') {
          handleUpdateOverlay(page.id, ov.id, { strokeColor: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, shapeStrokeColor: hex }));
    } else if (eyedropperTarget === 'shapeFill') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (page && ov && ov.type === 'shape') {
          handleUpdateOverlay(page.id, ov.id, { fillColor: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, shapeFillColor: hex }));
    } else if (eyedropperTarget === 'ink') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (page && ov && ov.type === 'ink') {
          handleUpdateOverlay(page.id, ov.id, { strokeColor: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, inkColor: hex }));
    } else if (eyedropperTarget === 'marker') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (page && ov && ov.type === 'ink') {
          handleUpdateOverlay(page.id, ov.id, { strokeColor: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, markerColor: hex }));
    } else if (eyedropperTarget === 'pencil') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (page && ov && ov.type === 'ink') {
          handleUpdateOverlay(page.id, ov.id, { strokeColor: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, pencilColor: hex }));
    } else if (eyedropperTarget === 'markup') {
      if (selection?.kind === 'overlay' && doc) {
        const page = doc.pages.find((p) => p.id === selection.pageId);
        const ov = page?.overlays.find((o) => o.id === selection.itemId);
        if (
          page &&
          ov &&
          (ov.type === 'highlight' || ov.type === 'underline' || ov.type === 'strikethrough')
        ) {
          handleUpdateOverlay(page.id, ov.id, { color: hex }, true);
        }
      }
      setToolDefaults((prev) => ({ ...prev, markupColor: hex }));
    } else if (selection?.kind === 'textBlock' && doc) {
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
      setToolDefaults((prev) => ({ ...prev, textColor: hex }));
    }

    pushToast(`Sampled color ${hex}`, 'info');
  };

  // Smooth zoom with viewport-center scroll anchoring so pages never jump or clip
  const handleZoomChange = useCallback((nextZoom: number) => {
    const clamped = Math.max(0.4, Math.min(2.5, Math.round(nextZoom * 100) / 100));
    if (clamped === zoomRef.current) return;
    const vp = viewportRef.current;
    if (vp && vp.scrollWidth > 0 && vp.scrollHeight > 0) {
      zoomAnchorRef.current = {
        ratioX: (vp.scrollLeft + vp.clientWidth / 2) / vp.scrollWidth,
        ratioY: (vp.scrollTop + vp.clientHeight / 2) / vp.scrollHeight,
      };
    }
    setZoom(clamped);
  }, []);

  useLayoutEffect(() => {
    const anchor = zoomAnchorRef.current;
    const vp = viewportRef.current;
    if (!anchor || !vp) return;
    zoomAnchorRef.current = null;
    vp.scrollLeft = Math.max(0, anchor.ratioX * vp.scrollWidth - vp.clientWidth / 2);
    vp.scrollTop = Math.max(0, anchor.ratioY * vp.scrollHeight - vp.clientHeight / 2);
  }, [zoom]);

  const handleFitWidth = useCallback(() => {
    const vp = viewportRef.current;
    const pg = docRef.current?.pages.find((p) => p.id === activePageId) || docRef.current?.pages[0];
    if (!vp || !pg) return;
    const avail = Math.max(320, vp.clientWidth - 96);
    const ideal = Math.max(0.5, Math.min(2.2, Math.round((avail / pg.width) * 100) / 100));
    handleZoomChange(ideal);
  }, [activePageId, handleZoomChange]);

  // Apply Fit Width on initial load if user selected 'fit' as Default Zoom in Settings
  useEffect(() => {
    if (!doc || bootLoading || appliedInitialFitRef.current) return;
    appliedInitialFitRef.current = true;
    if (settings.defaultZoom === 'fit') {
      window.requestAnimationFrame(() => handleFitWidth());
    }
  }, [doc, bootLoading, settings.defaultZoom, handleFitWidth]);

  // Ctrl/Cmd + Wheel zoom on document viewport
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      handleZoomChange(zoomRef.current + delta);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [handleZoomChange, mode, bootLoading]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y, Ctrl+F, Ctrl+/-/0, Delete, Arrows)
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

      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleZoomChange(zoomRef.current + (settingsRef.current.zoomStep || 0.15));
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault();
        handleZoomChange(zoomRef.current - (settingsRef.current.zoomStep || 0.15));
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === '0' && !inInput) {
        e.preventDefault();
        handleZoomChange(1.15);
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
    handleZoomChange,
    handleDeleteTextBlock,
    handleDeleteOverlay,
    handleUpdateTextBlock,
    handleUpdateOverlay,
  ]);

  const handleModeSwitch = (nextMode: StudioMode) => {
    setMode(nextMode);
    setPendingAsset(null);
    setEyedropperActive(false);
    if (nextMode === 'edit') setActiveTool('editText');
    else if (nextMode === 'annotate') setActiveTool('highlight');
    else if (nextMode === 'insert') setActiveTool('select');
  };

  const canUndo = historyState.index > 0;
  const canRedo =
    historyState.entries.length > 0 && historyState.index < historyState.entries.length - 1;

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
      className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--color-canvas)] text-[var(--color-ink)]"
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
      <header className="h-[52px] bg-[var(--color-surface)] border-b border-[var(--color-border-hairline)] px-5 flex items-center justify-between gap-6 shrink-0 z-30">
        {/* Zone 1: Brand wordmark + editable document name */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-[17px] font-bold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0">
            Folio
          </span>
          {doc && (
            <>
              <span className="text-[var(--color-border-hairline)] select-none" aria-hidden="true">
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
                className="text-sm font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] bg-transparent hover:bg-[var(--color-surface-subtle)] focus:bg-[var(--color-surface)] border border-transparent focus:border-[var(--color-accent)] rounded px-1.5 py-0.5 truncate max-w-[200px] focus:outline-none transition-colors"
              />
              <span className="hidden xl:inline text-[11px] text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
                {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
              </span>
            </>
          )}
        </div>

        {/* Zone 2: Clean single-line Studio Mode Tabs */}
        <nav className="flex items-center gap-5 h-full" aria-label="Editor workspace modes">
          {(
            [
              { id: 'edit', label: 'Edit' },
              { id: 'annotate', label: 'Annotate' },
              { id: 'insert', label: 'Sign & Insert' },
              { id: 'organize', label: 'Organize' },
              {
                id: 'fonts',
                label:
                  fontAudit.filter((f) => f.status === 'missing').length > 0
                    ? `Fonts (${fontAudit.filter((f) => f.status === 'missing').length})`
                    : 'Fonts',
              },
              { id: 'settings', label: 'Settings' },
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
                    ? 'border-[var(--color-accent)] text-[var(--color-ink)]'
                    : 'border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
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
            className="h-9 px-4 text-xs font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 rounded-md flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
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
          zoomStep={settings.zoomStep}
          canUndo={canUndo}
          canRedo={canRedo}
          historyOpen={settings.showHistoryPanel}
          historyPosition={Math.max(1, historyState.index + 1)}
          historyTotal={Math.max(1, historyState.entries.length)}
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
          onToggleHistory={() =>
            handleUpdateSettings({ showHistoryPanel: !settings.showHistoryPanel })
          }
          onZoomChange={handleZoomChange}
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
          <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-[var(--color-canvas)]">
            <Loader2 className="w-6 h-6 text-[var(--color-accent)] animate-spin" />
            <p className="text-sm font-medium text-[var(--color-ink-secondary)]">
              Preparing PDF studio...
            </p>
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
            onDeleteCustomFontFamily={handleDeleteCustomFontFamily}
            onUploadFontForFamily={triggerUploadFont}
            onLoadCustomFontDemoPdf={handleLoadCustomFontDemoPdf}
            onTriggerOpenPdf={() => openPdfInputRef.current?.click()}
            onReturnToEditor={() => {
              setMode('edit');
              setActiveTool('editText');
            }}
          />
        ) : mode === 'settings' ? (
          <SettingsWorkspace
            settings={settings}
            assistantStatus={assistantStatus}
            selectedModel={openrouterModel}
            savedDocsCount={recentDocs.length}
            savedSignaturesCount={savedSignatures.length}
            savedFontsCount={customFonts.length}
            onUpdateSettings={handleUpdateSettings}
            onResetSettings={handleResetSettings}
            onChangeModel={handleChangeOpenRouterModel}
            onConnectOpenRouter={handleConnectOpenRouter}
            onDisconnectOpenRouter={handleDisconnectOpenRouter}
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
            <main
              className={`flex-1 relative flex flex-col min-w-0 overflow-hidden bg-[var(--color-canvas)] ${
                settings.canvasGrid ? 'canvas-dot-grid' : ''
              }`}
            >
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
                className={`flex-1 overflow-auto studio-scroll ${
                  settings.density === 'compact' ? 'py-5 px-6' : 'py-8 px-10'
                } ${activeTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''}`}
              >
                {/* min-w-max mx-auto prevents flexbox items-center left-side clipping at high zoom */}
                <div
                  className={`min-w-max mx-auto flex flex-col items-center pb-24 ${
                    settings.density === 'compact' ? 'gap-5' : 'gap-8'
                  }`}
                >
                  {doc.pages.map((page, idx) => {
                    const sourceBytes = page.sourceId
                      ? doc.sources[page.sourceId]?.bytes || null
                      : null;
                    const pageMatches = searchMatches.filter((m) => m.pageId === page.id);
                    return (
                      <div
                        key={page.id}
                        className="shrink-0"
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
                          pageShadows={settings.pageShadows}
                          showPageCaptions={settings.showPageCaptions}
                          showTextOutlines={settings.showTextOutlines}
                          reviewerName={settings.reviewerName}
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
                          onEraseOverlays={handleEraseOverlays}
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

              {/* LIVE ON-SCREEN HISTORY TIMELINE (coupled with Ctrl+Z / Ctrl+Shift+Z) */}
              {settings.showHistoryPanel && historyState.entries.length > 0 && (
                <HistoryPanel
                  entries={historyState.entries}
                  currentIndex={historyState.index}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  collapsed={historyCollapsed}
                  onToggleCollapse={() => setHistoryCollapsed((v) => !v)}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onJumpTo={handleJumpToHistory}
                  onClose={() => handleUpdateSettings({ showHistoryPanel: false })}
                />
              )}
            </main>

            {/* RIGHT DOCK: Inspector | Assistant */}
            {rightInspectorOpen && (
              <aside className="w-[304px] shrink-0 bg-[var(--color-surface)] border-l border-[var(--color-border-hairline)] flex flex-col h-full overflow-hidden">
                <div className="grid grid-cols-2 border-b border-[var(--color-border-hairline)] shrink-0">
                  <button
                    type="button"
                    onClick={() => setRightDockTab('inspector')}
                    className={`h-10 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                      rightDockTab === 'inspector'
                        ? 'border-[var(--color-accent)] text-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                        : 'border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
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
                        ? 'border-[var(--color-accent)] text-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                        : 'border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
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
                    eyedropperTarget={eyedropperTarget}
                    customFonts={customFonts}
                    fontAudit={fontAudit}
                    onToggleEyedropper={handleToggleEyedropper}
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
                      setMode('fonts');
                    }}
                  />
                ) : (
                  <AssistantPanel
                    status={assistantStatus}
                    selectedModel={openrouterModel}
                    hasSelectedBlock={selection?.kind === 'textBlock'}
                    activePageNumber={activePageIndex + 1}
                    totalPages={doc.pages.length}
                    messages={assistantMessages}
                    busy={assistantBusy}
                    error={assistantError}
                    onChangeModel={handleChangeOpenRouterModel}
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
