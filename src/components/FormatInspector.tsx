import React from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  FolderPlus,
  Globe,
  Italic,
  Minus,
  Pipette,
  Plus,
  RotateCcw,
  Strikethrough,
  Trash2,
  Underline,
  Upload,
} from 'lucide-react';
import {
  CustomFontAsset,
  FontAuditEntry,
  OverlayItem,
  PageDescriptor,
  PdfFontFamily,
  SelectionTarget,
  StudioDocument,
  TextAlign,
  TextBlock,
  TextStyle,
  ToolType,
} from '../types/pdf';
import { ensureGoogleFontLoaded, resolveFontForFamily } from '../lib/fontRegistry';
import { ActiveToolDefaults } from './PdfPageCanvas';
import { ColorWheelPicker } from './ColorWheelPicker';

export type EyedropperTarget =
  | 'text'
  | 'shapeStroke'
  | 'shapeFill'
  | 'ink'
  | 'marker'
  | 'pencil'
  | 'markup';

interface FormatInspectorProps {
  doc: StudioDocument;
  activePage: PageDescriptor | null;
  selection: SelectionTarget | null;
  activeTool: ToolType;
  toolDefaults: ActiveToolDefaults;
  eyedropperActive: boolean;
  eyedropperTarget: EyedropperTarget;
  customFonts: CustomFontAsset[];
  fontAudit: FontAuditEntry[];
  onToggleEyedropper: (target?: EyedropperTarget) => void;
  onUpdateToolDefaults: (patch: Partial<ActiveToolDefaults>) => void;
  onUpdateTextBlock: (
    pageId: string,
    blockId: string,
    patch: Partial<TextBlock>,
    recordHistory?: boolean
  ) => void;
  onRevertTextBlock: (pageId: string, blockId: string) => void;
  onDuplicateTextBlock: (pageId: string, blockId: string) => void;
  onDeleteTextBlock: (pageId: string, blockId: string) => void;
  onUpdateOverlay: (
    pageId: string,
    overlayId: string,
    patch: Partial<OverlayItem>,
    recordHistory?: boolean
  ) => void;
  onDeleteOverlay: (pageId: string, overlayId: string) => void;
  onInsertBlankPage: () => void;
  onTriggerMergePdf: () => void;
  onExportPdf: () => void;
  onUploadFontForFamily: (targetPdfFamily?: string) => void;
  onOpenFontsAudit: () => void;
}

