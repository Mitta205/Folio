import React from 'react';
import {
  ArrowUpRight,
  Brush,
  Circle,
  Eraser,
  FileEdit,
  FolderOpen,
  Hand,
  Highlighter,
  History,
  Image as ImageIcon,
  Maximize2,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Pencil,
  Plus,
  RectangleHorizontal,
  Redo2,
  Search,
  Signature,
  Slash,
  Square,
  Strikethrough,
  Triangle,
  Type,
  Underline,
  Undo2,
} from 'lucide-react';
import { StudioMode, ToolType } from '../types/pdf';

interface StudioToolbarProps {
  mode: StudioMode;
  activeTool: ToolType;
  zoom: number;
  zoomStep: number;
  canUndo: boolean;
  canRedo: boolean;
  historyOpen: boolean;
  historyPosition: number;
  historyTotal: number;
  leftRailOpen: boolean;
  rightInspectorOpen: boolean;
  activePageIndex: number;
  totalPages: number;
  findOpen: boolean;
  onSelectTool: (tool: ToolType) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleHistory: () => void;
  onZoomChange: (nextZoom: number) => void;
  onFitWidth: () => void;
  onToggleLeftRail: () => void;
  onToggleRightInspector: () => void;
  onToggleFind: () => void;
  onTriggerOpenPdf: () => void;
  onOpenSignatureModal: () => void;
  onTriggerImageUpload: () => void;
}

interface ToolButtonDef {
  id: ToolType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick?: () => void;
}

export const StudioToolbar: React.FC<StudioToolbarProps> = ({
  mode,
  activeTool,
  zoom,
  zoomStep,
  canUndo,
  canRedo,
  historyOpen,
  historyPosition,
  historyTotal,
  leftRailOpen,
  rightInspectorOpen,
  activePageIndex,
  totalPages,
  findOpen,
  onSelectTool,
  onUndo,
  onRedo,
  onToggleHistory,
  onZoomChange,
  onFitWidth,
  onToggleLeftRail,
  onToggleRightInspector,
  onToggleFind,
  onTriggerOpenPdf,
  onOpenSignatureModal,
  onTriggerImageUpload,
}) => {
  if (mode === 'organize' || mode === 'fonts' || mode === 'settings') return null;

  const editTools: ToolButtonDef[] = [
    { id: 'editText', label: 'Edit Text', icon: FileEdit },
    { id: 'addText', label: 'Add Text', icon: Type },
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'hand', label: 'Pan', icon: Hand },
  ];

  const annotateTools: ToolButtonDef[] = [
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'highlight', label: 'Highlight', icon: Highlighter },
    { id: 'underline', label: 'Underline', icon: Underline },
    { id: 'strikethrough', label: 'Strike', icon: Strikethrough },
    { id: 'note', label: 'Note', icon: MessageSquarePlus },
    { id: 'ink', label: 'Pen', icon: PenTool },
    { id: 'marker', label: 'Marker', icon: Brush },
    { id: 'pencil', label: 'Pencil', icon: Pencil },
    { id: 'eraser', label: 'Eraser', icon: Eraser },
  ];

  const insertTools: ToolButtonDef[] = [
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'signature', label: 'Signature', icon: Signature, onClick: onOpenSignatureModal },
    { id: 'image', label: 'Image', icon: ImageIcon, onClick: onTriggerImageUpload },
    { id: 'rect', label: 'Rectangle', icon: Square },
    { id: 'roundedRect', label: 'Rounded', icon: RectangleHorizontal },
    { id: 'ellipse', label: 'Ellipse', icon: Circle },
    { id: 'triangle', label: 'Triangle', icon: Triangle },
    { id: 'line', label: 'Line', icon: Slash },
    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
    { id: 'ink', label: 'Freehand', icon: PenTool },
  ];

  const modeTools =
    mode === 'edit' ? editTools : mode === 'annotate' ? annotateTools : insertTools;

  const step = Math.max(0.05, zoomStep || 0.15);

  return (
    <div className="h-11 bg-[var(--color-surface-subtle)] border-b border-[var(--color-border-hairline)] px-4 flex items-center justify-between gap-3 shrink-0 select-none">
      {/* Left utility cluster */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleLeftRail}
          title={leftRailOpen ? 'Hide sidebar' : 'Show sidebar'}
          className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
            leftRailOpen
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-border-hairline)]'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]/70'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTriggerOpenPdf}
          title="Open local PDF"
          className="h-8 px-2.5 rounded-md text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Open</span>
        </button>

        <div className="h-4 w-px bg-[var(--color-border-hairline)] mx-1" />

        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (Ctrl+Z)"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] disabled:opacity-35 transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Shift+Z)"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] disabled:opacity-35 transition-colors"
        >
          <Redo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onToggleHistory}
          title="Toggle on-screen History timeline"
          className={`h-8 px-2 rounded-md text-[11px] font-medium flex items-center gap-1 whitespace-nowrap transition-colors ${
            historyOpen
              ? 'bg-[var(--color-accent-tint)] text-[var(--color-accent)] border border-[var(--color-accent)]/30'
              : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">History</span>
          <span className="font-mono text-[10px] tabular-nums opacity-80">
            {historyPosition}/{historyTotal}
          </span>
        </button>
      </div>

      {/* Center contextual tool strip (min-w-0 prevents pushing right zoom cluster off-screen) */}
      <div className="flex items-center gap-1 min-w-0 overflow-x-auto py-1">
        {modeTools.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => (tool.onClick ? tool.onClick() : onSelectTool(tool.id))}
              className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-[var(--color-accent)] text-white shadow-xs'
                  : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tool.label}</span>
            </button>
          );
        })}

        <div className="h-4 w-px bg-[var(--color-border-hairline)] mx-1 shrink-0" />

        <button
          type="button"
          onClick={onToggleFind}
          title="Find & Replace (Ctrl+F)"
          className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            findOpen
              ? 'bg-[var(--color-accent-tint)] text-[var(--color-accent)] border border-[var(--color-accent)]/30'
              : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Find</span>
        </button>
      </div>

      {/* Right zoom & inspector cluster */}
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="hidden lg:inline text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)] mr-1 whitespace-nowrap">
          {activePageIndex + 1} / {totalPages}
        </span>

        <div className="flex items-center bg-[var(--color-surface)] border border-[var(--color-border-hairline)] rounded-md h-8 overflow-hidden">
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.4, Math.round((zoom - step) * 100) / 100))}
            title="Zoom out (Ctrl+-)"
            className="w-7 h-full flex items-center justify-center text-[var(--color-ink-secondary)] hover:bg-[var(--color-surface-subtle)] transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(1.15)}
            title="Reset zoom to 115% (Ctrl+0)"
            className="px-2 h-full text-[11px] font-mono tabular-nums text-[var(--color-ink)] hover:bg-[var(--color-surface-subtle)] min-w-[48px] text-center"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(2.5, Math.round((zoom + step) * 100) / 100))}
            title="Zoom in (Ctrl++)"
            className="w-7 h-full flex items-center justify-center text-[var(--color-ink-secondary)] hover:bg-[var(--color-surface-subtle)] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onFitWidth}
          title="Fit page width"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleRightInspector}
          title={rightInspectorOpen ? 'Hide inspector' : 'Show inspector'}
          className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
            rightInspectorOpen
              ? 'bg-[var(--color-surface)] text-[var(--color-ink)] border border-[var(--color-border-hairline)]'
              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]/70'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
