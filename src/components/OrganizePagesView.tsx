import React, { useState } from 'react';
import {
  CheckSquare,
  Copy,
  Download,
  FilePlus2,
  FolderPlus,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import { StudioDocument } from '../types/pdf';
import { PageThumbnail } from './PageThumbnail';

interface OrganizePagesViewProps {
  doc: StudioDocument;
  onReorderPages: (fromIdx: number, toIdx: number) => void;
  onRotatePages: (pageIds: string[], delta: 90 | -90) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePages: (pageIds: string[]) => void;
  onInsertBlankPage: (afterIndex?: number) => void;
  onTriggerMergePdf: () => void;
  onExtractSelected: (pageIds: string[]) => void;
  onOpenPageInEditor: (pageId: string) => void;
}

export const OrganizePagesView: React.FC<OrganizePagesViewProps> = ({
  doc,
  onReorderPages,
  onRotatePages,
  onDuplicatePage,
  onDeletePages,
  onInsertBlankPage,
  onTriggerMergePdf,
  onExtractSelected,
  onOpenPageInEditor,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedArray = Array.from(selectedIds).filter((id) =>
    doc.pages.some((p) => p.id === id)
  );

  return (
    <div className="flex-1 flex flex-col h-full bg-[#EEF0F4] overflow-hidden">
      {/* Organize Action Bar */}
      <div className="bg-white border-b border-[#E2E5EC] px-6 py-3 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-sm font-semibold text-[#111827]">
            Organize Pages
          </h2>
          <span className="text-xs text-[#6B7280] font-mono tabular-nums">
            {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'}
            {selectedArray.length > 0 ? ` · ${selectedArray.length} selected` : ''}
          </span>
          {selectedArray.length > 0 ? (
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs font-medium text-[#1D4ED8] hover:underline"
            >
              Clear selection
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(doc.pages.map((p) => p.id)))}
              className="text-xs font-medium text-[#4B5563] hover:text-[#111827]"
            >
              Select all
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onInsertBlankPage()}
            className="h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Insert Blank
          </button>
          <button
            type="button"
            onClick={onTriggerMergePdf}
            className="h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Merge PDF
          </button>

          {selectedArray.length > 0 && (
            <>
              <div className="h-4 w-px bg-[#E2E5EC] mx-1" />
              <button
                type="button"
                onClick={() => onRotatePages(selectedArray, 90)}
                className="h-8 px-3 text-xs font-medium text-[#111827] bg-white hover:bg-[#F8F9FB] border border-[#E2E5EC] rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={() => onExtractSelected(selectedArray)}
                className="h-8 px-3 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Extract ({selectedArray.length})
              </button>
              <button
                type="button"
                disabled={doc.pages.length - selectedArray.length < 1}
                onClick={() => {
                  onDeletePages(selectedArray);
                  setSelectedIds(new Set());
                }}
                className="h-8 px-3 text-xs font-medium text-[#DC2626] bg-white hover:bg-[#FEF2F2] border border-[#E2E5EC] disabled:opacity-40 rounded-md flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </>
          )}
        </div>
      </div>

      {/* Draggable Multi-Column Grid */}
      <div className="flex-1 overflow-y-auto studio-scroll p-8">
        <div className="max-w-[1160px] mx-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
          {doc.pages.map((page, idx) => {
            const isSelected = selectedIds.has(page.id);
            const isDropTarget = dropTargetIndex === idx && dragIndex !== null && dragIndex !== idx;
            const sourceBytes = page.sourceId ? doc.sources[page.sourceId]?.bytes || null : null;

            return (
              <div
                key={page.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetIndex(idx);
                }}
                onDragLeave={() => {
                  if (dropTargetIndex === idx) setDropTargetIndex(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== idx) {
                    onReorderPages(dragIndex, idx);
                  }
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                className={`group flex flex-col bg-white rounded-lg border transition-all p-3 cursor-grab active:cursor-grabbing ${
                  isDropTarget
                    ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30 scale-[1.01]'
                    : isSelected
                    ? 'border-[#1D4ED8] ring-1 ring-[#1D4ED8]'
                    : 'border-[#E2E5EC] hover:border-[#94A3B8]'
                }`}
              >
                {/* Header strip */}
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    onClick={() => toggleSelect(page.id)}
                    className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#4B5563] hover:text-[#111827]"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#1D4ED8]" />
                    ) : (
                      <Square className="w-4 h-4 text-[#9CA3AF]" />
                    )}
                    <span>{idx + 1}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPageInEditor(page.id)}
                    className="text-[11px] font-medium text-[#1D4ED8] opacity-0 group-hover:opacity-100 hover:underline transition-opacity"
                  >
                    Edit page
                  </button>
                </div>

                {/* Thumbnail */}
                <div
                  onDoubleClick={() => onOpenPageInEditor(page.id)}
                  className="py-1 flex-1 flex items-center justify-center"
                >
                  <PageThumbnail page={page} sourceBytes={sourceBytes} targetWidth={164} />
                </div>

                {/* Page quick controls */}
                <div className="mt-3 pt-2 border-t border-[#E2E5EC] flex items-center justify-between">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      title="Rotate 90° CCW"
                      onClick={() => onRotatePages([page.id], -90)}
                      className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Rotate 90° CW"
                      onClick={() => onRotatePages([page.id], 90)}
                      className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded transition-colors"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate page"
                      onClick={() => onDuplicatePage(page.id)}
                      className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={doc.pages.length <= 1}
                    title="Delete page"
                    onClick={() => onDeletePages([page.id])}
                    className="p-1.5 text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEF2F2] disabled:opacity-30 rounded transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
