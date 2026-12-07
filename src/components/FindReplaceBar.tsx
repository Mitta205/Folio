import React from 'react';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';

interface FindReplaceBarProps {
  isOpen: boolean;
  query: string;
  replaceText: string;
  matchCase: boolean;
  totalMatches: number;
  activeMatchIndex: number;
  onQueryChange: (q: string) => void;
  onReplaceTextChange: (r: string) => void;
  onToggleMatchCase: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  isOpen,
  query,
  replaceText,
  matchCase,
  totalMatches,
  activeMatchIndex,
  onQueryChange,
  onReplaceTextChange,
  onToggleMatchCase,
  onPrev,
  onNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="absolute top-3 right-4 z-40 w-[336px] bg-white border border-[#E2E5EC] rounded-lg shadow-lg p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="font-display text-xs font-semibold text-[#111827]">
          Find & Replace
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
            {query ? (totalMatches > 0 ? `${activeMatchIndex + 1} of ${totalMatches}` : '0 matches') : ''}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded"
            aria-label="Close Find and Replace"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Find row */}
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          placeholder="Find in PDF text..."
          className="flex-1 h-8 px-2.5 text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
        />
        <button
          type="button"
          onClick={onToggleMatchCase}
          title="Match case"
          className={`h-8 px-2 text-[11px] font-mono rounded-md border transition-colors ${
            matchCase
              ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
              : 'bg-white text-[#6B7280] border-[#E2E5EC] hover:text-[#111827]'
          }`}
        >
          Aa
        </button>
        <button
          type="button"
          disabled={totalMatches === 0}
          onClick={onPrev}
          title="Previous match"
          className="h-8 w-7 flex items-center justify-center border border-[#E2E5EC] rounded-md text-[#4B5563] hover:bg-[#F8F9FB] disabled:opacity-40"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={totalMatches === 0}
          onClick={onNext}
          title="Next match"
          className="h-8 w-7 flex items-center justify-center border border-[#E2E5EC] rounded-md text-[#4B5563] hover:bg-[#F8F9FB] disabled:opacity-40"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Replace row */}
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={replaceText}
          onChange={(e) => onReplaceTextChange(e.target.value)}
          placeholder="Replace with..."
          className="flex-1 h-8 px-2.5 text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
        />
        <button
          type="button"
          disabled={totalMatches === 0}
          onClick={onReplaceOne}
          className="h-8 px-2.5 text-[11px] font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] disabled:opacity-40 rounded-md whitespace-nowrap transition-colors"
        >
          Replace
        </button>
        <button
          type="button"
          disabled={totalMatches === 0}
          onClick={onReplaceAll}
          className="h-8 px-2.5 text-[11px] font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-md flex items-center gap-1 whitespace-nowrap transition-colors"
        >
          <Replace className="w-3 h-3" />
          All
        </button>
      </div>
    </div>
  );
};
