import React from 'react';
import {
  Check,
  ExternalLink,
  HardDrive,
  History,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Unlink,
} from 'lucide-react';
import {
  AssistantStatusResponse,
  StudioAccent,
  StudioDensity,
  StudioSettings,
  StudioTheme,
} from '../types/pdf';
import { ACCENT_PALETTES, DEFAULT_STUDIO_SETTINGS } from '../lib/settings';

interface SettingsWorkspaceProps {
  settings: StudioSettings;
  assistantStatus: AssistantStatusResponse | null;
  selectedModel: string;
  savedDocsCount: number;
  savedSignaturesCount: number;
  savedFontsCount: number;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onResetSettings: () => void;
  onChangeModel: (modelId: string) => void;
  onConnectOpenRouter: () => void;
  onDisconnectOpenRouter: () => void;
  onReturnToEditor: () => void;
}

const THEME_OPTIONS: Array<{
  id: StudioTheme;
  label: string;
  desc: string;
  canvasBg: string;
  surfaceBg: string;
  inkColor: string;
}> = [
  {
    id: 'light',
    label: 'Light Studio',
    desc: 'Crisp neutral paper & cool canvas',
    canvasBg: '#EEF0F4',
    surfaceBg: '#FFFFFF',
    inkColor: '#111827',
  },
  {
    id: 'warm',
    label: 'Warm Paper',
    desc: 'Soft archival stone & ivory chrome',
    canvasBg: '#EFECE6',
    surfaceBg: '#FAF8F4',
    inkColor: '#1C1917',
  },
  {
    id: 'dark',
    label: 'Dark Slate',
    desc: 'Low-glare dark workspace chrome',
    canvasBg: '#0F131B',
    surfaceBg: '#161B26',
    inkColor: '#F1F5F9',
  },
];

const ToggleRow: React.FC<{
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-2.5">
    <div className="min-w-0">
      <div className="text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">{label}</div>
      <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] mt-0.5">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[var(--color-accent)]' : 'bg-[#CBD5E1] dark:bg-[#334155]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  </div>
);

