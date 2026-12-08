import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2, Copy, MessageSquare, Check } from 'lucide-react';
import {
  CustomFontAsset,
  ImageOverlay,
  InkOverlay,
  MarkupOverlay,
  NoteOverlay,
  OverlayItem,
  PageDescriptor,
  SearchMatch,
  SelectionTarget,
  ShapeKind,
  ShapeOverlay,
  TextBlock,
  ToolType,
  createId,
} from '../types/pdf';
import {
  renderPdfPageToCanvas,
  sampleBlockColorsFromCanvas,
  samplePixelColorAtPoint,
} from '../lib/pdfEngine';
import { resolveBlockCssFont } from '../lib/fontRegistry';

export interface ActiveToolDefaults {
  markupColor: string;
  inkColor: string;
  inkWidth: number;
  markerColor: string;
  markerWidth: number;
  markerOpacity: number;
  pencilColor: string;
  pencilWidth: number;
  eraserRadius: number;
  shapeStrokeColor: string;
  shapeFillColor: string;
  shapeStrokeWidth: number;
  shapeOpacity: number;
  noteColor: string;
  textColor: string;
  fontSize: number;
}

export interface PendingPlacementAsset {
  kind: 'image' | 'signature';
  dataUrl: string;
  aspectRatio: number;
  label?: string;
}

interface PdfPageCanvasProps {
  page: PageDescriptor;
  pageIndex: number;
  sourceBytes: Uint8Array | null;
  zoom: number;
  activeTool: ToolType;
  toolDefaults: ActiveToolDefaults;
  selection: SelectionTarget | null;
  editingBlockId: string | null;
  eyedropperActive: boolean;
  pendingAsset: PendingPlacementAsset | null;
  searchMatches: SearchMatch[];
  activeSearchMatch: SearchMatch | null;
  noteNumbersById: Map<string, number>;
  customFonts: CustomFontAsset[];
  highlightedBlockId?: string | null;
  pageShadows?: boolean;
  showPageCaptions?: boolean;
  showTextOutlines?: boolean;
  reviewerName?: string;
  onSelect: (target: SelectionTarget | null) => void;
  onStartEditBlock: (pageId: string, blockId: string) => void;
  onStopEditBlock: () => void;
  onUpdateTextBlock: (
    pageId: string,
    blockId: string,
    patch: Partial<TextBlock>,
    recordHistory?: boolean
  ) => void;
  onAddTextBlock: (pageId: string, block: TextBlock) => void;
  onDeleteTextBlock: (pageId: string, blockId: string) => void;
  onRevertTextBlock: (pageId: string, blockId: string) => void;
  onDuplicateTextBlock: (pageId: string, blockId: string) => void;
  onAddOverlay: (pageId: string, overlay: OverlayItem) => void;
  onUpdateOverlay: (
    pageId: string,
    overlayId: string,
    patch: Partial<OverlayItem>,
    recordHistory?: boolean
  ) => void;
  onDeleteOverlay: (pageId: string, overlayId: string) => void;
  onEraseOverlays: (pageId: string, overlayIds: string[]) => void;
  onSampledColors: (pageId: string, colors: Map<string, { bg: string; fg: string }>) => void;
  onEyedropperPick: (hex: string) => void;
  onClearPendingAsset: () => void;
  onSelectTool: (tool: ToolType) => void;
}

type DragState =
  | {
      kind: 'moveBlock';
      blockId: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'resizeBlock';
      blockId: string;
      handle: 'e' | 'w' | 'se';
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'moveOverlay';
      overlayId: string;
      startX: number;
      startY: number;
      orig: OverlayItem;
    }
  | {
      kind: 'resizeOverlay';
      overlayId: string;
      handle: 'se' | 'nw' | 'ne' | 'sw';
      startX: number;
      startY: number;
      orig: MarkupOverlay | ShapeOverlay | ImageOverlay;
    }
  | {
      kind: 'drawBox';
      tool: ToolType;
      startX: number;
      startY: number;
      currX: number;
      currY: number;
      shiftKey: boolean;
    }
  | {
      kind: 'drawInk';
      brushType: 'pen' | 'marker' | 'pencil';
      points: Array<{ x: number; y: number }>;
    }
  | {
      kind: 'erase';
      cursor: { x: number; y: number };
      hitIds: Set<string>;
    };

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function overlayHitsPoint(overlay: OverlayItem, pt: { x: number; y: number }, radius: number): boolean {
  if (overlay.type === 'ink') {
    const r = radius + overlay.strokeWidth * 0.6;
    for (let i = 0; i < overlay.points.length; i++) {
      const a = overlay.points[i];
      if (i === 0) {
        if (Math.hypot(pt.x - a.x, pt.y - a.y) <= r) return true;
      } else {
        const b = overlay.points[i - 1];
        if (distToSegment(pt.x, pt.y, a.x, a.y, b.x, b.y) <= r) return true;
      }
    }
    return false;
  }
  if (overlay.type === 'shape') {
    if (overlay.shapeKind === 'line' || overlay.shapeKind === 'arrow') {
      const x1 = overlay.x1 ?? overlay.x;
      const y1 = overlay.y1 ?? overlay.y;
      const x2 = overlay.x2 ?? overlay.x + overlay.width;
      const y2 = overlay.y2 ?? overlay.y + overlay.height;
      return distToSegment(pt.x, pt.y, x1, y1, x2, y2) <= radius + overlay.strokeWidth;
    }
    return (
      pt.x >= overlay.x - radius &&
      pt.x <= overlay.x + overlay.width + radius &&
      pt.y >= overlay.y - radius &&
      pt.y <= overlay.y + overlay.height + radius
    );
  }
  if (overlay.type === 'highlight' || overlay.type === 'underline' || overlay.type === 'strikethrough') {
    return (
      pt.x >= overlay.x - radius &&
      pt.x <= overlay.x + overlay.width + radius &&
      pt.y >= overlay.y - radius &&
      pt.y <= overlay.y + overlay.height + radius
    );
  }
  return false;
}

