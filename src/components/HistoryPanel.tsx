import React, { useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  History,
  Redo2,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import { HistoryEntry } from '../types/pdf';

interface HistoryPanelProps {
  entries: HistoryEntry[];
  currentIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onJumpTo: (index: number) => void;
  onClose: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 8) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  entries,
  currentIndex,
  canUndo,
  canRedo,
  collapsed,
  onToggleCollapse,
  onUndo,
  onRedo,
  onJumpTo,
  onClose,
}) => {
  const activeItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!collapsed && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [currentIndex, collapsed, entries.length]);

  return (
    <div
      aria-label="Edit history timeline"
      className="absolute bottom-4 left-4 z-20 w-[268px] max-w-[calc(100%-32px)] rounded-xl border border-[#D4DAE4] dark:border-[#2C374D] bg-white/95 dark:bg-[#161B26]/95 backdrop-blur-md shadow-lg overflow-hidden select-none"
    >
      {/* Header Bar */}
      <div className="h-9 px-3 border-b border-[#E2E5EC] dark:border-[#273043] flex items-center justify-between gap-2 bg-[#F8F9FB]/90 dark:bg-[#1A202E]/90">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 min-w-0 text-left group"
        >
          <History className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
          <span className="font-display text-[12px] font-semibold text-[#111827] dark:text-[#F1F5F9] truncate">
            History
          </span>
          <span className="text-[10px] font-mono tabular-nums text-[#6B7280] dark:text-[#94A3B8]">
            {currentIndex + 1}/{entries.length}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            className="h-6 w-6 rounded flex items-center justify-center text-[#4B5563] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-white hover:bg-white dark:hover:bg-[#273043] disabled:opacity-35 transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="h-6 w-6 rounded flex items-center justify-center text-[#4B5563] dark:text-[#CBD5E1] hover:text-[#111827] dark:hover:text-white hover:bg-white dark:hover:bg-[#273043] disabled:opacity-35 transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand history' : 'Collapse history'}
            className="h-6 w-6 rounded flex items-center justify-center text-[#6B7280] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-white hover:bg-white dark:hover:bg-[#273043] transition-colors"
          >
            {collapsed ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Hide history panel"
            className="h-6 w-6 rounded flex items-center justify-center text-[#6B7280] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-white hover:bg-white dark:hover:bg-[#273043] transition-colors"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Collapsed single-line summary */}
      {collapsed ? (
        <div className="px-3 py-1.5 flex items-center justify-between text-[11px] text-[#4B5563] dark:text-[#CBD5E1]">
          <span className="truncate font-medium">
            {entries[currentIndex]?.label || 'Initial state'}
          </span>
          <span className="font-mono text-[10px] text-[#6B7280] dark:text-[#94A3B8] shrink-0 ml-2">
            Ctrl+Z
          </span>
        </div>
      ) : (
        <>
          {/* Timeline entries (click any entry to jump directly) */}
          <div className="max-h-[212px] overflow-y-auto studio-scroll divide-y divide-[#F1F5F9] dark:divide-[#232B3D]">
            {entries.map((entry, idx) => {
              const isCurrent = idx === currentIndex;
              const isFuture = idx > currentIndex;
              return (
                <button
                  key={entry.id}
                  ref={isCurrent ? activeItemRef : undefined}
                  type="button"
                  onClick={() => onJumpTo(idx)}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                    isCurrent
                      ? 'bg-[var(--color-accent-tint)] text-[#111827] dark:text-[#F8FAFC]'
                      : isFuture
                      ? 'text-[#9CA3AF] dark:text-[#64748B] hover:bg-[#F8F9FB] dark:hover:bg-[#1E2534]'
                      : 'text-[#374151] dark:text-[#CBD5E1] hover:bg-[#F8F9FB] dark:hover:bg-[#1E2534]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-[10px] font-mono tabular-nums w-4 shrink-0 ${
                        isCurrent
                          ? 'text-[var(--color-accent)] font-semibold'
                          : 'text-[#9CA3AF] dark:text-[#64748B]'
                      }`}
                    >
                      {idx === 0 ? '0' : idx}
                    </span>
                    <div className="min-w-0">
                      <div
                        className={`text-[11px] truncate ${
                          isCurrent ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {entry.label}
                      </div>
                      {entry.detail && (
                        <div className="text-[10px] text-[#6B7280] dark:text-[#94A3B8] truncate">
                          {entry.detail}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-[#9CA3AF] dark:text-[#64748B] shrink-0">
                    {isCurrent ? 'Now' : formatRelativeTime(entry.timestamp)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Footer shortcut bar */}
          <div className="px-3 py-1.5 border-t border-[#E2E5EC] dark:border-[#273043] bg-[#F8F9FB]/80 dark:bg-[#1A202E]/80 flex items-center justify-between text-[10px] text-[#6B7280] dark:text-[#94A3B8]">
            <span>
              <kbd className="font-mono text-[#374151] dark:text-[#CBD5E1]">Ctrl+Z</kbd> undo ·{' '}
              <kbd className="font-mono text-[#374151] dark:text-[#CBD5E1]">Ctrl+Shift+Z</kbd> redo
            </span>
            {currentIndex > 0 && (
              <button
                type="button"
                onClick={() => onJumpTo(0)}
                title="Jump back to initial document state"
                className="text-[var(--color-accent)] hover:underline inline-flex items-center gap-0.5 font-medium"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Origin
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