export const FormatInspector: React.FC<FormatInspectorProps> = ({
  doc,
  activePage,
  selection,
  activeTool,
  toolDefaults,
  eyedropperActive,
  eyedropperTarget,
  customFonts,
  fontAudit,
  onToggleEyedropper,
  onUpdateToolDefaults,
  onUpdateTextBlock,
  onRevertTextBlock,
  onDuplicateTextBlock,
  onDeleteTextBlock,
  onUpdateOverlay,
  onDeleteOverlay,
  onInsertBlankPage,
  onTriggerMergePdf,
  onExportPdf,
  onUploadFontForFamily,
  onOpenFontsAudit,
}) => {
  const selectedPage = selection ? doc.pages.find((p) => p.id === selection.pageId) || null : null;
  const selectedBlock =
    selection?.kind === 'textBlock' && selectedPage
      ? selectedPage.textBlocks.find((b) => b.id === selection.itemId) || null
      : null;
  const selectedOverlay =
    selection?.kind === 'overlay' && selectedPage
      ? selectedPage.overlays.find((o) => o.id === selection.itemId) || null
      : null;

  const updateStyle = (patch: Partial<TextStyle>, recordHistory = true) => {
    if (!selectedPage || !selectedBlock) return;
    onUpdateTextBlock(
      selectedPage.id,
      selectedBlock.id,
      {
        style: { ...selectedBlock.style, ...patch },
        isModified: true,
      },
      recordHistory
    );
  };

  // --- TEXT BLOCK INSPECTOR ---
  if (selectedBlock && selectedPage) {
    const s = selectedBlock.style;
    const bgMode =
      s.backgroundColor === 'auto'
        ? 'auto'
        : s.backgroundColor === 'transparent'
        ? 'transparent'
        : 'custom';

    const activeFontFamilyName = s.customFontFamily || selectedBlock.detectedFontFamily || '';
    const fontResolution = activeFontFamilyName
      ? resolveFontForFamily(
          activeFontFamilyName,
          s.fontFamily,
          customFonts,
          selectedBlock.detectedFontDescriptor
        )
      : null;

    const currentSelectValue = s.customFontId
      ? `custom:${s.customFontId}`
      : activeFontFamilyName &&
        !['Helvetica', 'Times Roman', 'Courier'].includes(activeFontFamilyName)
      ? `detected:${activeFontFamilyName}`
      : `std:${s.fontFamily}`;

    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto studio-scroll bg-white">
        <div className="px-4 py-3 border-b border-[#E2E5EC]">
          <h2 className="font-display text-[13px] font-semibold text-[#111827]">
            Text Formatting
          </h2>
          <p className="text-[11px] text-[#6B7280] mt-0.5">
            {selectedBlock.isOriginal ? 'Original PDF block' : 'Added text frame'}
            {selectedBlock.isModified ? ' · Modified' : ''}
          </p>
        </div>

        {/* Detected Font Recognition Banner */}
        {selectedBlock.detectedFontFamily && fontResolution && (
          <div
            className={`px-4 py-3 border-b border-[#E2E5EC] space-y-1.5 ${
              fontResolution.status === 'missing' ? 'bg-[#FFFBEB]/70' : 'bg-[#F8F9FB]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#6B7280]">File Font</span>
              <span
                title={selectedBlock.detectedPdfFont || selectedBlock.detectedFontFamily}
                className="font-mono text-[10px] text-[#6B7280] truncate max-w-[150px]"
              >
                {selectedBlock.detectedPdfFont || selectedBlock.detectedFontFamily}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#111827]">
              {fontResolution.status === 'missing' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
              ) : fontResolution.status === 'web' ? (
                <Globe className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
              )}
              <span className="truncate">{fontResolution.matchedFontLabel}</span>
            </div>
            {fontResolution.status === 'missing' && (
              <div className="space-y-2 pt-0.5">
                <p className="text-[11px] leading-relaxed text-[#92400E]">
                  {fontResolution.installAdvice}
                </p>
                {fontResolution.recommendedSimilar.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-medium text-[#78350F]">
                      Switch block to a similar font:
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {fontResolution.recommendedSimilar.map((sim) => (
                        <button
                          key={sim.family}
                          type="button"
                          title={sim.reason}
                          onClick={() => {
                            ensureGoogleFontLoaded(sim.family);
                            updateStyle({
                              customFontId: undefined,
                              customFontFamily: sim.family,
                            });
                          }}
                          className="px-2 py-0.5 text-[10px] font-medium text-[#1E40AF] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded transition-colors"
                        >
                          {sim.family}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onUploadFontForFamily(selectedBlock.detectedFontFamily)}
                  className="h-7 px-2.5 text-[11px] font-medium text-[#1D4ED8] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded inline-flex items-center gap-1 transition-colors"
                >
                  <Upload className="w-3 h-3" />
                  Upload {selectedBlock.detectedFontFamily} TTF/OTF
                </button>
              </div>
            )}
          </div>
        )}

        {/* Typography */}
        <div className="px-4 py-4 border-b border-[#E2E5EC] space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6B7280]">Typography</span>
            <button
              type="button"
              onClick={onOpenFontsAudit}
              className="text-[11px] font-medium text-[#1D4ED8] hover:underline"
            >
              Font audit
            </button>
          </div>

          <div>
            <label className="block text-[11px] text-[#4B5563] mb-1">Font Family</label>
            <select
              value={currentSelectValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('std:')) {
                  const fam = v.slice(4) as PdfFontFamily;
                  updateStyle({
                    fontFamily: fam,
                    customFontId: undefined,
                    customFontFamily:
                      fam === 'serif' ? 'Times Roman' : fam === 'mono' ? 'Courier' : 'Helvetica',
                  });
                } else if (v.startsWith('custom:')) {
                  const id = v.slice(7);
                  const cf = customFonts.find((f) => f.id === id);
                  if (cf) {
                    updateStyle({
                      customFontId: cf.id,
                      customFontFamily: cf.familyName,
                    });
                  }
                } else if (v.startsWith('detected:')) {
                  updateStyle({
                    customFontId: undefined,
                    customFontFamily: v.slice(9),
                  });
                }
              }}
              className="w-full h-8 px-2.5 text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
            >
              {selectedBlock.detectedFontFamily &&
                !['Helvetica', 'Times Roman', 'Courier'].includes(
                  selectedBlock.detectedFontFamily
                ) && (
                  <option value={`detected:${selectedBlock.detectedFontFamily}`}>
                    {selectedBlock.detectedFontFamily} (Original PDF Font)
                  </option>
                )}
              {activeFontFamilyName &&
                activeFontFamilyName !== selectedBlock.detectedFontFamily &&
                !['Helvetica', 'Times Roman', 'Courier'].includes(activeFontFamilyName) &&
                !s.customFontId && (
                  <option value={`detected:${activeFontFamilyName}`}>
                    {activeFontFamilyName} (Similar Web Font)
                  </option>
                )}
              {fontResolution && fontResolution.recommendedSimilar.length > 0 && (
                <optgroup label="Recommended Similar Fonts">
                  {fontResolution.recommendedSimilar
                    .filter((sim) => sim.family !== activeFontFamilyName)
                    .map((sim) => (
                      <option key={sim.family} value={`detected:${sim.family}`}>
                        {sim.family} (Similar)
                      </option>
                    ))}
                </optgroup>
              )}
              {customFonts.length > 0 && (
                <optgroup label="Uploaded Custom Fonts (Embedded)">
                  {Array.from(
                    customFonts
                      .reduce((acc, cf) => {
                        const key = cf.familyName.toLowerCase();
                        const existing = acc.get(key);
                        if (
                          !existing ||
                          ((cf.fontWeight ?? 400) < 600 && cf.fontStyle !== 'italic')
                        ) {
                          acc.set(key, cf);
                        }
                        return acc;
                      }, new Map<string, CustomFontAsset>())
                      .values()
                  ).map((cf) => (
                    <option key={cf.id} value={`custom:${cf.id}`}>
                      {cf.familyName} (Embedded Font)
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="PDF Standard Fonts">
                <option value="std:sans">Helvetica / Sans-Serif</option>
                <option value="std:serif">Times / Editorial Serif</option>
                <option value="std:mono">Courier / Monospace</option>
              </optgroup>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[#4B5563] mb-1">Size (pt)</label>
              <div className="flex items-center h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md overflow-hidden">
                <button
                  type="button"
                  onClick={() => updateStyle({ fontSize: Math.max(6, Math.round((s.fontSize - 1) * 10) / 10) })}
                  className="w-7 h-full flex items-center justify-center text-[#4B5563] hover:bg-[#ECEFF4] transition-colors"
                  aria-label="Decrease font size"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={6}
                  max={144}
                  step={0.5}
                  value={s.fontSize}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val) && val >= 5 && val <= 144) {
                      updateStyle({ fontSize: val });
                    }
                  }}
                  className="w-full text-center text-xs font-mono tabular-nums bg-transparent text-[#111827] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => updateStyle({ fontSize: Math.min(144, Math.round((s.fontSize + 1) * 10) / 10) })}
                  className="w-7 h-full flex items-center justify-center text-[#4B5563] hover:bg-[#ECEFF4] transition-colors"
                  aria-label="Increase font size"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#4B5563] mb-1">Style</label>
              <div className="grid grid-cols-4 h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5">
                {[
                  { key: 'bold', active: s.bold, icon: Bold, label: 'Bold' },
                  { key: 'italic', active: s.italic, icon: Italic, label: 'Italic' },
                  { key: 'underline', active: s.underline, icon: Underline, label: 'Underline' },
                  {
                    key: 'strikethrough',
                    active: s.strikethrough,
                    icon: Strikethrough,
                    label: 'Strikethrough',
                  },
                ].map((btn) => {
                  const Icon = btn.icon;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      title={btn.label}
                      onClick={() => updateStyle({ [btn.key]: !btn.active } as Partial<TextStyle>)}
                      className={`flex items-center justify-center rounded transition-colors ${
                        btn.active
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-[#4B5563] hover:bg-white hover:text-[#111827]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Fine-Tune Optical Stroke Thickness */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-[#4B5563]">Stroke Thickness</label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                  {(s.strokeWeight ?? 0) > 0 ? `+${(s.strokeWeight ?? 0).toFixed(2)}pt` : 'Default'}
                </span>
                {(s.strokeWeight ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => updateStyle({ strokeWeight: 0 })}
                    className="text-[10px] font-medium text-[#1D4ED8] hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={s.strokeWeight ?? 0}
              onChange={(e) => updateStyle({ strokeWeight: parseFloat(e.target.value) }, false)}
              onPointerUp={() => updateStyle({ strokeWeight: s.strokeWeight ?? 0 }, true)}
              aria-label="Adjust text stroke thickness"
              className="w-full accent-[#1D4ED8] cursor-pointer h-1.5"
            />
          </div>

          {/* Text Color + Color Wheel + Eyedropper */}
          <ColorWheelPicker
            label="Ink Color"
            value={s.color}
            eyedropperActive={eyedropperActive && eyedropperTarget === 'text'}
            onTogglePageEyedropper={() => onToggleEyedropper('text')}
            onChange={(hex, commit) => updateStyle({ color: hex }, Boolean(commit))}
          />
        </div>

        {/* Paragraph & Reflow */}
        <div className="px-4 py-4 border-b border-[#E2E5EC] space-y-3.5">
          <div className="text-[11px] font-medium text-[#6B7280]">Paragraph & Reflow</div>

          <div>
            <label className="block text-[11px] text-[#4B5563] mb-1">Alignment</label>
            <div className="grid grid-cols-4 h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5">
              {(
                [
                  { id: 'left', icon: AlignLeft, label: 'Align left' },
                  { id: 'center', icon: AlignCenter, label: 'Align center' },
                  { id: 'right', icon: AlignRight, label: 'Align right' },
                  { id: 'justify', icon: AlignJustify, label: 'Justify' },
                ] as Array<{ id: TextAlign; icon: React.ComponentType<{ className?: string }>; label: string }>
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => updateStyle({ align: item.id })}
                    className={`flex items-center justify-center rounded transition-colors ${
                      s.align === item.id
                        ? 'bg-white text-[#1D4ED8] shadow-xs'
                        : 'text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-[#4B5563]">Line Spacing</label>
              <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                {s.lineHeight.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={1.0}
              max={2.2}
              step={0.05}
              value={s.lineHeight}
              onChange={(e) => updateStyle({ lineHeight: parseFloat(e.target.value) }, false)}
              onPointerUp={() => updateStyle({ lineHeight: s.lineHeight }, true)}
              className="w-full accent-[#1D4ED8]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-[#4B5563]">Letter Spacing</label>
              <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                {s.letterSpacing.toFixed(1)} pt
              </span>
            </div>
            <input
              type="range"
              min={-1}
              max={6}
              step={0.2}
              value={s.letterSpacing}
              onChange={(e) => updateStyle({ letterSpacing: parseFloat(e.target.value) }, false)}
              onPointerUp={() => updateStyle({ letterSpacing: s.letterSpacing }, true)}
              className="w-full accent-[#1D4ED8]"
            />
          </div>
        </div>

        {/* Background Replacement Mask */}
        <div className="px-4 py-4 border-b border-[#E2E5EC] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#6B7280]">Background Match</span>
            {selectedBlock.isOriginal && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#6B7280]">
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-black/15"
                  style={{ backgroundColor: s.sampledBackgroundColor }}
                />
                {s.sampledBackgroundColor}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 h-8 bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-0.5 gap-0.5 text-[11px]">
            {[
              { id: 'auto', label: 'Auto' },
              { id: 'transparent', label: 'None' },
              { id: 'custom', label: 'Custom' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  if (m.id === 'auto') updateStyle({ backgroundColor: 'auto' });
                  else if (m.id === 'transparent') updateStyle({ backgroundColor: 'transparent' });
                  else updateStyle({ backgroundColor: s.sampledBackgroundColor || '#FFFFFF' });
                }}
                className={`rounded font-medium transition-colors whitespace-nowrap ${
                  bgMode === m.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {bgMode === 'custom' && (
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#4B5563]">Patch Fill</span>
              <input
                type="color"
                value={s.backgroundColor.startsWith('#') ? s.backgroundColor : '#FFFFFF'}
                onChange={(e) => updateStyle({ backgroundColor: e.target.value.toUpperCase() })}
                className="w-7 h-6 border border-[#E2E5EC] rounded cursor-pointer bg-white"
              />
            </div>
          )}
        </div>

        {/* Geometry & Actions */}
        <div className="px-4 py-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-[#F8F9FB] border border-[#E2E5EC] rounded-md px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[#6B7280]">X</span>
              <span className="font-mono tabular-nums text-[#111827]">
                {Math.round(selectedBlock.x)} pt
              </span>
            </div>
            <div className="bg-[#F8F9FB] border border-[#E2E5EC] rounded-md px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[#6B7280]">Y</span>
              <span className="font-mono tabular-nums text-[#111827]">
                {Math.round(selectedBlock.y)} pt
              </span>
            </div>
            <div className="bg-[#F8F9FB] border border-[#E2E5EC] rounded-md px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[#6B7280]">Width</span>
              <span className="font-mono tabular-nums text-[#111827]">
                {Math.round(selectedBlock.width)} pt
              </span>
            </div>
            <div className="bg-[#F8F9FB] border border-[#E2E5EC] rounded-md px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[#6B7280]">Height</span>
              <span className="font-mono tabular-nums text-[#111827]">
                {Math.round(selectedBlock.height)} pt
              </span>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            {selectedBlock.isOriginal && selectedBlock.isModified && (
              <button
                type="button"
                onClick={() => onRevertTextBlock(selectedPage.id, selectedBlock.id)}
                className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert to Original Text
              </button>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onDuplicateTextBlock(selectedPage.id, selectedBlock.id)}
                className="h-8 px-2.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] bg-white hover:bg-[#F8F9FB] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                Duplicate
              </button>
              <button
                type="button"
                onClick={() => onDeleteTextBlock(selectedPage.id, selectedBlock.id)}
                className="h-8 px-2.5 text-xs font-medium text-[#DC2626] bg-white hover:bg-[#FEF2F2] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {selectedBlock.isOriginal ? 'Clear' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- OVERLAY INSPECTOR ---
  if (selectedOverlay && selectedPage) {
    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto studio-scroll bg-white">
        <div className="px-4 py-3 border-b border-[#E2E5EC]">
          <h2 className="font-display text-[13px] font-semibold text-[#111827] capitalize">
            {selectedOverlay.type === 'shape'
              ? `${selectedOverlay.shapeKind} Shape`
              : `${selectedOverlay.type} Properties`}
          </h2>
          <p className="text-[11px] text-[#6B7280] mt-0.5">Selected page object</p>
        </div>

        <div className="px-4 py-4 space-y-4">
          {(selectedOverlay.type === 'highlight' ||
            selectedOverlay.type === 'underline' ||
            selectedOverlay.type === 'strikethrough') && (
            <>
              <ColorWheelPicker
                label="Markup Color"
                value={selectedOverlay.color}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'markup'}
                onTogglePageEyedropper={() => onToggleEyedropper('markup')}
                onChange={(hex, commit) =>
                  onUpdateOverlay(selectedPage.id, selectedOverlay.id, { color: hex }, Boolean(commit))
                }
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#4B5563]">Opacity</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {Math.round(selectedOverlay.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={selectedOverlay.opacity}
                  onChange={(e) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: parseFloat(e.target.value) },
                      false
                    )
                  }
                  onPointerUp={() =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: selectedOverlay.opacity },
                      true
                    )
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {selectedOverlay.type === 'ink' && (
            <>
              <ColorWheelPicker
                label="Stroke Color"
                value={selectedOverlay.strokeColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'ink'}
                onTogglePageEyedropper={() => onToggleEyedropper('ink')}
                onChange={(hex, commit) =>
                  onUpdateOverlay(
                    selectedPage.id,
                    selectedOverlay.id,
                    { strokeColor: hex },
                    Boolean(commit)
                  )
                }
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#4B5563]">Stroke Width</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {selectedOverlay.strokeWidth.toFixed(1)} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={28}
                  step={0.5}
                  value={selectedOverlay.strokeWidth}
                  onChange={(e) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { strokeWidth: parseFloat(e.target.value) },
                      false
                    )
                  }
                  onPointerUp={() =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { strokeWidth: selectedOverlay.strokeWidth },
                      true
                    )
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#4B5563]">Opacity</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {Math.round(selectedOverlay.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={selectedOverlay.opacity}
                  onChange={(e) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: parseFloat(e.target.value) },
                      false
                    )
                  }
                  onPointerUp={() =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: selectedOverlay.opacity },
                      true
                    )
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {selectedOverlay.type === 'shape' && (
            <>
              <ColorWheelPicker
                label="Stroke Color"
                value={selectedOverlay.strokeColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'shapeStroke'}
                onTogglePageEyedropper={() => onToggleEyedropper('shapeStroke')}
                onChange={(hex, commit) =>
                  onUpdateOverlay(
                    selectedPage.id,
                    selectedOverlay.id,
                    { strokeColor: hex },
                    Boolean(commit)
                  )
                }
              />
              {selectedOverlay.shapeKind !== 'line' && selectedOverlay.shapeKind !== 'arrow' && (
                <ColorWheelPicker
                  label="Fill Color"
                  value={selectedOverlay.fillColor}
                  allowTransparent
                  eyedropperActive={eyedropperActive && eyedropperTarget === 'shapeFill'}
                  onTogglePageEyedropper={() => onToggleEyedropper('shapeFill')}
                  onChange={(hex, commit) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { fillColor: hex },
                      Boolean(commit)
                    )
                  }
                />
              )}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#4B5563]">Border Width</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {selectedOverlay.strokeWidth} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  value={selectedOverlay.strokeWidth}
                  onChange={(e) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { strokeWidth: parseFloat(e.target.value) },
                      false
                    )
                  }
                  onPointerUp={() =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { strokeWidth: selectedOverlay.strokeWidth },
                      true
                    )
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[#4B5563]">Opacity</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {Math.round(selectedOverlay.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={selectedOverlay.opacity}
                  onChange={(e) =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: parseFloat(e.target.value) },
                      false
                    )
                  }
                  onPointerUp={() =>
                    onUpdateOverlay(
                      selectedPage.id,
                      selectedOverlay.id,
                      { opacity: selectedOverlay.opacity },
                      true
                    )
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {(selectedOverlay.type === 'image' || selectedOverlay.type === 'signature') && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#4B5563]">Opacity</label>
                <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                  {Math.round(selectedOverlay.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={selectedOverlay.opacity}
                onChange={(e) =>
                  onUpdateOverlay(
                    selectedPage.id,
                    selectedOverlay.id,
                    { opacity: parseFloat(e.target.value) },
                    false
                  )
                }
                className="w-full accent-[#1D4ED8]"
              />
            </div>
          )}

          {selectedOverlay.type === 'note' && (
            <div>
              <label className="block text-[11px] text-[#4B5563] mb-1">Comment Text</label>
              <textarea
                rows={4}
                value={selectedOverlay.content}
                onChange={(e) =>
                  onUpdateOverlay(
                    selectedPage.id,
                    selectedOverlay.id,
                    { content: e.target.value },
                    false
                  )
                }
                onBlur={() =>
                  onUpdateOverlay(
                    selectedPage.id,
                    selectedOverlay.id,
                    { content: selectedOverlay.content },
                    true
                  )
                }
                placeholder="Write a review comment..."
                className="w-full text-xs bg-[#F8F9FB] border border-[#E2E5EC] rounded-md p-2 text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          )}

          <div className="pt-2 border-t border-[#E2E5EC]">
            <button
              type="button"
              onClick={() => onDeleteOverlay(selectedPage.id, selectedOverlay.id)}
              className="w-full h-8 px-3 text-xs font-medium text-[#DC2626] bg-white hover:bg-[#FEF2F2] border border-[#E2E5EC] rounded-md flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected Object
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- DEFAULT DOCUMENT & TOOL SETTINGS INSPECTOR ---
  const totalTextEdits = doc.pages.reduce(
    (sum, p) => sum + p.textBlocks.filter((b) => b.isModified || !b.isOriginal).length,
    0
  );
  const totalOverlays = doc.pages.reduce((sum, p) => sum + p.overlays.length, 0);
  const missingFonts = fontAudit.filter((f) => f.status === 'missing').length;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto studio-scroll bg-white">
      <div className="px-4 py-3 border-b border-[#E2E5EC]">
        <h2 className="font-display text-[13px] font-semibold text-[#111827]">Document Properties</h2>
        <p className="text-[11px] text-[#6B7280] mt-0.5">
          Click any paragraph to edit text directly
        </p>
      </div>

      {/* Active Tool Pre-Configuration */}
      {(activeTool === 'highlight' ||
        activeTool === 'underline' ||
        activeTool === 'strikethrough' ||
        activeTool === 'ink' ||
        activeTool === 'marker' ||
        activeTool === 'pencil' ||
        activeTool === 'eraser' ||
        activeTool === 'rect' ||
        activeTool === 'roundedRect' ||
        activeTool === 'ellipse' ||
        activeTool === 'triangle' ||
        activeTool === 'line' ||
        activeTool === 'arrow') && (
        <div className="px-4 py-4 border-b border-[#E2E5EC] space-y-3.5">
          <div className="text-[11px] font-medium text-[#6B7280]">Active Tool Style</div>

          {(activeTool === 'highlight' ||
            activeTool === 'underline' ||
            activeTool === 'strikethrough') && (
            <ColorWheelPicker
              label="Markup Color"
              value={toolDefaults.markupColor}
              eyedropperActive={eyedropperActive && eyedropperTarget === 'markup'}
              onTogglePageEyedropper={() => onToggleEyedropper('markup')}
              onChange={(hex) => onUpdateToolDefaults({ markupColor: hex })}
            />
          )}

          {activeTool === 'ink' && (
            <>
              <ColorWheelPicker
                label="Pen Color"
                value={toolDefaults.inkColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'ink'}
                onTogglePageEyedropper={() => onToggleEyedropper('ink')}
                onChange={(hex) => onUpdateToolDefaults({ inkColor: hex })}
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Pen Weight</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {toolDefaults.inkWidth} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={14}
                  step={0.5}
                  value={toolDefaults.inkWidth}
                  onChange={(e) =>
                    onUpdateToolDefaults({ inkWidth: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {activeTool === 'marker' && (
            <>
              <ColorWheelPicker
                label="Marker Color"
                value={toolDefaults.markerColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'marker'}
                onTogglePageEyedropper={() => onToggleEyedropper('marker')}
                onChange={(hex) => onUpdateToolDefaults({ markerColor: hex })}
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Marker Tip Width</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {toolDefaults.markerWidth} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={28}
                  step={1}
                  value={toolDefaults.markerWidth}
                  onChange={(e) =>
                    onUpdateToolDefaults({ markerWidth: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Marker Opacity</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {Math.round(toolDefaults.markerOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.85}
                  step={0.05}
                  value={toolDefaults.markerOpacity}
                  onChange={(e) =>
                    onUpdateToolDefaults({ markerOpacity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {activeTool === 'pencil' && (
            <>
              <ColorWheelPicker
                label="Pencil Color"
                value={toolDefaults.pencilColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'pencil'}
                onTogglePageEyedropper={() => onToggleEyedropper('pencil')}
                onChange={(hex) => onUpdateToolDefaults({ pencilColor: hex })}
              />
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Lead Thickness</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {toolDefaults.pencilWidth} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={4}
                  step={0.25}
                  value={toolDefaults.pencilWidth}
                  onChange={(e) =>
                    onUpdateToolDefaults({ pencilWidth: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}

          {activeTool === 'eraser' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#4B5563]">Eraser Radius</span>
                <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                  {toolDefaults.eraserRadius} pt
                </span>
              </div>
              <input
                type="range"
                min={6}
                max={40}
                step={2}
                value={toolDefaults.eraserRadius}
                onChange={(e) =>
                  onUpdateToolDefaults({ eraserRadius: parseFloat(e.target.value) })
                }
                className="w-full accent-[var(--color-accent)]"
              />
              <p className="text-[11px] text-[#6B7280]">
                Drag over ink strokes, markers, highlights, or shapes to erase them.
              </p>
            </div>
          )}

          {(activeTool === 'rect' ||
            activeTool === 'roundedRect' ||
            activeTool === 'ellipse' ||
            activeTool === 'triangle' ||
            activeTool === 'line' ||
            activeTool === 'arrow') && (
            <>
              <ColorWheelPicker
                label="Stroke Color"
                value={toolDefaults.shapeStrokeColor}
                eyedropperActive={eyedropperActive && eyedropperTarget === 'shapeStroke'}
                onTogglePageEyedropper={() => onToggleEyedropper('shapeStroke')}
                onChange={(hex) => onUpdateToolDefaults({ shapeStrokeColor: hex })}
              />
              {activeTool !== 'line' && activeTool !== 'arrow' && (
                <ColorWheelPicker
                  label="Fill Color"
                  value={toolDefaults.shapeFillColor}
                  allowTransparent
                  eyedropperActive={eyedropperActive && eyedropperTarget === 'shapeFill'}
                  onTogglePageEyedropper={() => onToggleEyedropper('shapeFill')}
                  onChange={(hex) => onUpdateToolDefaults({ shapeFillColor: hex })}
                />
              )}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Border Width</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {toolDefaults.shapeStrokeWidth} pt
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  value={toolDefaults.shapeStrokeWidth}
                  onChange={(e) =>
                    onUpdateToolDefaults({ shapeStrokeWidth: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-[#4B5563]">Opacity</span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {Math.round((toolDefaults.shapeOpacity ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={toolDefaults.shapeOpacity ?? 1}
                  onChange={(e) =>
                    onUpdateToolDefaults({ shapeOpacity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* Document Summary */}
      <div className="px-4 py-4 border-b border-[#E2E5EC] space-y-2.5">
        <div className="text-[11px] font-medium text-[#6B7280]">Document Overview</div>
        <dl className="space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <dt className="text-[#6B7280]">Pages</dt>
            <dd className="font-mono tabular-nums text-[#111827]">{doc.pages.length}</dd>
          </div>
          {activePage && (
            <div className="flex items-center justify-between">
              <dt className="text-[#6B7280]">Current Sheet</dt>
              <dd className="font-mono tabular-nums text-[#111827]">
                {Math.round(activePage.width)} × {Math.round(activePage.height)} pt
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between">
            <dt className="text-[#6B7280]">Text Edits</dt>
            <dd className="font-mono tabular-nums text-[#111827]">{totalTextEdits}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-[#6B7280]">Annotations & Media</dt>
            <dd className="font-mono tabular-nums text-[#111827]">{totalOverlays}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-[#6B7280]">Fonts Detected</dt>
            <dd>
              <button
                type="button"
                onClick={onOpenFontsAudit}
                className="font-mono tabular-nums text-[#1D4ED8] hover:underline"
              >
                {fontAudit.length}
                {missingFonts > 0 ? ` (${missingFonts} missing)` : ''}
              </button>
            </dd>
          </div>
        </dl>
      </div>

      {/* Quick Document Actions */}
      <div className="px-4 py-4 space-y-2">
        <div className="text-[11px] font-medium text-[#6B7280] mb-1">Quick Actions</div>
        <button
          type="button"
          onClick={onInsertBlankPage}
          className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center gap-2 transition-colors"
        >
          <FilePlus2 className="w-3.5 h-3.5 text-[#4B5563]" />
          Insert Blank Page
        </button>
        <button
          type="button"
          onClick={onTriggerMergePdf}
          className="w-full h-8 px-3 text-xs font-medium text-[#111827] bg-[#F8F9FB] hover:bg-[#ECEFF4] border border-[#E2E5EC] rounded-md flex items-center gap-2 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5 text-[#4B5563]" />
          Merge Another PDF
        </button>
        <button
          type="button"
          onClick={onExportPdf}
          className="w-full h-8 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md flex items-center gap-2 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          Export Final PDF
        </button>
      </div>

      {/* Quiet Editing Tip */}
      <div className="mt-auto px-4 py-3.5 border-t border-[#E2E5EC] bg-[#F8F9FB]">
        <p className="text-[11px] leading-relaxed text-[#6B7280]">
          Double-click any text block on the page to edit copy directly. Drag side handles to reflow lines, or open the Assistant tab to summarize and preview edits.
        </p>
      </div>
    </div>
  );
};
