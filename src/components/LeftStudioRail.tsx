import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  Globe,
  Layers,
  MessageSquare,
  RotateCw,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  CustomFontAsset,
  FontAuditEntry,
  NoteOverlay,
  StoredDocumentSummary,
  StudioDocument,
} from '../types/pdf';
import { SAMPLE_PDF_CATALOG } from '../lib/samplePdfs';
import { PageThumbnail } from './PageThumbnail';

export type LeftRailTab = 'pages' | 'comments' | 'fonts' | 'files';

interface LeftStudioRailProps {
  doc: StudioDocument;
  activeTab: LeftRailTab;
  activePageId: string | null;
  recentDocs: StoredDocumentSummary[];
  noteNumbersById: Map<string, number>;
  fontAudit: FontAuditEntry[];
  customFonts: CustomFontAsset[];
  onChangeTab: (tab: LeftRailTab) => void;
  onSelectPage: (pageId: string) => void;
  onReorderPages: (fromIdx: number, toIdx: number) => void;
  onRotatePage: (pageId: string, delta: 90 | -90) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onInsertBlankPage: () => void;
  onSelectNote: (pageId: string, noteId: string) => void;
  onTriggerOpenPdf: () => void;
  onTriggerMergePdf: () => void;
  onLoadSamplePdf: (sampleId: string) => void;
  onLoadSavedDoc: (docId: string) => void;
  onDeleteSavedDoc: (docId: string) => void;
  onUploadFontForFamily: (targetPdfFamily?: string) => void;
  onApplySimilarFont: (targetPdfFamily: string, similarGoogleFamily: string) => void;
  onDeleteCustomFont: (fontId: string) => void;
}