function buildSmoothSvgPath(points: Array<{ x: number; y: number }>, scale: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x * scale} ${points[0].y * scale} l 0.1 0.1`;
  }
  let d = `M ${points[0].x * scale} ${points[0].y * scale}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = ((points[i].x + points[i + 1].x) / 2) * scale;
    const midY = ((points[i].y + points[i + 1].y) / 2) * scale;
    d += ` Q ${points[i].x * scale} ${points[i].y * scale}, ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x * scale} ${last.y * scale}`;
  return d;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  page,
  pageIndex,
  sourceBytes,
  zoom,
  activeTool,
  toolDefaults,
  selection,
  editingBlockId,
  eyedropperActive,
  pendingAsset,
  searchMatches,
  activeSearchMatch,
  noteNumbersById,
  customFonts,
  highlightedBlockId,
  pageShadows = true,
  showPageCaptions = true,
  showTextOutlines = true,
  reviewerName = 'Reviewer',
  onSelect,
  onStartEditBlock,
  onStopEditBlock,
  onUpdateTextBlock,
  onAddTextBlock,
  onDeleteTextBlock,
  onRevertTextBlock,
  onDuplicateTextBlock,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onEraseOverlays,
  onSampledColors,
  onEyedropperPick,
  onClearPendingAsset,
  onSelectTool,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sampledRef = useRef<string>('');
  const hasRenderedOnceRef = useRef<string>('');
  const [renderLoading, setRenderLoading] = useState(Boolean(page.sourceId));
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [eraserHoverPt, setEraserHoverPt] = useState<{ x: number; y: number } | null>(null);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);

  const stageW = Math.round(page.width * zoom);
  const stageH = Math.round(page.height * zoom);

  // Render underlying PDF page onto high-DPI canvas with smooth zoom debounce & cancellation
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const identityKey = `${page.id}_${page.sourceId || 'blank'}_${page.sourcePageNumber}_${page.rotation}`;

    if (!page.sourceId || !sourceBytes) {
      const ctx = canvas.getContext('2d');
      canvas.width = Math.max(1, stageW);
      canvas.height = Math.max(1, stageH);
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      hasRenderedOnceRef.current = identityKey;
      setRenderLoading(false);
      return;
    }

    let cancelled = false;
    const isFirstRenderForPage = hasRenderedOnceRef.current !== identityKey;
    if (isFirstRenderForPage) {
      setRenderLoading(true);
    }

    // Small debounce when only zoom changes so rapid zoom ticks scale the crisp bitmap smoothly without churn
    const delayMs = isFirstRenderForPage ? 0 : 75;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      renderPdfPageToCanvas(
        page.sourceId!,
        sourceBytes,
        page.sourcePageNumber,
        page.rotation,
        zoom,
        canvas
      )
        .then((res) => {
          if (cancelled || res.cancelled) return;
          hasRenderedOnceRef.current = identityKey;
          setRenderLoading(false);

          // Sample true foreground/background colors once per page/rotation after extraction
          const sampleKey = `${page.id}_${page.rotation}_${page.textBlocks.length}`;
          if (
            page.textExtracted &&
            page.textBlocks.some((b) => b.isOriginal) &&
            sampledRef.current !== sampleKey
          ) {
            sampledRef.current = sampleKey;
            const sampled = sampleBlockColorsFromCanvas(
              canvas,
              page.textBlocks,
              page.width,
              page.height
            );
            if (sampled.size > 0) {
              onSampledColors(page.id, sampled);
            }
          }
        })
        .catch(() => {
          if (!cancelled) setRenderLoading(false);
        });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    page.id,
    page.sourceId,
    page.sourcePageNumber,
    page.rotation,
    page.textExtracted,
    page.width,
    page.height,
    sourceBytes,
    zoom,
  ]);

  const clientToPagePt = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(page.width, (clientX - rect.left) / zoom)),
      y: Math.max(0, Math.min(page.height, (clientY - rect.top) / zoom)),
    };
  };

  // Global window pointer listeners during active drags / drawing
  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const pt = clientToPagePt(e.clientX, e.clientY);

      if (dragState.kind === 'moveBlock') {
        const dx = pt.x - dragState.startX;
        const dy = pt.y - dragState.startY;
        onUpdateTextBlock(
          page.id,
          dragState.blockId,
          {
            x: Math.max(0, Math.min(page.width - 20, dragState.origX + dx)),
            y: Math.max(0, Math.min(page.height - 14, dragState.origY + dy)),
            isModified: true,
          },
          false
        );
      } else if (dragState.kind === 'resizeBlock') {
        const dx = pt.x - dragState.startX;
        const dy = pt.y - dragState.startY;
        if (dragState.handle === 'e') {
          onUpdateTextBlock(
            page.id,
            dragState.blockId,
            {
              width: Math.max(36, Math.min(page.width - dragState.origX, dragState.origW + dx)),
              isModified: true,
            },
            false
          );
        } else if (dragState.handle === 'w') {
          const newW = Math.max(36, dragState.origW - dx);
          const newX = dragState.origX + (dragState.origW - newW);
          onUpdateTextBlock(
            page.id,
            dragState.blockId,
            {
              x: Math.max(0, newX),
              width: newW,
              isModified: true,
            },
            false
          );
        } else if (dragState.handle === 'se') {
          onUpdateTextBlock(
            page.id,
            dragState.blockId,
            {
              width: Math.max(36, Math.min(page.width - dragState.origX, dragState.origW + dx)),
              height: Math.max(18, dragState.origH + dy),
              isModified: true,
            },
            false
          );
        }
      } else if (dragState.kind === 'moveOverlay') {
        const dx = pt.x - dragState.startX;
        const dy = pt.y - dragState.startY;
        const o = dragState.orig;
        if (o.type === 'ink') {
          onUpdateOverlay(
            page.id,
            o.id,
            {
              points: o.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
            },
            false
          );
        } else if (o.type === 'shape' && (o.shapeKind === 'line' || o.shapeKind === 'arrow')) {
          onUpdateOverlay(
            page.id,
            o.id,
            {
              x: o.x + dx,
              y: o.y + dy,
              x1: (o.x1 ?? o.x) + dx,
              y1: (o.y1 ?? o.y) + dy,
              x2: (o.x2 ?? o.x + o.width) + dx,
              y2: (o.y2 ?? o.y + o.height) + dy,
            },
            false
          );
        } else {
          onUpdateOverlay(
            page.id,
            o.id,
            {
              x: Math.max(0, Math.min(page.width - 12, o.x + dx)),
              y: Math.max(0, Math.min(page.height - 12, o.y + dy)),
            },
            false
          );
        }
      } else if (dragState.kind === 'resizeOverlay') {
        const dx = pt.x - dragState.startX;
        const dy = pt.y - dragState.startY;
        const o = dragState.orig;
        let newW = Math.max(14, o.width + (dragState.handle.includes('e') ? dx : -dx));
        let newH = Math.max(10, o.height + (dragState.handle.includes('s') ? dy : -dy));
        let newX = dragState.handle.includes('w') ? o.x + (o.width - newW) : o.x;
        let newY = dragState.handle.includes('n') ? o.y + (o.height - newH) : o.y;

        if ((o.type === 'image' || o.type === 'signature') && !e.shiftKey) {
          newH = Math.max(12, newW / (o.aspectRatio || 1));
          if (dragState.handle.includes('n')) {
            newY = o.y + (o.height - newH);
          }
        }

        onUpdateOverlay(
          page.id,
          o.id,
          { x: Math.max(0, newX), y: Math.max(0, newY), width: newW, height: newH },
          false
        );
      } else if (dragState.kind === 'drawBox') {
        setDragState((prev) =>
          prev && prev.kind === 'drawBox'
            ? { ...prev, currX: pt.x, currY: pt.y, shiftKey: e.shiftKey }
            : prev
        );
      } else if (dragState.kind === 'drawInk') {
        setDragState((prev) => {
          if (!prev || prev.kind !== 'drawInk') return prev;
          const last = prev.points[prev.points.length - 1];
          if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1.2) return prev;
          return { ...prev, points: [...prev.points, pt] };
        });
      } else if (dragState.kind === 'erase') {
        setEraserHoverPt(pt);
        setDragState((prev) => {
          if (!prev || prev.kind !== 'erase') return prev;
          const nextHits = new Set(prev.hitIds);
          for (const ov of page.overlays) {
            if (!nextHits.has(ov.id) && overlayHitsPoint(ov, pt, toolDefaults.eraserRadius)) {
              nextHits.add(ov.id);
            }
          }
          return { ...prev, cursor: pt, hitIds: nextHits };
        });
      }
    };

    const handleUp = () => {
      if (dragState.kind === 'moveBlock' || dragState.kind === 'resizeBlock') {
        // Commit history snapshot on release
        const b = page.textBlocks.find((tb) => tb.id === dragState.blockId);
        if (b) {
          onUpdateTextBlock(page.id, b.id, { x: b.x, y: b.y, width: b.width, height: b.height }, true);
        }
      } else if (dragState.kind === 'moveOverlay' || dragState.kind === 'resizeOverlay') {
        const o = page.overlays.find((ov) => ov.id === dragState.overlayId);
        if (o) {
          onUpdateOverlay(page.id, o.id, { ...o }, true);
        }
      } else if (dragState.kind === 'drawBox') {
        const { tool, startX, startY, currX, currY, shiftKey } = dragState;
        let x = Math.min(startX, currX);
        let y = Math.min(startY, currY);
        let w = Math.abs(currX - startX);
        let h = Math.abs(currY - startY);

        if (tool === 'addText') {
          const boxW = w < 24 ? 220 : w;
          const boxH = h < 18 ? 32 : h;
          const newBlock: TextBlock = {
            id: createId('tb'),
            isOriginal: false,
            isModified: true,
            originalText: '',
            originalRect: { x, y, width: boxW, height: boxH },
            originalLineRects: [],
            originalStyle: {
              fontFamily: 'sans',
              fontSize: toolDefaults.fontSize,
              bold: false,
              italic: false,
              underline: false,
              strikethrough: false,
              color: toolDefaults.textColor,
              align: 'left',
              lineHeight: 1.35,
              letterSpacing: 0,
              backgroundColor: 'transparent',
              sampledBackgroundColor: '#FFFFFF',
            },
            text: '',
            x,
            y,
            width: boxW,
            height: boxH,
            style: {
              fontFamily: 'sans',
              fontSize: toolDefaults.fontSize,
              bold: false,
              italic: false,
              underline: false,
              strikethrough: false,
              color: toolDefaults.textColor,
              align: 'left',
              lineHeight: 1.35,
              letterSpacing: 0,
              backgroundColor: 'transparent',
              sampledBackgroundColor: '#FFFFFF',
            },
          };
          onAddTextBlock(page.id, newBlock);
          onSelect({ pageId: page.id, kind: 'textBlock', itemId: newBlock.id });
          onStartEditBlock(page.id, newBlock.id);
          onSelectTool('editText');
        } else if (tool === 'highlight' || tool === 'underline' || tool === 'strikethrough') {
          if (w > 6) {
            const finalH = h < 10 ? 15 : h;
            const markup: MarkupOverlay = {
              id: createId('mk'),
              type: tool,
              x,
              y: h < 10 ? startY - 7 : y,
              width: w,
              height: finalH,
              color: toolDefaults.markupColor,
              opacity: tool === 'highlight' ? 0.36 : 0.9,
            };
            onAddOverlay(page.id, markup);
            onSelect({ pageId: page.id, kind: 'overlay', itemId: markup.id });
          }
        } else if (
          tool === 'rect' ||
          tool === 'roundedRect' ||
          tool === 'ellipse' ||
          tool === 'triangle' ||
          tool === 'line' ||
          tool === 'arrow'
        ) {
          if (Math.hypot(currX - startX, currY - startY) > 6) {
            let x2 = currX;
            let y2 = currY;
            if (
              shiftKey &&
              (tool === 'rect' || tool === 'roundedRect' || tool === 'ellipse' || tool === 'triangle')
            ) {
              const side = Math.max(w, h);
              w = side;
              h = side;
              x = currX < startX ? startX - side : startX;
              y = currY < startY ? startY - side : startY;
            }
            const shape: ShapeOverlay = {
              id: createId('sh'),
              type: 'shape',
              shapeKind: tool as ShapeKind,
              x,
              y,
              width: Math.max(4, w),
              height: Math.max(4, h),
              x1: startX,
              y1: startY,
              x2,
              y2,
              strokeColor: toolDefaults.shapeStrokeColor,
              strokeWidth: toolDefaults.shapeStrokeWidth,
              fillColor:
                tool === 'line' || tool === 'arrow' ? 'transparent' : toolDefaults.shapeFillColor,
              opacity: toolDefaults.shapeOpacity ?? 1,
            };
            onAddOverlay(page.id, shape);
            onSelect({ pageId: page.id, kind: 'overlay', itemId: shape.id });
          }
        }
      } else if (dragState.kind === 'drawInk') {
        if (dragState.points.length >= 2) {
          const isMarker = dragState.brushType === 'marker';
          const isPencil = dragState.brushType === 'pencil';
          const ink: InkOverlay = {
            id: createId('ink'),
            type: 'ink',
            brushType: dragState.brushType,
            points: dragState.points,
            strokeColor: isMarker
              ? toolDefaults.markerColor
              : isPencil
              ? toolDefaults.pencilColor
              : toolDefaults.inkColor,
            strokeWidth: isMarker
              ? toolDefaults.markerWidth
              : isPencil
              ? toolDefaults.pencilWidth
              : toolDefaults.inkWidth,
            opacity: isMarker ? toolDefaults.markerOpacity : isPencil ? 0.82 : 0.95,
          };
          onAddOverlay(page.id, ink);
        }
      } else if (dragState.kind === 'erase') {
        if (dragState.hitIds.size > 0) {
          onEraseOverlays(page.id, Array.from(dragState.hitIds));
        }
      }

      setDragState(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragState, page, zoom, toolDefaults, onEraseOverlays]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;

    const pt = clientToPagePt(e.clientX, e.clientY);

    if (eyedropperActive && canvasRef.current) {
      e.stopPropagation();
      const picked = samplePixelColorAtPoint(
        canvasRef.current,
        pt.x,
        pt.y,
        page.width,
        page.height
      );
      if (picked) onEyedropperPick(picked);
      return;
    }

    if (activeTool === 'hand') return;

    // Place pending signature or image asset directly where clicked
    if (pendingAsset && (activeTool === 'signature' || activeTool === 'image')) {
      e.stopPropagation();
      const defaultW = pendingAsset.kind === 'signature' ? 164 : 210;
      const defaultH = Math.max(24, defaultW / (pendingAsset.aspectRatio || 2.4));
      const newImg: ImageOverlay = {
        id: createId(pendingAsset.kind === 'signature' ? 'sig' : 'img'),
        type: pendingAsset.kind,
        x: Math.max(0, Math.min(page.width - defaultW, pt.x - defaultW / 2)),
        y: Math.max(0, Math.min(page.height - defaultH, pt.y - defaultH / 2)),
        width: defaultW,
        height: defaultH,
        dataUrl: pendingAsset.dataUrl,
        opacity: 1,
        aspectRatio: pendingAsset.aspectRatio || defaultW / defaultH,
      };
      onAddOverlay(page.id, newImg);
      onSelect({ pageId: page.id, kind: 'overlay', itemId: newImg.id });
      onClearPendingAsset();
      onSelectTool('select');
      return;
    }

    if (activeTool === 'note') {
      e.stopPropagation();
      const note: NoteOverlay = {
        id: createId('note'),
        type: 'note',
        x: pt.x,
        y: pt.y,
        color: toolDefaults.noteColor,
        author: reviewerName || 'Reviewer',
        content: '',
        createdAt: Date.now(),
      };
      onAddOverlay(page.id, note);
      onSelect({ pageId: page.id, kind: 'overlay', itemId: note.id });
      setOpenNoteId(note.id);
      return;
    }

    if (activeTool === 'ink' || activeTool === 'marker' || activeTool === 'pencil') {
      e.stopPropagation();
      onStopEditBlock();
      const brushType =
        activeTool === 'marker' ? 'marker' : activeTool === 'pencil' ? 'pencil' : 'pen';
      setDragState({ kind: 'drawInk', brushType, points: [pt] });
      return;
    }

    if (activeTool === 'eraser') {
      e.stopPropagation();
      onStopEditBlock();
      const hitIds = new Set<string>();
      for (const ov of page.overlays) {
        if (overlayHitsPoint(ov, pt, toolDefaults.eraserRadius)) {
          hitIds.add(ov.id);
        }
      }
      setDragState({ kind: 'erase', cursor: pt, hitIds });
      return;
    }

    if (
      activeTool === 'addText' ||
      activeTool === 'highlight' ||
      activeTool === 'underline' ||
      activeTool === 'strikethrough' ||
      activeTool === 'rect' ||
      activeTool === 'roundedRect' ||
      activeTool === 'ellipse' ||
      activeTool === 'triangle' ||
      activeTool === 'line' ||
      activeTool === 'arrow'
    ) {
      e.stopPropagation();
      onStopEditBlock();
      setDragState({
        kind: 'drawBox',
        tool: activeTool,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
        shiftKey: e.shiftKey,
      });
      return;
    }

    // Clicked empty paper in select / editText mode
    onStopEditBlock();
    onSelect(null);
    setOpenNoteId(null);
  };

  const getCursorClass = () => {
    if (eyedropperActive) return 'cursor-crosshair';
    if (activeTool === 'hand') return 'cursor-grab active:cursor-grabbing';
    if (activeTool === 'eraser') return 'cursor-none';
    if (pendingAsset && (activeTool === 'signature' || activeTool === 'image'))
      return 'cursor-copy';
    if (
      activeTool === 'addText' ||
      activeTool === 'highlight' ||
      activeTool === 'underline' ||
      activeTool === 'strikethrough' ||
      activeTool === 'ink' ||
      activeTool === 'marker' ||
      activeTool === 'pencil' ||
      activeTool === 'rect' ||
      activeTool === 'roundedRect' ||
      activeTool === 'ellipse' ||
      activeTool === 'triangle' ||
      activeTool === 'line' ||
      activeTool === 'arrow' ||
      activeTool === 'note'
    ) {
      return 'cursor-crosshair';
    }
    return 'cursor-default';
  };

  const pageSearchBlockIds = new Set(searchMatches.map((m) => m.blockId));

  return (
    <div className="flex flex-col items-center shrink-0">
      {/* Subtle unboxed page caption */}
      {showPageCaptions && (
        <div
          className="flex items-center justify-between text-[11px] text-[var(--color-ink-muted)] mb-1.5 px-0.5 select-none"
          style={{ width: stageW }}
        >
          <span className="font-mono tabular-nums">Page {pageIndex + 1}</span>
          <span className="font-mono tabular-nums">
            {Math.round(page.width)} × {Math.round(page.height)} pt
            {page.rotation !== 0 ? ` · ${page.rotation}°` : ''}
          </span>
        </div>
      )}

      {/* Interactive Paper Sheet */}
      <div
        ref={containerRef}
        data-page-id={page.id}
        onPointerDown={handleStagePointerDown}
        onPointerMove={(e) => {
          if (activeTool === 'eraser') {
            setEraserHoverPt(clientToPagePt(e.clientX, e.clientY));
          }
        }}
        onPointerLeave={() => {
          if (activeTool === 'eraser') setEraserHoverPt(null);
        }}
        className={`relative bg-white select-none overflow-visible shrink-0 ${
          pageShadows ? 'pdf-paper-shadow' : 'ring-1 ring-[var(--color-border-hairline)]'
        } ${getCursorClass()}`}
        style={{ width: stageW, height: stageH }}
      >
        {/* 1. High-DPI PDF Canvas */}
        <canvas
          ref={canvasRef}
          className="block w-full h-full pointer-events-none"
          style={{ width: stageW, height: stageH }}
        />

        {renderLoading && (
          <div className="absolute inset-0 bg-white/80 flex items-center justify-center pointer-events-none">
            <div className="text-xs font-medium text-[#6B7280]">Rendering page {pageIndex + 1}...</div>
          </div>
        )}

        {/* 2. Smart Background Mask Layer for Modified or Actively Edited Original Text Blocks */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {page.textBlocks.map((block) => {
            const isBeingEdited = editingBlockId === block.id;
            const shouldMask =
              block.isOriginal &&
              (block.isModified || isBeingEdited) &&
              block.style.backgroundColor !== 'transparent';
            if (!shouldMask) return null;

            const fillHex =
              block.style.backgroundColor === 'auto'
                ? block.style.sampledBackgroundColor || '#FFFFFF'
                : block.style.backgroundColor;

            const rects =
              block.originalLineRects.length > 0 ? block.originalLineRects : [block.originalRect];

            return (
              <React.Fragment key={`mask_${block.id}`}>
                {rects.map((r, i) => (
                  <div
                    key={i}
                    style={{
                      position: 'absolute',
                      left: (r.x - 1.5) * zoom,
                      top: (r.y - 1.5) * zoom,
                      width: (r.width + 3) * zoom,
                      height: (r.height + 3) * zoom,
                      backgroundColor: fillHex,
                    }}
                  />
                ))}
              </React.Fragment>
            );
          })}
        </div>

        {/* 3. Markup Overlays (Highlight / Underline / Strikethrough) */}
        <div className="absolute inset-0 pointer-events-none">
          {page.overlays
            .filter(
              (o): o is MarkupOverlay =>
                o.type === 'highlight' || o.type === 'underline' || o.type === 'strikethrough'
            )
            .map((item) => {
              const isSelected =
                selection?.pageId === page.id &&
                selection.kind === 'overlay' &&
                selection.itemId === item.id;
              const interactive = activeTool === 'select' || activeTool === 'editText';
              return (
                <div
                  key={item.id}
                  onPointerDown={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    onStopEditBlock();
                    onSelect({ pageId: page.id, kind: 'overlay', itemId: item.id });
                    const pt = clientToPagePt(e.clientX, e.clientY);
                    setDragState({
                      kind: 'moveOverlay',
                      overlayId: item.id,
                      startX: pt.x,
                      startY: pt.y,
                      orig: item,
                    });
                  }}
                  className={`absolute ${interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none'} ${
                    isSelected ? 'ring-1 ring-[#1D4ED8]' : ''
                  }`}
                  style={{
                    left: item.x * zoom,
                    top: item.y * zoom,
                    width: item.width * zoom,
                    height: item.height * zoom,
                    mixBlendMode: item.type === 'highlight' ? 'multiply' : 'normal',
                  }}
                >
                  {item.type === 'highlight' && (
                    <div
                      className="w-full h-full rounded-[1px]"
                      style={{ backgroundColor: item.color, opacity: item.opacity }}
                    />
                  )}
                  {item.type === 'underline' && (
                    <div
                      className="absolute bottom-0 left-0 right-0"
                      style={{
                        height: Math.max(2, 1.8 * zoom),
                        backgroundColor: item.color,
                        opacity: item.opacity,
                      }}
                    />
                  )}
                  {item.type === 'strikethrough' && (
                    <div
                      className="absolute top-1/2 -translate-y-1/2 left-0 right-0"
                      style={{
                        height: Math.max(2, 1.8 * zoom),
                        backgroundColor: item.color,
                        opacity: item.opacity,
                      }}
                    />
                  )}
                  {isSelected && (
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeOverlay',
                          overlayId: item.id,
                          handle: 'se',
                          startX: pt.x,
                          startY: pt.y,
                          orig: item,
                        });
                      }}
                      className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-white border-2 border-[#1D4ED8] rounded-[2px] cursor-nwse-resize"
                    />
                  )}
                </div>
              );
            })}
        </div>

        {/* 4. Interactive Text Blocks Layer (Acrobat-Grade WYSIWYG Reflow) */}
        <div className="absolute inset-0 pointer-events-none">
          {page.textBlocks.map((block) => {
            const isSelected =
              selection?.pageId === page.id &&
              selection.kind === 'textBlock' &&
              selection.itemId === block.id;
            const isEditing = editingBlockId === block.id;
            const isHovered = hoveredBlockId === block.id;
            const showRenderedText = block.isModified || !block.isOriginal || isEditing;
            const isSearchHit = pageSearchBlockIds.has(block.id);
            const isActiveSearchHit =
              activeSearchMatch?.pageId === page.id && activeSearchMatch?.blockId === block.id;
            const isAiHovered = highlightedBlockId === block.id;
            const resolvedCssFont = resolveBlockCssFont(block, customFonts);
            const canInteract =
              !eyedropperActive &&
              !pendingAsset &&
              (activeTool === 'editText' || activeTool === 'select');

            const textDecorationParts: string[] = [];
            if (block.style.underline) textDecorationParts.push('underline');
            if (block.style.strikethrough) textDecorationParts.push('line-through');

            const explicitBg =
              !block.isOriginal &&
              block.style.backgroundColor !== 'transparent' &&
              block.style.backgroundColor !== 'auto'
                ? block.style.backgroundColor
                : 'transparent';

            return (
              <div
                key={block.id}
                onMouseEnter={() => canInteract && setHoveredBlockId(block.id)}
                onMouseLeave={() => setHoveredBlockId((curr) => (curr === block.id ? null : curr))}
                onPointerDown={(e) => {
                  if (!canInteract) return;
                  e.stopPropagation();
                  if (isEditing) return;

                  onSelect({ pageId: page.id, kind: 'textBlock', itemId: block.id });
                  const pt = clientToPagePt(e.clientX, e.clientY);
                  setDragState({
                    kind: 'moveBlock',
                    blockId: block.id,
                    startX: pt.x,
                    startY: pt.y,
                    origX: block.x,
                    origY: block.y,
                  });
                }}
                onDoubleClick={(e) => {
                  if (!canInteract) return;
                  e.stopPropagation();
                  onSelect({ pageId: page.id, kind: 'textBlock', itemId: block.id });
                  onStartEditBlock(page.id, block.id);
                }}
                className={`absolute transition-shadow duration-100 ${
                  canInteract ? 'pointer-events-auto' : 'pointer-events-none'
                } ${isEditing ? 'cursor-text z-30' : canInteract ? 'cursor-move z-10' : ''}`}
                style={{
                  left: block.x * zoom,
                  top: block.y * zoom,
                  width: Math.max(4, block.width * zoom),
                  minHeight: Math.max(4, block.height * zoom),
                  backgroundColor: isAiHovered
                    ? 'rgba(29, 78, 216, 0.16)'
                    : isActiveSearchHit
                    ? 'rgba(29, 78, 216, 0.18)'
                    : isSearchHit
                    ? 'rgba(245, 158, 11, 0.24)'
                    : explicitBg,
                  outline: isEditing
                    ? '1.5px solid var(--color-accent)'
                    : isSelected || isAiHovered
                    ? '1.5px solid var(--color-accent)'
                    : isActiveSearchHit
                    ? '1.5px solid var(--color-accent)'
                    : isHovered && activeTool === 'editText'
                    ? '1px dashed #64748B'
                    : activeTool === 'editText' && showTextOutlines
                    ? '1px dashed rgba(148, 163, 184, 0.35)'
                    : 'none',
                  outlineOffset: '1px',
                }}
              >
                {/* Floating compact action bar above selected text block */}
                {isSelected && !isEditing && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute -top-8 left-0 flex items-center gap-0.5 bg-white border border-[#E2E5EC] rounded-md px-1 py-0.5 shadow-sm z-40 whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => onStartEditBlock(page.id, block.id)}
                      className="px-1.5 py-0.5 text-[11px] font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] rounded transition-colors"
                    >
                      Edit text
                    </button>
                    {block.isOriginal && block.isModified && (
                      <button
                        type="button"
                        title="Revert to original PDF text"
                        onClick={() => onRevertTextBlock(page.id, block.id)}
                        className="p-1 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Duplicate text block"
                      onClick={() => onDuplicateTextBlock(page.id, block.id)}
                      className="p-1 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title={block.isOriginal ? 'Clear original text' : 'Delete text box'}
                      onClick={() => onDeleteTextBlock(page.id, block.id)}
                      className="p-1 text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}

                {/* Inline WYSIWYG Text Editor */}
                {isEditing ? (
                  <textarea
                    autoFocus
                    value={block.text}
                    onChange={(e) => {
                      const el = e.target;
                      el.style.height = 'auto';
                      const nextPtH = Math.max(
                        block.style.fontSize * block.style.lineHeight,
                        el.scrollHeight / zoom
                      );
                      onUpdateTextBlock(
                        page.id,
                        block.id,
                        {
                          text: e.target.value,
                          height: nextPtH,
                          isModified: true,
                        },
                        false
                      );
                    }}
                    onBlur={() => {
                      onUpdateTextBlock(
                        page.id,
                        block.id,
                        { text: block.text, isModified: block.text !== block.originalText || block.isModified },
                        true
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        onStopEditBlock();
                      }
                    }}
                    placeholder="Type text..."
                    className="w-full h-full bg-transparent resize-none overflow-hidden focus:outline-none p-0 m-0 block"
                    style={{
                      fontFamily: resolvedCssFont,
                      fontSize: `${block.style.fontSize * zoom}px`,
                      fontWeight: block.style.bold ? 700 : 400,
                      fontStyle: block.style.italic ? 'italic' : 'normal',
                      textDecoration: textDecorationParts.join(' ') || 'none',
                      color: block.style.color,
                      WebkitTextStroke:
                        block.style.strokeWeight && block.style.strokeWeight > 0
                          ? `${(block.style.strokeWeight * zoom).toFixed(2)}px ${block.style.color}`
                          : undefined,
                      paintOrder:
                        block.style.strokeWeight && block.style.strokeWeight > 0
                          ? 'stroke fill'
                          : undefined,
                      textAlign: block.style.align,
                      lineHeight: block.style.lineHeight,
                      letterSpacing: `${block.style.letterSpacing * zoom}px`,
                      minHeight: Math.max(18, block.height * zoom),
                    }}
                  />
                ) : showRenderedText ? (
                  <div
                    className="w-full whitespace-pre-wrap break-words m-0 p-0"
                    style={{
                      fontFamily: resolvedCssFont,
                      fontSize: `${block.style.fontSize * zoom}px`,
                      fontWeight: block.style.bold ? 700 : 400,
                      fontStyle: block.style.italic ? 'italic' : 'normal',
                      textDecoration: textDecorationParts.join(' ') || 'none',
                      color: block.style.color,
                      WebkitTextStroke:
                        block.style.strokeWeight && block.style.strokeWeight > 0
                          ? `${(block.style.strokeWeight * zoom).toFixed(2)}px ${block.style.color}`
                          : undefined,
                      paintOrder:
                        block.style.strokeWeight && block.style.strokeWeight > 0
                          ? 'stroke fill'
                          : undefined,
                      textAlign: block.style.align,
                      lineHeight: block.style.lineHeight,
                      letterSpacing: `${block.style.letterSpacing * zoom}px`,
                    }}
                  >
                    {block.text}
                  </div>
                ) : null}

                {/* Acrobat-style Resize Handles */}
                {isSelected && (
                  <>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeBlock',
                          blockId: block.id,
                          handle: 'e',
                          startX: pt.x,
                          startY: pt.y,
                          origX: block.x,
                          origY: block.y,
                          origW: block.width,
                          origH: block.height,
                        });
                      }}
                      title="Drag to reflow paragraph width"
                      className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-5 bg-white border-[1.5px] border-[#1D4ED8] rounded-[2px] cursor-ew-resize z-30"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeBlock',
                          blockId: block.id,
                          handle: 'w',
                          startX: pt.x,
                          startY: pt.y,
                          origX: block.x,
                          origY: block.y,
                          origW: block.width,
                          origH: block.height,
                        });
                      }}
                      title="Drag to adjust left margin"
                      className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-5 bg-white border-[1.5px] border-[#1D4ED8] rounded-[2px] cursor-ew-resize z-30"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeBlock',
                          blockId: block.id,
                          handle: 'se',
                          startX: pt.x,
                          startY: pt.y,
                          origX: block.x,
                          origY: block.y,
                          origW: block.width,
                          origH: block.height,
                        });
                      }}
                      className="absolute -right-1.5 -bottom-1.5 w-2.5 h-2.5 bg-white border-[1.5px] border-[#1D4ED8] rounded-[2px] cursor-nwse-resize z-30"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* 5. Vector Shapes & Freehand Ink SVG Layer */}
        <svg
          className="absolute inset-0 pointer-events-none overflow-visible z-20"
          width={stageW}
          height={stageH}
        >
          {page.overlays
            .filter((o): o is InkOverlay => o.type === 'ink')
            .map((ink) => {
              const isSelected =
                selection?.pageId === page.id &&
                selection.kind === 'overlay' &&
                selection.itemId === ink.id;
              const isMarkedForErase =
                dragState?.kind === 'erase' && dragState.hitIds.has(ink.id);
              const interactive = activeTool === 'select' || activeTool === 'editText';
              const d = buildSmoothSvgPath(ink.points, zoom);
              const isMarker = ink.brushType === 'marker';
              return (
                <g
                  key={ink.id}
                  style={{ mixBlendMode: isMarker ? 'multiply' : 'normal' }}
                  className={interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
                  onPointerDown={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    onStopEditBlock();
                    onSelect({ pageId: page.id, kind: 'overlay', itemId: ink.id });
                    const pt = clientToPagePt(e.clientX, e.clientY);
                    setDragState({
                      kind: 'moveOverlay',
                      overlayId: ink.id,
                      startX: pt.x,
                      startY: pt.y,
                      orig: ink,
                    });
                  }}
                >
                  {/* Generous transparent hit target */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={Math.max(12, ink.strokeWidth * zoom + 8)}
                    strokeLinecap="round"
                  />
                  {isSelected && (
                    <path
                      d={d}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeOpacity={0.3}
                      strokeWidth={(ink.strokeWidth + 4) * zoom}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={isMarkedForErase ? '#EF4444' : ink.strokeColor}
                    strokeOpacity={isMarkedForErase ? 0.3 : ink.opacity}
                    strokeWidth={ink.strokeWidth * zoom}
                    strokeLinecap={isMarker ? 'square' : 'round'}
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

          {page.overlays
            .filter((o): o is ShapeOverlay => o.type === 'shape')
            .map((shape) => {
              const isSelected =
                selection?.pageId === page.id &&
                selection.kind === 'overlay' &&
                selection.itemId === shape.id;
              const interactive = activeTool === 'select' || activeTool === 'editText';
              const fill = shape.fillColor === 'transparent' ? 'none' : shape.fillColor;

              const onShapeDown = (e: React.PointerEvent<SVGElement>) => {
                if (!interactive) return;
                e.stopPropagation();
                onStopEditBlock();
                onSelect({ pageId: page.id, kind: 'overlay', itemId: shape.id });
                const pt = clientToPagePt(e.clientX, e.clientY);
                setDragState({
                  kind: 'moveOverlay',
                  overlayId: shape.id,
                  startX: pt.x,
                  startY: pt.y,
                  orig: shape,
                });
              };

              if (shape.shapeKind === 'line' || shape.shapeKind === 'arrow') {
                const x1 = (shape.x1 ?? shape.x) * zoom;
                const y1 = (shape.y1 ?? shape.y) * zoom;
                const x2 = (shape.x2 ?? shape.x + shape.width) * zoom;
                const y2 = (shape.y2 ?? shape.y + shape.height) * zoom;
                const angle = Math.atan2(y2 - y1, x2 - x1);
                const headLen = Math.max(9, shape.strokeWidth * zoom * 4);
                const spread = Math.PI / 6;
                const hx1 = x2 - headLen * Math.cos(angle - spread);
                const hy1 = y2 - headLen * Math.sin(angle - spread);
                const hx2 = x2 - headLen * Math.cos(angle + spread);
                const hy2 = y2 - headLen * Math.sin(angle + spread);

                return (
                  <g
                    key={shape.id}
                    className={interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
                    onPointerDown={onShapeDown}
                  >
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={shape.strokeColor}
                      strokeWidth={shape.strokeWidth * zoom}
                      strokeOpacity={shape.opacity}
                      strokeLinecap="round"
                    />
                    {shape.shapeKind === 'arrow' && (
                      <polyline
                        points={`${hx1},${hy1} ${x2},${y2} ${hx2},${hy2}`}
                        fill="none"
                        stroke={shape.strokeColor}
                        strokeWidth={shape.strokeWidth * zoom}
                        strokeOpacity={shape.opacity}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {isSelected && (
                      <>
                        <circle cx={x1} cy={y1} r={4} fill="#FFFFFF" stroke="#1D4ED8" strokeWidth={1.5} />
                        <circle cx={x2} cy={y2} r={4} fill="#FFFFFF" stroke="#1D4ED8" strokeWidth={1.5} />
                      </>
                    )}
                  </g>
                );
              }

              const isMarkedForErase =
                dragState?.kind === 'erase' && dragState.hitIds.has(shape.id);

              return (
                <g
                  key={shape.id}
                  className={interactive ? 'pointer-events-auto cursor-move' : 'pointer-events-none'}
                  onPointerDown={onShapeDown}
                  opacity={isMarkedForErase ? 0.3 : 1}
                >
                  {shape.shapeKind === 'ellipse' ? (
                    <ellipse
                      cx={(shape.x + shape.width / 2) * zoom}
                      cy={(shape.y + shape.height / 2) * zoom}
                      rx={(shape.width / 2) * zoom}
                      ry={(shape.height / 2) * zoom}
                      fill={fill}
                      stroke={shape.strokeColor}
                      strokeWidth={shape.strokeWidth * zoom}
                      opacity={shape.opacity}
                    />
                  ) : shape.shapeKind === 'triangle' ? (
                    <polygon
                      points={`${(shape.x + shape.width / 2) * zoom},${shape.y * zoom} ${(shape.x + shape.width) * zoom},${(shape.y + shape.height) * zoom} ${shape.x * zoom},${(shape.y + shape.height) * zoom}`}
                      fill={fill}
                      stroke={shape.strokeColor}
                      strokeWidth={shape.strokeWidth * zoom}
                      strokeLinejoin="round"
                      opacity={shape.opacity}
                    />
                  ) : (
                    <rect
                      x={shape.x * zoom}
                      y={shape.y * zoom}
                      width={shape.width * zoom}
                      height={shape.height * zoom}
                      rx={shape.shapeKind === 'roundedRect' ? 8 * zoom : 0}
                      fill={fill}
                      stroke={shape.strokeColor}
                      strokeWidth={shape.strokeWidth * zoom}
                      opacity={shape.opacity}
                    />
                  )}
                  {isSelected && (
                    <rect
                      x={shape.x * zoom - 2}
                      y={shape.y * zoom - 2}
                      width={shape.width * zoom + 4}
                      height={shape.height * zoom + 4}
                      fill="none"
                      stroke="#1D4ED8"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                  )}
                </g>
              );
            })}

          {/* Live drawing preview for Pen / Marker / Pencil */}
          {dragState?.kind === 'drawInk' && (() => {
            const isMarker = dragState.brushType === 'marker';
            const isPencil = dragState.brushType === 'pencil';
            return (
              <path
                d={buildSmoothSvgPath(dragState.points, zoom)}
                fill="none"
                stroke={
                  isMarker
                    ? toolDefaults.markerColor
                    : isPencil
                    ? toolDefaults.pencilColor
                    : toolDefaults.inkColor
                }
                strokeWidth={
                  (isMarker
                    ? toolDefaults.markerWidth
                    : isPencil
                    ? toolDefaults.pencilWidth
                    : toolDefaults.inkWidth) * zoom
                }
                strokeOpacity={isMarker ? toolDefaults.markerOpacity : isPencil ? 0.82 : 0.9}
                strokeLinecap={isMarker ? 'square' : 'round'}
                strokeLinejoin="round"
                style={{ mixBlendMode: isMarker ? 'multiply' : 'normal' }}
              />
            );
          })()}

          {/* Eraser Cursor Ring */}
          {activeTool === 'eraser' && (dragState?.kind === 'erase' ? dragState.cursor : eraserHoverPt) && (() => {
            const pt = dragState?.kind === 'erase' ? dragState.cursor : eraserHoverPt!;
            return (
              <circle
                cx={pt.x * zoom}
                cy={pt.y * zoom}
                r={Math.max(5, toolDefaults.eraserRadius * zoom)}
                fill="rgba(239, 68, 68, 0.12)"
                stroke="#DC2626"
                strokeWidth={1.5}
                strokeDasharray="3 2"
              />
            );
          })()}

          {/* Live drawing preview for Boxes / Highlights / Shapes */}
          {dragState?.kind === 'drawBox' && (() => {
            const { tool, startX, startY, currX, currY, shiftKey } = dragState;
            let x = Math.min(startX, currX);
            let y = Math.min(startY, currY);
            let w = Math.abs(currX - startX);
            let h = Math.abs(currY - startY);
            if (
              shiftKey &&
              (tool === 'rect' || tool === 'roundedRect' || tool === 'ellipse' || tool === 'triangle')
            ) {
              const s = Math.max(w, h);
              w = s;
              h = s;
              x = currX < startX ? startX - s : startX;
              y = currY < startY ? startY - s : startY;
            }

            if (tool === 'line' || tool === 'arrow') {
              return (
                <line
                  x1={startX * zoom}
                  y1={startY * zoom}
                  x2={currX * zoom}
                  y2={currY * zoom}
                  stroke={toolDefaults.shapeStrokeColor}
                  strokeWidth={toolDefaults.shapeStrokeWidth * zoom}
                  strokeOpacity={toolDefaults.shapeOpacity ?? 1}
                  strokeDasharray="4 3"
                />
              );
            }
            if (tool === 'ellipse') {
              return (
                <ellipse
                  cx={(x + w / 2) * zoom}
                  cy={(y + h / 2) * zoom}
                  rx={(w / 2) * zoom}
                  ry={(h / 2) * zoom}
                  fill={toolDefaults.shapeFillColor === 'transparent' ? 'none' : toolDefaults.shapeFillColor}
                  stroke={toolDefaults.shapeStrokeColor}
                  strokeWidth={toolDefaults.shapeStrokeWidth * zoom}
                  opacity={toolDefaults.shapeOpacity ?? 1}
                />
              );
            }
            if (tool === 'triangle') {
              return (
                <polygon
                  points={`${(x + w / 2) * zoom},${y * zoom} ${(x + w) * zoom},${(y + h) * zoom} ${x * zoom},${(y + h) * zoom}`}
                  fill={toolDefaults.shapeFillColor === 'transparent' ? 'none' : toolDefaults.shapeFillColor}
                  stroke={toolDefaults.shapeStrokeColor}
                  strokeWidth={toolDefaults.shapeStrokeWidth * zoom}
                  strokeLinejoin="round"
                  opacity={toolDefaults.shapeOpacity ?? 1}
                />
              );
            }
            if (tool === 'highlight') {
              return (
                <rect
                  x={x * zoom}
                  y={y * zoom}
                  width={w * zoom}
                  height={Math.max(12 * zoom, h * zoom)}
                  fill={toolDefaults.markupColor}
                  opacity={0.36}
                />
              );
            }
            return (
              <rect
                x={x * zoom}
                y={y * zoom}
                width={w * zoom}
                height={h * zoom}
                rx={tool === 'roundedRect' ? 8 * zoom : 0}
                fill={
                  tool === 'addText' || tool === 'underline' || tool === 'strikethrough'
                    ? 'rgba(29, 78, 216, 0.06)'
                    : toolDefaults.shapeFillColor === 'transparent'
                    ? 'none'
                    : toolDefaults.shapeFillColor
                }
                stroke={
                  tool === 'addText'
                    ? '#1D4ED8'
                    : tool === 'underline' || tool === 'strikethrough'
                    ? toolDefaults.markupColor
                    : toolDefaults.shapeStrokeColor
                }
                strokeWidth={tool === 'addText' ? 1.5 : toolDefaults.shapeStrokeWidth * zoom}
                opacity={tool === 'addText' ? 1 : toolDefaults.shapeOpacity ?? 1}
                strokeDasharray={tool === 'addText' ? '4 3' : undefined}
              />
            );
          })()}
        </svg>

        {/* Resize Handle Overlay for Selected Non-Line Shapes */}
        {page.overlays
          .filter(
            (o): o is ShapeOverlay =>
              o.type === 'shape' && o.shapeKind !== 'line' && o.shapeKind !== 'arrow'
          )
          .map((shape) => {
            const isSelected =
              selection?.pageId === page.id &&
              selection.kind === 'overlay' &&
              selection.itemId === shape.id;
            if (!isSelected) return null;
            return (
              <div
                key={`sh_handle_${shape.id}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pt = clientToPagePt(e.clientX, e.clientY);
                  setDragState({
                    kind: 'resizeOverlay',
                    overlayId: shape.id,
                    handle: 'se',
                    startX: pt.x,
                    startY: pt.y,
                    orig: shape,
                  });
                }}
                style={{
                  left: (shape.x + shape.width) * zoom - 5,
                  top: (shape.y + shape.height) * zoom - 5,
                }}
                className="absolute w-3 h-3 bg-white border-2 border-[#1D4ED8] rounded-[2px] cursor-nwse-resize z-30"
              />
            );
          })}

        {/* 6. Images & Signatures Layer */}
        {page.overlays
          .filter((o): o is ImageOverlay => o.type === 'image' || o.type === 'signature')
          .map((img) => {
            const isSelected =
              selection?.pageId === page.id &&
              selection.kind === 'overlay' &&
              selection.itemId === img.id;
            const interactive = activeTool === 'select' || activeTool === 'editText';
            return (
              <div
                key={img.id}
                onPointerDown={(e) => {
                  if (!interactive) return;
                  e.stopPropagation();
                  onStopEditBlock();
                  onSelect({ pageId: page.id, kind: 'overlay', itemId: img.id });
                  const pt = clientToPagePt(e.clientX, e.clientY);
                  setDragState({
                    kind: 'moveOverlay',
                    overlayId: img.id,
                    startX: pt.x,
                    startY: pt.y,
                    orig: img,
                  });
                }}
                className={`absolute z-20 ${interactive ? 'cursor-move' : 'pointer-events-none'} ${
                  isSelected ? 'ring-[1.5px] ring-[#1D4ED8]' : ''
                }`}
                style={{
                  left: img.x * zoom,
                  top: img.y * zoom,
                  width: img.width * zoom,
                  height: img.height * zoom,
                }}
              >
                <img
                  src={img.dataUrl}
                  alt={img.type === 'signature' ? 'Placed signature' : 'Inserted image'}
                  draggable={false}
                  className="w-full h-full object-contain pointer-events-none"
                  style={{ opacity: img.opacity }}
                />
                {isSelected && (
                  <>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeOverlay',
                          overlayId: img.id,
                          handle: 'se',
                          startX: pt.x,
                          startY: pt.y,
                          orig: img,
                        });
                      }}
                      className="absolute -right-1.5 -bottom-1.5 w-3 h-3 bg-white border-2 border-[#1D4ED8] rounded-[2px] cursor-nwse-resize"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const pt = clientToPagePt(e.clientX, e.clientY);
                        setDragState({
                          kind: 'resizeOverlay',
                          overlayId: img.id,
                          handle: 'nw',
                          startX: pt.x,
                          startY: pt.y,
                          orig: img,
                        });
                      }}
                      className="absolute -left-1.5 -top-1.5 w-3 h-3 bg-white border-2 border-[#1D4ED8] rounded-[2px] cursor-nwse-resize"
                    />
                  </>
                )}
              </div>
            );
          })}

        {/* 7. Sticky Notes Layer */}
        {page.overlays
          .filter((o): o is NoteOverlay => o.type === 'note')
          .map((note) => {
            const isSelected =
              selection?.pageId === page.id &&
              selection.kind === 'overlay' &&
              selection.itemId === note.id;
            const isOpen = openNoteId === note.id || isSelected;
            const noteNum = noteNumbersById.get(note.id) ?? 1;

            return (
              <div
                key={note.id}
                className="absolute z-30"
                style={{ left: note.x * zoom - 12, top: note.y * zoom - 12 }}
              >
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelect({ pageId: page.id, kind: 'overlay', itemId: note.id });
                    setOpenNoteId(note.id);
                    const pt = clientToPagePt(e.clientX, e.clientY);
                    setDragState({
                      kind: 'moveOverlay',
                      overlayId: note.id,
                      startX: pt.x,
                      startY: pt.y,
                      orig: note,
                    });
                  }}
                  title={note.content || `Comment #${noteNum}`}
                  className={`w-6 h-6 rounded-full text-white text-[11px] font-mono font-semibold flex items-center justify-center shadow-sm border-2 border-white transition-transform hover:scale-105 ${
                    isSelected ? 'ring-2 ring-[#1D4ED8] ring-offset-1' : ''
                  }`}
                  style={{ backgroundColor: note.color }}
                >
                  {noteNum}
                </button>

                {isOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute left-7 top-0 w-60 bg-white border border-[#E2E5EC] rounded-lg shadow-lg p-3 z-50"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-[#111827]">
                        <MessageSquare className="w-3.5 h-3.5 text-[#6B7280]" />
                        <span>Note #{noteNum}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateOverlay(
                              page.id,
                              note.id,
                              { resolved: !note.resolved },
                              true
                            )
                          }
                          title={note.resolved ? 'Reopen note' : 'Mark resolved'}
                          className={`p-1 rounded transition-colors ${
                            note.resolved
                              ? 'text-[#16A34A] bg-[#F0FDF4]'
                              : 'text-[#6B7280] hover:bg-[#F3F4F6]'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteOverlay(page.id, note.id);
                            setOpenNoteId(null);
                          }}
                          title="Delete note"
                          className="p-1 text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      autoFocus={!note.content}
                      rows={3}
                      value={note.content}
                      onChange={(e) =>
                        onUpdateOverlay(page.id, note.id, { content: e.target.value }, false)
                      }
                      onBlur={() =>
                        onUpdateOverlay(page.id, note.id, { content: note.content }, true)
                      }
                      placeholder="Add review comment..."
                      className="w-full text-xs text-[#111827] bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-2 resize-none focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <div className="mt-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        {['#D97706', '#1D4ED8', '#16A34A', '#DC2626'].map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() =>
                              onUpdateOverlay(page.id, note.id, { color: swatch }, true)
                            }
                            className={`w-4 h-4 rounded-full border ${
                              note.color === swatch
                                ? 'border-[#111827] scale-110'
                                : 'border-white'
                            }`}
                            style={{ backgroundColor: swatch }}
                            aria-label={`Set note color ${swatch}`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenNoteId(null)}
                        className="text-[11px] font-medium text-[#4B5563] hover:text-[#111827]"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
};