export const SettingsWorkspace: React.FC<SettingsWorkspaceProps> = ({
  settings,
  assistantStatus,
  selectedModel,
  savedDocsCount,
  savedSignaturesCount,
  savedFontsCount,
  onUpdateSettings,
  onResetSettings,
  onChangeModel,
  onConnectOpenRouter,
  onDisconnectOpenRouter,
  onReturnToEditor,
}) => {
  const openrouterConnected = Boolean(assistantStatus?.openrouterConnected);
  const allModels = assistantStatus?.openrouterModels || [];
  const recommended = assistantStatus?.recommendedModels || [];

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#F4F5F7] dark:bg-[#0F131B]">
      <div className="max-w-3xl mx-auto px-6 py-7 space-y-6">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-[#111827] dark:text-[#F1F5F9] tracking-tight">
              Studio Settings
            </h1>
            <p className="text-xs text-[#6B7280] dark:text-[#94A3B8] mt-0.5">
              Customize Folio’s look, canvas behavior, history timeline, and saved OpenRouter connection.
            </p>
          </div>
          <button
            type="button"
            onClick={onReturnToEditor}
            className="h-8 px-3.5 text-xs font-medium text-[#111827] dark:text-[#F1F5F9] bg-white dark:bg-[#161B26] hover:bg-[#ECEFF4] dark:hover:bg-[#273043] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md transition-colors whitespace-nowrap"
          >
            Back to Editor
          </button>
        </div>

        {/* SECTION 1: Appearance & Look */}
        <section className="bg-white dark:bg-[#161B26] border border-[#E2E5EC] dark:border-[#273043] rounded-xl p-5 space-y-5">
          <div className="flex items-center gap-2 border-b border-[#ECEFF4] dark:border-[#273043] pb-3">
            <Palette className="w-4 h-4 text-[var(--color-accent)]" />
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Appearance &amp; Look
            </h2>
          </div>

          {/* Theme Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
              Workspace Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {THEME_OPTIONS.map((opt) => {
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: opt.id })}
                    className={`text-left p-3 rounded-lg border transition-colors space-y-2 ${
                      active
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                        : 'border-[#E2E5EC] dark:border-[#2C374D] bg-[#F8F9FB] dark:bg-[#1A202E] hover:border-[#CBD5E1] dark:hover:border-[#475569]'
                    }`}
                  >
                    <div
                      className="h-10 rounded-md border border-black/10 p-1.5 flex items-center gap-1.5"
                      style={{ backgroundColor: opt.canvasBg }}
                    >
                      <div
                        className="w-5 h-full rounded-xs border border-black/10"
                        style={{ backgroundColor: opt.surfaceBg }}
                      />
                      <div className="flex-1 h-full rounded-xs bg-white border border-black/10 flex flex-col justify-center px-1.5 gap-1">
                        <div className="h-1 w-2/3 rounded-full bg-black/20" />
                        <div className="h-1 w-1/2 rounded-full bg-black/10" />
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#111827] dark:text-[#F1F5F9]">
                        {opt.label}
                      </span>
                      {active && <Check className="w-3.5 h-3.5 text-[var(--color-accent)]" />}
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8]">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
              Accent Color
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(Object.keys(ACCENT_PALETTES) as StudioAccent[]).map((accentKey) => {
                const pal = ACCENT_PALETTES[accentKey];
                const active = settings.accent === accentKey;
                return (
                  <button
                    key={accentKey}
                    type="button"
                    onClick={() => onUpdateSettings({ accent: accentKey })}
                    className={`px-2.5 py-2 rounded-lg border flex items-center gap-2 transition-colors ${
                      active
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                        : 'border-[#E2E5EC] dark:border-[#2C374D] bg-[#F8F9FB] dark:bg-[#1A202E] hover:bg-white dark:hover:bg-[#232B3D]'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                      style={{ backgroundColor: pal.main }}
                    />
                    <span className="text-[11px] font-medium text-[#111827] dark:text-[#F1F5F9] truncate">
                      {pal.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density */}
          <div className="flex items-center justify-between gap-4 pt-1">
            <div>
              <div className="text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Interface Density
              </div>
              <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] mt-0.5">
                Adjust page spacing and studio chrome padding
              </div>
            </div>
            <div className="grid grid-cols-2 h-8 bg-[#F8F9FB] dark:bg-[#1A202E] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md p-0.5 gap-0.5 text-[11px] w-[184px]">
              {(['comfortable', 'compact'] as StudioDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdateSettings({ density: d })}
                  className={`rounded font-medium capitalize transition-colors ${
                    settings.density === d
                      ? 'bg-white dark:bg-[#273043] text-[#111827] dark:text-[#F1F5F9] shadow-xs'
                      : 'text-[#6B7280] dark:text-[#94A3B8]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[#ECEFF4] dark:divide-[#273043] border-t border-[#ECEFF4] dark:border-[#273043] pt-1">
            <ToggleRow
              label="Canvas Dot Grid"
              description="Show a subtle architectural dot grid behind PDF sheets"
              checked={settings.canvasGrid}
              onChange={(v) => onUpdateSettings({ canvasGrid: v })}
            />
            <ToggleRow
              label="Page Paper Shadows"
              description="Display crisp drop shadows around floating PDF pages"
              checked={settings.pageShadows}
              onChange={(v) => onUpdateSettings({ pageShadows: v })}
            />
            <ToggleRow
              label="Page Dimension Captions"
              description="Show page number and PDF point dimensions below each sheet"
              checked={settings.showPageCaptions}
              onChange={(v) => onUpdateSettings({ showPageCaptions: v })}
            />
            <ToggleRow
              label="Text Block Hover Outlines"
              description="Highlight editable PDF text regions on hover while in Edit Text mode"
              checked={settings.showTextOutlines}
              onChange={(v) => onUpdateSettings({ showTextOutlines: v })}
            />
          </div>
        </section>

        {/* SECTION 2: Editor, Zoom & History */}
        <section className="bg-white dark:bg-[#161B26] border border-[#E2E5EC] dark:border-[#273043] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#ECEFF4] dark:border-[#273043] pb-3">
            <Sliders className="w-4 h-4 text-[var(--color-accent)]" />
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Editor, Zoom &amp; History
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Default Startup Zoom
              </label>
              <select
                value={String(settings.defaultZoom)}
                onChange={(e) =>
                  onUpdateSettings({
                    defaultZoom: e.target.value === 'fit' ? 'fit' : Number(e.target.value),
                  })
                }
                className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9]"
              >
                <option value="0.75">75%</option>
                <option value="1">100%</option>
                <option value="1.15">115% (Studio Default)</option>
                <option value="1.25">125%</option>
                <option value="1.5">150%</option>
                <option value="fit">Fit Page Width</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Zoom Button Step
              </label>
              <select
                value={String(settings.zoomStep)}
                onChange={(e) => onUpdateSettings({ zoomStep: Number(e.target.value) })}
                className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9]"
              >
                <option value="0.1">10% per step (Fine)</option>
                <option value="0.15">15% per step (Balanced)</option>
                <option value="0.25">25% per step (Fast)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Max Undo History Steps
              </label>
              <select
                value={String(settings.maxHistorySteps)}
                onChange={(e) => onUpdateSettings({ maxHistorySteps: Number(e.target.value) })}
                className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9]"
              >
                <option value="25">25 steps</option>
                <option value="50">50 steps (Recommended)</option>
                <option value="80">80 steps</option>
                <option value="100">100 steps</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Auto-Save Interval
              </label>
              <select
                value={String(settings.autoSaveMs)}
                onChange={(e) => onUpdateSettings({ autoSaveMs: Number(e.target.value) })}
                className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9]"
              >
                <option value="600">Instant (0.6s after edit)</option>
                <option value="2000">Balanced (2s after edit)</option>
                <option value="5000">Relaxed (5s after edit)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
              Default Reviewer Name (Sticky Notes)
            </label>
            <input
              type="text"
              value={settings.reviewerName}
              onChange={(e) => onUpdateSettings({ reviewerName: e.target.value })}
              placeholder="Reviewer"
              className="w-full sm:w-72 h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:border-[var(--color-accent)]"
            />
          </div>

          <div className="border-t border-[#ECEFF4] dark:border-[#273043] pt-1">
            <ToggleRow
              label="Show On-Screen History Panel"
              description="Keep the live History timeline visible on screen coupled with Ctrl+Z / Ctrl+Shift+Z"
              checked={settings.showHistoryPanel}
              onChange={(v) => onUpdateSettings({ showHistoryPanel: v })}
            />
          </div>
        </section>

        {/* SECTION 3: OpenRouter Saved OAuth Connection */}
        <section className="bg-white dark:bg-[#161B26] border border-[#E2E5EC] dark:border-[#273043] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#ECEFF4] dark:border-[#273043] pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--color-accent)]" />
              <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F1F5F9]">
                OpenRouter API Connection
              </h2>
            </div>
            <span
              className={`text-xs font-medium ${
                openrouterConnected
                  ? 'text-[#16A34A] dark:text-[#4ADE80]'
                  : 'text-[#6B7280] dark:text-[#94A3B8]'
              }`}
            >
              {openrouterConnected
                ? assistantStatus?.openrouterSource === 'oauth'
                  ? 'Connected via Saved OAuth'
                  : 'Connected via Environment'
                : 'Not Connected'}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#4B5563] dark:text-[#CBD5E1]">
            Folio uses OpenRouter exclusively for AI document editing, summaries, and hybrid font glyph synthesis. Once authorized via OAuth, your connection is persisted automatically across sessions.
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            {openrouterConnected ? (
              <>
                {assistantStatus?.openrouterSource === 'oauth' && (
                  <button
                    type="button"
                    onClick={onDisconnectOpenRouter}
                    className="h-9 px-3.5 text-xs font-medium text-[#DC2626] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#450A0A]/40 hover:bg-[#FEE2E2] border border-[#FECACA] dark:border-[#7F1D1D] rounded-md inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Disconnect Saved OAuth
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onConnectOpenRouter}
                className="h-9 px-4 text-xs font-medium text-white bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] rounded-md inline-flex items-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Connect OpenRouter via OAuth
              </button>
            )}
          </div>

          {openrouterConnected && (
            <div className="space-y-1.5 pt-1">
              <label className="block text-xs font-medium text-[#111827] dark:text-[#F1F5F9]">
                Default Assistant Model
              </label>
              <select
                value={selectedModel}
                onChange={(e) => onChangeModel(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-[#F8F9FB] dark:bg-[#1E2534] border border-[#E2E5EC] dark:border-[#2C374D] rounded-md text-[#111827] dark:text-[#F1F5F9]"
              >
                {recommended.length > 0 && (
                  <optgroup label="Recommended Models">
                    {recommended.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                      </option>
                    ))}
                  </optgroup>
                )}
                {allModels.length > 0 && (
                  <optgroup label="All OpenRouter Models">
                    {allModels.slice(0, 80).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}

          {assistantStatus?.callbackUrl && (
            <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] pt-1">
              OAuth Callback URL:{' '}
              <code className="font-mono text-[#111827] dark:text-[#CBD5E1] break-all">
                {assistantStatus.callbackUrl}
              </code>
            </div>
          )}
        </section>

        {/* SECTION 4: Local Storage & Reset */}
        <section className="bg-white dark:bg-[#161B26] border border-[#E2E5EC] dark:border-[#273043] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-[#ECEFF4] dark:border-[#273043] pb-3">
            <HardDrive className="w-4 h-4 text-[var(--color-accent)]" />
            <h2 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F1F5F9]">
              Browser Storage &amp; Defaults
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-[#E2E5EC] dark:border-[#2C374D] bg-[#F8F9FB] dark:bg-[#1A202E] px-3.5 py-2.5">
              <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8]">Saved Drafts</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-[#111827] dark:text-[#F1F5F9] mt-0.5">
                {savedDocsCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#E2E5EC] dark:border-[#2C374D] bg-[#F8F9FB] dark:bg-[#1A202E] px-3.5 py-2.5">
              <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8]">Saved Font Faces</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-[#111827] dark:text-[#F1F5F9] mt-0.5">
                {savedFontsCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#E2E5EC] dark:border-[#2C374D] bg-[#F8F9FB] dark:bg-[#1A202E] px-3.5 py-2.5">
              <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8]">Saved Signatures</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-[#111827] dark:text-[#F1F5F9] mt-0.5">
                {savedSignaturesCount}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <div className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 shrink-0" />
              Resetting preferences restores default appearance and editor behavior without deleting your PDFs or fonts.
            </div>
            <button
              type="button"
              disabled={JSON.stringify(settings) === JSON.stringify(DEFAULT_STUDIO_SETTINGS)}
              onClick={onResetSettings}
              className="h-8 px-3 text-xs font-medium text-[#111827] dark:text-[#F1F5F9] bg-[#F8F9FB] dark:bg-[#1E2534] hover:bg-[#ECEFF4] dark:hover:bg-[#273043] disabled:opacity-40 border border-[#E2E5EC] dark:border-[#2C374D] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