export const LeftStudioRail: React.FC<LeftStudioRailProps> = ({
  doc,
  activeTab,
  activePageId,
  recentDocs,
  noteNumbersById,
  fontAudit,
  customFonts,
  onChangeTab,
  onSelectPage,
  onReorderPages,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onInsertBlankPage,
  onSelectNote,
  onTriggerOpenPdf,
  onTriggerMergePdf,
  onLoadSamplePdf,
  onLoadSavedDoc,
  onDeleteSavedDoc,
  onUploadFontForFamily,
  onApplySimilarFont,
  onDeleteCustomFont,
}) => {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [commentFilter, setCommentFilter] = useState<'all' | 'open' | 'resolved'>('all');

  const allNotes: Array<{ pageId: string; pageIndex: number; note: NoteOverlay }> = [];
  doc.pages.forEach((p, idx) => {
    p.overlays.forEach((o) => {
      if (o.type === 'note') {
        allNotes.push({ pageId: p.id, pageIndex: idx, note: o });
      }
    });
  });

  const filteredNotes = allNotes.filter((entry) => {
    if (commentFilter === 'open') return !entry.note.resolved;
    if (commentFilter === 'resolved') return Boolean(entry.note.resolved);
    return true;
  });

  const missingFontCount = fontAudit.filter((f) => f.status === 'missing').length;

  return (
    <aside className="w-[248px] shrink-0 bg-[var(--color-surface)] border-r border-[var(--color-border-hairline)] flex flex-col h-full overflow-hidden">
      {/* Clean 4-tab selector */}
      <div className="grid grid-cols-4 border-b border-[var(--color-border-hairline)] shrink-0">
        {[
          { id: 'pages', label: 'Pages', icon: Layers },
          { id: 'comments', label: 'Notes', icon: MessageSquare },
          { id: 'fonts', label: 'Fonts', icon: Type },
          { id: 'files', label: 'Files', icon: FileText },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id as LeftRailTab)}
              className={`h-10 text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--color-accent)] text-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                  : 'border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* PAGES TAB */}
      {activeTab === 'pages' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-3">
            {doc.pages.map((page, idx) => {
              const isActive = page.id === activePageId;
              const sourceBytes = page.sourceId ? doc.sources[page.sourceId]?.bytes || null : null;
              return (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null && dragIdx !== idx) {
                      onReorderPages(dragIdx, idx);
                    }
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  onClick={() => onSelectPage(page.id)}
                  className={`group rounded-lg p-2 cursor-pointer border transition-colors ${
                    isActive
                      ? 'bg-[#EFF6FF] border-[#1D4ED8]'
                      : 'bg-[#F8F9FB] border-transparent hover:border-[#CBD5E1]'
                  }`}
                >
                  <PageThumbnail page={page} sourceBytes={sourceBytes} targetWidth={154} />
                  <div className="mt-2 flex items-center justify-between px-1">
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isActive ? 'text-[#1D4ED8] font-semibold' : 'text-[#6B7280]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <button
                        type="button"
                        title="Rotate 90° CW"
                        onClick={() => onRotatePage(page.id, 90)}
                        className="p-1 text-[#6B7280] hover:text-[#111827] hover:bg-white rounded"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Duplicate page"
                        onClick={() => onDuplicatePage(page.id)}
                        className="p-1 text-[#6B7280] hover:text-[#111827] hover:bg-white rounded"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={doc.pages.length <= 1}
                        title="Delete page"
                        onClick={() => onDeletePage(page.id)}
                        className="p-1 text-[#6B7280] hover:text-[#DC2626] hover:bg-white disabled:opacity-30 rounded"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="p-3 border-t border-[#E2E5EC] shrink-0">
            <button
              type="button"
              onClick={onInsertBlankPage}
              className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Add Blank Page
            </button>
          </div>
        </div>
      )}

      {/* COMMENTS TAB */}
      {activeTab === 'comments' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-2.5 border-b border-[#E2E5EC]">
            <div className="grid grid-cols-3 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 text-[11px]">
              {(['all', 'open', 'resolved'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setCommentFilter(f)}
                  className={`py-1 rounded capitalize font-medium transition-colors ${
                    commentFilter === f
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2">
            {filteredNotes.length === 0 ? (
              <div className="py-10 px-3 text-center">
                <MessageSquare className="w-5 h-5 text-[#9CA3AF] mx-auto mb-2" />
                <p className="text-xs font-medium text-[#4B5563]">No review notes yet</p>
                <p className="text-[11px] text-[#6B7280] mt-1">
                  Switch to Annotate and pick Sticky Note to drop a comment on any page.
                </p>
              </div>
            ) : (
              filteredNotes.map(({ pageId, pageIndex, note }) => {
                const num = noteNumbersById.get(note.id) ?? 1;
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectNote(pageId, note.id)}
                    className="w-full text-left p-2.5 rounded-lg border border-[#E2E5EC] hover:border-[#1D4ED8] bg-[#F8F9FB] hover:bg-white transition-colors"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#6B7280] mb-1">
                      <span className="font-mono tabular-nums font-medium text-[#111827]">
                        Note #{num} · Page {pageIndex + 1}
                      </span>
                      {note.resolved && <Check className="w-3.5 h-3.5 text-[#16A34A]" />}
                    </div>
                    <p className="text-xs text-[#374151] line-clamp-3">
                      {note.content || 'Empty note — click to add text'}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* FONTS RECOGNITION & AUDIT TAB */}
      {activeTab === 'fonts' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[#E2E5EC] space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280] font-mono tabular-nums">
              <span>{fontAudit.length} detected</span>
              <span>
                {missingFontCount > 0 ? `${missingFontCount} install needed` : 'All matched'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onUploadFontForFamily(undefined)}
              className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload .TTF / .OTF Font
            </button>
          </div>

          <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-3">
            {fontAudit.length === 0 ? (
              <p className="text-xs text-[#6B7280] py-6 text-center">
                No text fonts detected in this document yet.
              </p>
            ) : (
              fontAudit.map((entry) => {
                const isMissing = entry.status === 'missing';
                const isWeb = entry.status === 'web';
                const isCustom = entry.status === 'custom';
                return (
                  <div
                    key={entry.canonicalFamily}
                    className={`p-2.5 rounded-lg border space-y-1.5 ${
                      isMissing
                        ? 'border-[#FDE68A] bg-[#FFFBEB]/60'
                        : 'border-[#E2E5EC] bg-[#F8F9FB]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="text-xs font-semibold text-[#111827] truncate"
                          style={{ fontFamily: entry.activeCssFamily }}
                        >
                          {entry.canonicalFamily}
                        </div>
                        {entry.rawPdfFonts.length > 0 && (
                          <div className="text-[10px] font-mono text-[#6B7280] truncate">
                            {entry.rawPdfFonts[0]}
                            {entry.rawPdfFonts.length > 1
                              ? ` +${entry.rawPdfFonts.length - 1}`
                              : ''}
                            {entry.isEmbeddedInPdf ? ' · Embedded' : ''}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-[#6B7280] shrink-0">
                        {entry.blockCount} blk
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      {isMissing ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                      ) : isWeb ? (
                        <Globe className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                      )}
                      <span
                        className={`font-medium ${
                          isMissing
                            ? 'text-[#B45309]'
                            : isCustom
                            ? 'text-[#16A34A]'
                            : 'text-[#374151]'
                        }`}
                      >
                        {entry.matchedFontLabel}
                      </span>
                    </div>

                    <p className="text-[11px] leading-relaxed text-[#4B5563]">
                      {entry.installAdvice}
                    </p>

                    {isMissing && entry.recommendedSimilar.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <div className="text-[10px] font-medium text-[#6B7280]">
                          Recommended Similar Fonts
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {entry.recommendedSimilar.map((sim) => (
                            <button
                              key={sim.family}
                              type="button"
                              title={sim.reason}
                              onClick={() => onApplySimilarFont(entry.canonicalFamily, sim.family)}
                              className="px-2 py-0.5 text-[10px] font-medium text-[#1E40AF] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded transition-colors"
                            >
                              Use {sim.family}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {entry.status !== 'standard' && (
                      <button
                        type="button"
                        onClick={() => onUploadFontForFamily(entry.canonicalFamily)}
                        className="mt-1 w-full h-7 px-2 text-[11px] font-medium text-[#1D4ED8] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded flex items-center justify-center gap-1 transition-colors"
                      >
                        <Upload className="w-3 h-3" />
                        {isCustom ? 'Replace TTF/OTF' : `Bind ${entry.canonicalFamily} TTF/OTF`}
                      </button>
                    )}
                  </div>
                );
              })
            )}

            {customFonts.length > 0 && (
              <div className="pt-2 border-t border-[#E2E5EC] space-y-1.5">
                <div className="text-[11px] font-medium text-[#6B7280]">
                  Installed Studio Fonts ({customFonts.length})
                </div>
                {customFonts.map((cf) => (
                  <div
                    key={cf.id}
                    className="flex items-center justify-between p-2 rounded-md border border-[#E2E5EC] bg-white"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-medium text-[#111827] truncate">
                        {cf.familyName}
                      </div>
                      <div className="text-[10px] font-mono text-[#6B7280] truncate">
                        {cf.fileName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomFont(cf.id)}
                      title="Remove uploaded font"
                      className="p-1 text-[#9CA3AF] hover:text-[#DC2626] rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FILES & SAMPLES TAB */}
      {activeTab === 'files' && (
        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-5">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onTriggerOpenPdf}
              className="w-full h-8 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Open Local PDF
            </button>
            <button
              type="button"
              onClick={onTriggerMergePdf}
              className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Merge PDF into Current
            </button>
          </div>

          {/* Sample Documents */}
          <div>
            <div className="text-[11px] font-medium text-[#6B7280] mb-2">Sample PDFs</div>
            <div className="space-y-1.5">
              {SAMPLE_PDF_CATALOG.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => onLoadSamplePdf(sample.id)}
                  className="w-full text-left p-2.5 rounded-lg border border-[#E2E5EC] hover:border-[#1D4ED8] bg-[#F8F9FB] hover:bg-white transition-colors"
                >
                  <div className="text-xs font-medium text-[#111827] truncate">{sample.title}</div>
                  <div className="text-[11px] text-[#6B7280] mt-0.5">
                    {sample.category} · <span className="font-mono tabular-nums">{sample.pages}p</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Recent Auto-Saved Drafts */}
          <div>
            <div className="text-[11px] font-medium text-[#6B7280] mb-2">
              Auto-Saved Drafts ({recentDocs.length})
            </div>
            {recentDocs.length === 0 ? (
              <p className="text-[11px] text-[#6B7280]">
                Your edited PDFs are automatically saved in this browser.
              </p>
            ) : (
              <div className="space-y-1.5">
                {recentDocs.map((item) => {
                  const isCurrent = item.id === doc.id;
                  return (
                    <div
                      key={item.id}
                      className={`group flex items-center justify-between p-2.5 rounded-lg border transition-colors ${
                        isCurrent
                          ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
                          : 'border-[#E2E5EC] bg-[#F8F9FB] hover:bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onLoadSavedDoc(item.id)}
                        className="flex-1 text-left min-w-0 pr-2"
                      >
                        <div className="text-xs font-medium text-[#111827] truncate">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5 font-mono tabular-nums">
                          {item.pageCount}p · {item.editCount} edits
                        </div>
                      </button>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedDoc(item.id)}
                          title="Delete saved draft"
                          className="p-1 text-[#9CA3AF] hover:text-[#DC2626] opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
