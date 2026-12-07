import React from 'react';
import {
  ArrowUpRight,
  Circle,
  FolderOpen,
  Hand,
  Highlighter,
  Image as ImageIcon,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Plus,
  Redo2,
  Search,
  Signature,
  Square,
  Strikethrough,
  Type,
  Underline,
  Undo2,
  FileEdit,
  Maximize2,
  RectangleHorizontal,
  Slash,
} from 'lucide-react';
import { StudioMode, ToolType } from '../types/pdf';

interface StudioToolbarProps {
  mode: StudioMode;
  activeTool: ToolType;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  leftRailOpen: boolean;
  rightInspectorOpen: boolean;
  activePageIndex: number;
  totalPages: number;
  findOpen: boolean;
  onSelectTool: (tool: ToolType) => void;
  onUndo: () => void;
  onRedo: () => void;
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
  canUndo,
  canRedo,
  leftRailOpen,
  rightInspectorOpen,
  activePageIndex,
  totalPages,
  findOpen,
  onSelectTool,
  onUndo,
  onRedo,
  onZoomChange,
  onFitWidth,
  onToggleLeftRail,
  onToggleRightInspector,
  onToggleFind,
  onTriggerOpenPdf,
  onOpenSignatureModal,
  onTriggerImageUpload,
}) => {
  if (mode === 'organize' || mode === 'fonts') return null;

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
    { id: 'ink', label: 'Draw Ink', icon: PenTool },
  ];

  const insertTools: ToolButtonDef[] = [
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'signature', label: 'Signature', icon: Signature, onClick: onOpenSignatureModal },
    { id: 'image', label: 'Image', icon: ImageIcon, onClick: onTriggerImageUpload },
    { id: 'rect', label: 'Rectangle', icon: Square },
    { id: 'roundedRect', label: 'Rounded', icon: RectangleHorizontal },
    { id: 'ellipse', label: 'Ellipse', icon: Circle },
    { id: 'line', label: 'Line', icon: Slash },
    { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  ];

  const modeTools =
    mode === 'edit' ? editTools : mode === 'annotate' ? annotateTools : insertTools;

  return (
    <div className="h-11 bg-[#F8F9FB] border-b border-[#E2E5EC] px-4 flex items-center justify-between gap-4 shrink-0 select-none">
      {/* Left utility cluster */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onToggleLeftRail}
          title={leftRailOpen ? 'Hide sidebar' : 'Show sidebar'}
          className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
            leftRailOpen
              ? 'bg-white text-[#111827] border border-[#E2E5EC]'
              : 'text-[#6B7280] hover:text-[#111827] hover:bg-white/70'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onTriggerOpenPdf}
          title="Open local PDF"
          className="h-8 px-2.5 rounded-md text-xs font-medium text-[#4B5563] hover:text-[#111827] hover:bg-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Open</span>
        </button>

        <div className="h-4 w-px bg-[#E2E5EC] mx-1" />

        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (Ctrl+Z)"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[#4B5563] hover:text-[#111827] hover:bg-white disabled:opacity-35 transition-colors"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (Ctrl+Shift+Z)"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[#4B5563] hover:text-[#111827] hover:bg-white disabled:opacity-35 transition-colors"
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      {/* Center contextual tool strip */}
      <div className="flex items-center gap-1 overflow-x-auto py-1">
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
                  ? 'bg-[#1D4ED8] text-white shadow-xs'
                  : 'text-[#374151] hover:text-[#111827] hover:bg-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tool.label}</span>
            </button>
          );
        })}

        <div className="h-4 w-px bg-[#E2E5EC] mx-1 shrink-0" />

        <button
          type="button"
          onClick={onToggleFind}
          title="Find & Replace (Ctrl+F)"
          className={`h-8 px-2.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            findOpen
              ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
              : 'text-[#374151] hover:text-[#111827] hover:bg-white'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Find</span>
        </button>
      </div>

      {/* Right zoom & inspector cluster */}
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="hidden lg:inline text-[11px] font-mono tabular-nums text-[#6B7280] mr-1 whitespace-nowrap">
          {activePageIndex + 1} / {totalPages}
        </span>

        <div className="flex items-center bg-white border border-[#E2E5EC] rounded-md h-8 overflow-hidden">
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.4, Math.round((zoom - 0.15) * 100) / 100))}
            title="Zoom out"
            className="w-7 h-full flex items-center justify-center text-[#4B5563] hover:bg-[#F8F9FB] transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(1.15)}
            title="Reset zoom to 115%"
            className="px-2 h-full text-[11px] font-mono tabular-nums text-[#111827] hover:bg-[#F8F9FB] min-w-[48px] text-center"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(2.5, Math.round((zoom + 0.15) * 100) / 100))}
            title="Zoom in"
            className="w-7 h-full flex items-center justify-center text-[#4B5563] hover:bg-[#F8F9FB] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onFitWidth}
          title="Fit page width"
          className="h-8 w-8 rounded-md flex items-center justify-center text-[#4B5563] hover:text-[#111827] hover:bg-white transition-colors"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleRightInspector}
          title={rightInspectorOpen ? 'Hide inspector' : 'Show inspector'}
          className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors ${
            rightInspectorOpen
              ? 'bg-white text-[#111827] border border-[#E2E5EC]'
              : 'text-[#6B7280] hover:text-[#111827] hover:bg-white/70'
          }`}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
