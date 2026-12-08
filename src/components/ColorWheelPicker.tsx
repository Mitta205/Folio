import React, { useEffect, useRef, useState } from 'react';
import { Ban, ChevronDown, Pipette } from 'lucide-react';
import { loadRecentColors, pushRecentColor } from '../lib/settings';

interface ColorWheelPickerProps {
  label: string;
  value: string; // '#RRGGBB' or 'transparent'
  allowTransparent?: boolean;
  eyedropperActive?: boolean;
  onTogglePageEyedropper?: () => void;
  onChange: (hex: string, commit?: boolean) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 29, g: 78, b: 216 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clamp(Math.round(r), 0, 255), clamp(Math.round(g), 0, 255), clamp(Math.round(b), 0, 255)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h >= 0 && h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

const WHEEL_SIZE = 156;
const QUICK_PRESETS = [
  '#111827',
  '#1D4ED8',
  '#0F766E',
  '#16A34A',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#FFFFFF',
];

export const ColorWheelPicker: React.FC<ColorWheelPickerProps> = ({
  label,
  value,
  allowTransparent = false,
  eyedropperActive = false,
  onTogglePageEyedropper,
  onChange,
}) => {
  const isTransparent = value === 'transparent';
  const safeHex = isTransparent ? '#1D4ED8' : value.startsWith('#') ? value : '#1D4ED8';
  const rgb = hexToRgb(safeHex);
  const initialHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);

  const [expanded, setExpanded] = useState(false);
  const [hsv, setHsv] = useState(initialHsv);
  const [hexDraft, setHexDraft] = useState(safeHex.toUpperCase());
  const [recentColors, setRecentColors] = useState<string[]>(() => loadRecentColors());
  const wheelCanvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  // Sync internal HSV & hex draft when external value changes
  useEffect(() => {
    if (isTransparent) return;
    const nextRgb = hexToRgb(safeHex);
    const nextHsv = rgbToHsv(nextRgb.r, nextRgb.g, nextRgb.b);
    setHsv((prev) => ({
      h: nextHsv.s < 0.01 ? prev.h : nextHsv.h,
      s: nextHsv.s,
      v: nextHsv.v,
    }));
    setHexDraft(safeHex.toUpperCase());
  }, [safeHex, isTransparent]);

