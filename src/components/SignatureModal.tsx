import React, { useEffect, useRef, useState } from 'react';
import { PenTool, Trash2, Type, Upload, X } from 'lucide-react';
import { SavedSignature, createId } from '../types/pdf';

interface SignatureModalProps {
  isOpen: boolean;
  savedSignatures: SavedSignature[];
  onClose: () => void;
  onSaveAndPlace: (sig: SavedSignature) => void;
  onPlaceExisting: (sig: SavedSignature) => void;
  onDeleteSaved: (id: string) => void;
}

const SIG_INKS = [
  { label: 'Ink Black', hex: '#0F172A' },
  { label: 'Formal Navy', hex: '#1E3A8A' },
  { label: 'Cobalt Blue', hex: '#1D4ED8' },
];

const TYPE_STYLES = [
  { id: 'script', label: 'Fluid Script', font: 'italic 54px "Caveat", cursive' },
  { id: 'editorial', label: 'Editorial Italic', font: 'italic 42px "Playfair Display", Georgia, serif' },
  { id: 'clean', label: 'Modern Sans', font: 'italic 500 38px "DM Sans", sans-serif' },
];

/**
 * Crops transparent margins from a signature canvas so the placed PNG fits tightly.
 */
function exportTrimmedCanvas(canvas: HTMLCanvasElement): { dataUrl: string; aspectRatio: number } | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hasPixels = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (imgData[(y * width + x) * 4 + 3] > 10) {
        hasPixels = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!hasPixels) return null;

  const pad = 12;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(width - cropX, maxX - minX + pad * 2);
  const cropH = Math.min(height - cropY, maxY - minY + pad * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(10, cropW);
  out.height = Math.max(10, cropH);
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return {
    dataUrl: out.toDataURL('image/png'),
    aspectRatio: cropW / Math.max(1, cropH),
  };
}

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  savedSignatures,
  onClose,
  onSaveAndPlace,
  onPlaceExisting,
  onDeleteSaved,
}) => {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#0F172A');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [typedText, setTypedText] = useState('Elena Vance');
  const [typedStyle, setTypedStyle] = useState(TYPE_STYLES[0].id);
  const [uploadedPreview, setUploadedPreview] = useState<{ dataUrl: string; aspectRatio: number } | null>(null);
  const [hasDrawn, setHasDrawn] = useState(false);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setHasDrawn(false);
    const canvas = drawCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPtRef.current = pt;
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !drawCanvasRef.current || !lastPtRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearPad = () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        setUploadedPreview({
          dataUrl,
          aspectRatio: (img.naturalWidth || 300) / Math.max(1, img.naturalHeight || 100),
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleConfirm = () => {
    if (tab === 'draw') {
      const canvas = drawCanvasRef.current;
      if (!canvas) return;
      const exported = exportTrimmedCanvas(canvas);
      if (!exported) return;
      onSaveAndPlace({
        id: createId('sig'),
        label: 'Handwritten Signature',
        dataUrl: exported.dataUrl,
        aspectRatio: exported.aspectRatio,
        createdAt: Date.now(),
      });
    } else if (tab === 'type') {
      const clean = typedText.trim();
      if (!clean) return;
      const styleDef = TYPE_STYLES.find((t) => t.id === typedStyle) || TYPE_STYLES[0];
      const off = document.createElement('canvas');
      off.width = 720;
      off.height = 180;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.font = styleDef.font;
      ctx.fillStyle = inkColor;
      ctx.textBaseline = 'middle';
      ctx.fillText(clean, 24, 96);
      const exported = exportTrimmedCanvas(off);
      if (!exported) return;
      onSaveAndPlace({
        id: createId('sig'),
        label: clean,
        dataUrl: exported.dataUrl,
        aspectRatio: exported.aspectRatio,
        createdAt: Date.now(),
      });
    } else if (tab === 'upload' && uploadedPreview) {
      onSaveAndPlace({
        id: createId('sig'),
        label: 'Uploaded Signature',
        dataUrl: uploadedPreview.dataUrl,
        aspectRatio: uploadedPreview.aspectRatio,
        createdAt: Date.now(),
      });
    }
  };

  const canConfirm =
    (tab === 'draw' && hasDrawn) ||
    (tab === 'type' && typedText.trim().length > 0) ||
    (tab === 'upload' && uploadedPreview !== null);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[540px] bg-white border border-[#E2E5EC] rounded-xl shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E5EC]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Signature Studio
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Create a signature, then click anywhere on a page to place it
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
            aria-label="Close Signature Studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 bg-[#F8F9FB] border border-[#E2E5EC] rounded-lg p-1 gap-1">
            {[
              { id: 'draw', label: 'Draw', icon: PenTool },
              { id: 'type', label: 'Type', icon: Type },
              { id: 'upload', label: 'Upload', icon: Upload },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as 'draw' | 'type' | 'upload')}
                  className={`h-8 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    tab === item.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Workspace */}
        <div className="p-5 space-y-4">
          {tab === 'draw' && (
            <div className="space-y-3">
              <div className="relative bg-[#F8F9FB] border border-dashed border-[#CBD5E1] rounded-lg overflow-hidden">
                <canvas
                  ref={drawCanvasRef}
                  width={960}
                  height={320}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="w-full h-[168px] cursor-crosshair touch-none block"
                />
                {!hasDrawn && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="text-xs text-[#94A3B8]">Sign here with mouse or trackpad</span>
                  </div>
                )}
                <div className="absolute left-6 right-6 bottom-7 border-b border-[#CBD5E1]/80 pointer-events-none" />
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    {SIG_INKS.map((ink) => (
                      <button
                        key={ink.hex}
                        type="button"
                        title={ink.label}
                        onClick={() => setInkColor(ink.hex)}
                        className={`w-5 h-5 rounded-full border ${
                          inkColor === ink.hex
                            ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30 scale-110'
                            : 'border-[#CBD5E1]'
                        }`}
                        style={{ backgroundColor: ink.hex }}
                      />
                    ))}
                  </div>
                  <div className="h-4 w-px bg-[#E2E5EC]" />
                  <div className="flex items-center gap-1 text-[11px]">
                    {[
                      { label: 'Fine', val: 2 },
                      { label: 'Medium', val: 3 },
                      { label: 'Bold', val: 4.5 },
                    ].map((w) => (
                      <button
                        key={w.label}
                        type="button"
                        onClick={() => setStrokeWidth(w.val)}
                        className={`px-2 py-1 rounded transition-colors ${
                          strokeWidth === w.val
                            ? 'bg-[#EFF6FF] text-[#1D4ED8] font-medium'
                            : 'text-[#6B7280] hover:text-[#111827]'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPad}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#111827]"
                >
                  Clear pad
                </button>
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-3">
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Type your full name"
                className="w-full h-9 px-3 text-sm bg-[#F8F9FB] border border-[#E2E5EC] rounded-md text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
              />
              <div className="grid grid-cols-1 gap-2">
                {TYPE_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setTypedStyle(st.id)}
                    className={`w-full px-4 py-3 text-left rounded-lg border transition-colors flex items-center justify-between ${
                      typedStyle === st.id
                        ? 'border-[#1D4ED8] bg-[#EFF6FF]/50'
                        : 'border-[#E2E5EC] bg-[#F8F9FB] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <span
                      style={{
                        color: inkColor,
                        fontFamily:
                          st.id === 'script'
                            ? '"Caveat", cursive'
                            : st.id === 'editorial'
                            ? '"Playfair Display", Georgia, serif'
                            : '"DM Sans", sans-serif',
                        fontStyle: 'italic',
                        fontSize: st.id === 'script' ? '28px' : '22px',
                      }}
                    >
                      {typedText || 'Your Signature'}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">{st.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {SIG_INKS.map((ink) => (
                  <button
                    key={ink.hex}
                    type="button"
                    title={ink.label}
                    onClick={() => setInkColor(ink.hex)}
                    className={`w-5 h-5 rounded-full border ${
                      inkColor === ink.hex
                        ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30 scale-110'
                        : 'border-[#CBD5E1]'
                    }`}
                    style={{ backgroundColor: ink.hex }}
                  />
                ))}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center h-40 border border-dashed border-[#CBD5E1] rounded-lg bg-[#F8F9FB] hover:bg-[#F1F5F9] cursor-pointer transition-colors">
                {uploadedPreview ? (
                  <img
                    src={uploadedPreview.dataUrl}
                    alt="Uploaded signature preview"
                    className="max-h-32 max-w-[85%] object-contain"
                  />
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-[#6B7280] mb-2" />
                    <span className="text-xs font-medium text-[#111827]">
                      Choose PNG or JPG signature image
                    </span>
                    <span className="text-[11px] text-[#6B7280] mt-0.5">
                      Transparent PNG recommended
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadChange}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {/* Saved Signatures */}
          {savedSignatures.length > 0 && (
            <div className="pt-3 border-t border-[#E2E5EC]">
              <div className="text-[11px] font-medium text-[#6B7280] mb-2">
                Saved Signatures ({savedSignatures.length})
              </div>
              <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto studio-scroll">
                {savedSignatures.map((sig) => (
                  <div
                    key={sig.id}
                    className="group relative flex items-center justify-between border border-[#E2E5EC] rounded-md px-2.5 py-2 bg-[#F8F9FB] hover:border-[#1D4ED8] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onPlaceExisting(sig)}
                      className="flex-1 flex items-center justify-start h-8 overflow-hidden"
                      title="Click to place this signature"
                    >
                      <img
                        src={sig.dataUrl}
                        alt={sig.label}
                        className="max-h-8 max-w-full object-contain"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSaved(sig.id)}
                      className="p-1 text-[#9CA3AF] hover:text-[#DC2626] opacity-0 group-hover:opacity-100 transition-opacity"
                      aria-label="Delete saved signature"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#F8F9FB] border-t border-[#E2E5EC] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] bg-white border border-[#E2E5EC] rounded-md transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="h-8 px-4 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-md transition-colors"
          >
            Save & Place Signature
          </button>
        </div>
      </div>
    </div>
  );
};