  // Draw the HSV polar color wheel onto canvas whenever expanded or brightness (v) changes
  useEffect(() => {
    if (!expanded) return;
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(WHEEL_SIZE * dpr);
    if (canvas.width !== pxSize || canvas.height !== pxSize) {
      canvas.width = pxSize;
      canvas.height = pxSize;
    }

    const img = ctx.createImageData(pxSize, pxSize);
    const data = img.data;
    const radius = pxSize / 2;

    for (let y = 0; y < pxSize; y++) {
      for (let x = 0; x < pxSize; x++) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.hypot(dx, dy);
        const idx = (y * pxSize + x) * 4;
        if (dist <= radius) {
          let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (angle < 0) angle += 360;
          const sat = clamp(dist / radius, 0, 1);
          const col = hsvToRgb(angle, sat, hsv.v);
          data[idx] = col.r;
          data[idx + 1] = col.g;
          data[idx + 2] = col.b;
          // Anti-aliased circular edge
          const edgeAlpha = dist > radius - 1.5 ? clamp((radius - dist) / 1.5, 0, 1) : 1;
          data[idx + 3] = Math.round(edgeAlpha * 255);
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [expanded, hsv.v]);

  const commitColor = (hex: string, commit = true) => {
    const norm = hex.toUpperCase();
    setHexDraft(norm);
    if (commit) {
      setRecentColors(pushRecentColor(norm));
    }
    onChange(norm, commit);
  };

  const pickFromWheelEvent = (clientX: number, clientY: number, commit: boolean) => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    const sat = clamp(Math.hypot(dx, dy) / radius, 0, 1);
    const nextV = hsv.v < 0.08 ? 1 : hsv.v;
    const nextHsv = { h: angle, s: sat, v: nextV };
    setHsv(nextHsv);
    const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
    commitColor(rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b), commit);
  };

  const handleNativeEyeDropper = async () => {
    const win = window as unknown as {
      EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
    };
    if (win.EyeDropper) {
      try {
        const dropper = new win.EyeDropper();
        const result = await dropper.open();
        if (result?.sRGBHex) {
          commitColor(result.sRGBHex, true);
          return;
        }
      } catch {
        // User cancelled native eyedropper
        return;
      }
    }
    onTogglePageEyedropper?.();
  };

  // Marker position on the wheel
  const rad = (hsv.h * Math.PI) / 180;
  const markerR = hsv.s * (WHEEL_SIZE / 2 - 2);
  const markerX = WHEEL_SIZE / 2 + Math.cos(rad) * markerR;
  const markerY = WHEEL_SIZE / 2 + Math.sin(rad) * markerR;

  const fullBrightRgb = hsvToRgb(hsv.h, hsv.s, 1);
  const fullBrightHex = rgbToHex(fullBrightRgb.r, fullBrightRgb.g, fullBrightRgb.b);

  return (
    <div className="space-y-2">
      {/* Compact Trigger Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">{label}</span>
        <div className="flex items-center gap-1.5">
          {allowTransparent && (
            <button
              type="button"
              onClick={() => onChange('transparent', true)}
              title="No Fill (Transparent)"
              className={`h-6 px-1.5 rounded border text-[10px] font-medium inline-flex items-center gap-1 transition-colors ${
                isTransparent
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)] text-[var(--color-accent)]'
                  : 'border-[var(--color-border-hairline)] bg-[var(--color-surface-subtle)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Ban className="w-2.5 h-2.5" />
              None
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="h-6 pl-1.5 pr-2 rounded border border-[var(--color-border-hairline)] bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface)] inline-flex items-center gap-1.5 transition-colors"
            title="Open color wheel & picker"
          >
            <span
              className="w-3.5 h-3.5 rounded-[3px] border border-black/15 relative overflow-hidden shrink-0"
              style={{
                backgroundColor: isTransparent ? '#FFFFFF' : safeHex,
              }}
            >
              {isTransparent && (
                <span className="absolute inset-0 block bg-[linear-gradient(135deg,transparent_44%,#DC2626_45%,#DC2626_55%,transparent_56%)]" />
              )}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[var(--color-ink)]">
              {isTransparent ? 'None' : safeHex}
            </span>
            <ChevronDown
              className={`w-3 h-3 text-[var(--color-ink-muted)] transition-transform ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {/* Quick Swatch Strip (always 1-click accessible) */}
      <div className="flex items-center gap-1 flex-wrap">
        {QUICK_PRESETS.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => commitColor(hex, true)}
            title={hex}
            className={`w-5 h-5 rounded border transition-transform ${
              !isTransparent && safeHex.toUpperCase() === hex
                ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)] scale-110'
                : 'border-black/15 hover:scale-105'
            }`}
            style={{ backgroundColor: hex }}
            aria-label={`Select color ${hex}`}
          />
        ))}

        {/* Native HTML Color Picker Shortcut */}
        <label
          title="System color picker"
          className="w-5 h-5 rounded border border-[var(--color-border-hairline)] bg-[conic-gradient(red,yellow,lime,aqua,blue,magenta,red)] cursor-pointer relative overflow-hidden ml-auto shrink-0 hover:scale-105 transition-transform"
        >
          <input
            type="color"
            value={safeHex}
            onChange={(e) => commitColor(e.target.value, false)}
            onBlur={(e) => commitColor(e.target.value, true)}
            className="opacity-0 absolute inset-0 cursor-pointer"
            aria-label={`${label} system color picker`}
          />
        </label>

        {/* Page / Screen Eyedropper */}
        {onTogglePageEyedropper && (
          <button
            type="button"
            onClick={onTogglePageEyedropper}
            title="Pick color from PDF page"
            className={`w-5 h-5 rounded border flex items-center justify-center transition-colors shrink-0 ${
              eyedropperActive
                ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)]'
                : 'bg-[var(--color-surface-subtle)] text-[var(--color-ink-secondary)] border-[var(--color-border-hairline)] hover:text-[var(--color-ink)]'
            }`}
            aria-label={`Pick ${label} from PDF page`}
          >
            <Pipette className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Expandable Full HSV Color Wheel + Brightness + Hex/RGB + Recent */}
      {expanded && (
        <div className="p-3 rounded-lg border border-[var(--color-border-hairline)] bg-[var(--color-surface-subtle)] space-y-3">
          {/* Interactive Circular Color Wheel */}
          <div className="flex flex-col items-center gap-2.5">
            <div
              className="relative select-none touch-none rounded-full shadow-inner"
              style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
              onPointerDown={(e) => {
                draggingRef.current = true;
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                pickFromWheelEvent(e.clientX, e.clientY, false);
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current) return;
                pickFromWheelEvent(e.clientX, e.clientY, false);
              }}
              onPointerUp={(e) => {
                if (!draggingRef.current) return;
                draggingRef.current = false;
                pickFromWheelEvent(e.clientX, e.clientY, true);
              }}
            >
              <canvas
                ref={wheelCanvasRef}
                style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
                className="block rounded-full cursor-crosshair"
              />
              {/* Wheel Reticle */}
              <div
                className="pointer-events-none absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(15,23,42,0.55)]"
                style={{
                  left: markerX,
                  top: markerY,
                  backgroundColor: safeHex,
                }}
              />
            </div>

            {/* Brightness (Value) Slider */}
            <div className="w-full space-y-1">
              <div className="flex items-center justify-between text-[10px] text-[var(--color-ink-muted)]">
                <span>Brightness</span>
                <span className="font-mono tabular-nums">{Math.round(hsv.v * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(hsv.v * 100)}
                onChange={(e) => {
                  const nextV = Number(e.target.value) / 100;
                  const nextHsv = { ...hsv, v: nextV };
                  setHsv(nextHsv);
                  const nextRgb = hsvToRgb(nextHsv.h, nextHsv.s, nextHsv.v);
                  commitColor(rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b), false);
                }}
                onPointerUp={() => {
                  const nextRgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
                  commitColor(rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b), true);
                }}
                aria-label="Color brightness"
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-black/10"
                style={{
                  background: `linear-gradient(to right, #000000, ${fullBrightHex})`,
                }}
              />
            </div>
          </div>

          {/* Hex Input + Native Picker + Screen Eyedropper */}
          <div className="flex items-center gap-1.5">
            <div className="flex-1 flex items-center h-7 px-2 rounded border border-[var(--color-border-hairline)] bg-[var(--color-surface)]">
              <span className="text-[10px] font-mono text-[var(--color-ink-muted)] mr-1">HEX</span>
              <input
                type="text"
                value={hexDraft}
                onChange={(e) => {
                  const raw = e.target.value.toUpperCase();
                  setHexDraft(raw);
                  const cleaned = raw.startsWith('#') ? raw : `#${raw}`;
                  if (/^#[0-9A-F]{6}$/.test(cleaned)) {
                    commitColor(cleaned, true);
                  }
                }}
                onBlur={() => setHexDraft(safeHex.toUpperCase())}
                maxLength={7}
                className="w-full text-[11px] font-mono tabular-nums bg-transparent text-[var(--color-ink)] focus:outline-none"
                aria-label={`${label} hex value`}
              />
            </div>

            <button
              type="button"
              onClick={handleNativeEyeDropper}
              title="Color Eyedropper"
              className={`h-7 px-2 rounded border text-[11px] font-medium inline-flex items-center gap-1 transition-colors shrink-0 ${
                eyedropperActive
                  ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)]'
                  : 'bg-[var(--color-surface)] text-[var(--color-ink-secondary)] border-[var(--color-border-hairline)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Pipette className="w-3 h-3" />
              Pick
            </button>
          </div>

          {/* RGB Readout */}
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums text-[var(--color-ink-muted)]">
            <div className="px-2 py-1 rounded bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex justify-between">
              <span>R</span>
              <span className="text-[var(--color-ink)]">{rgb.r}</span>
            </div>
            <div className="px-2 py-1 rounded bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex justify-between">
              <span>G</span>
              <span className="text-[var(--color-ink)]">{rgb.g}</span>
            </div>
            <div className="px-2 py-1 rounded bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex justify-between">
              <span>B</span>
              <span className="text-[var(--color-ink)]">{rgb.b}</span>
            </div>
          </div>

          {/* Recent Custom Colors */}
          {recentColors.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] text-[var(--color-ink-muted)]">Recent Colors</div>
              <div className="flex items-center gap-1 flex-wrap">
                {recentColors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => commitColor(hex, true)}
                    title={hex}
                    className="w-4 h-4 rounded-xs border border-black/15 hover:scale-110 transition-transform"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
