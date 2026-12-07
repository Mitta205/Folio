import React, { useEffect, useRef } from 'react';
import { PageDescriptor } from '../types/pdf';
import { renderPdfPageToCanvas } from '../lib/pdfEngine';

interface PageThumbnailProps {
  page: PageDescriptor;
  sourceBytes: Uint8Array | null;
  targetWidth?: number;
}

export const PageThumbnail: React.FC<PageThumbnailProps> = ({
  page,
  sourceBytes,
  targetWidth = 148,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scale = targetWidth / Math.max(1, page.width);
  const displayHeight = Math.round(page.height * scale);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!page.sourceId || !sourceBytes) {
      canvas.width = targetWidth * 2;
      canvas.height = Math.max(1, displayHeight * 2);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    let cancelled = false;
    renderPdfPageToCanvas(
      page.sourceId,
      sourceBytes,
      page.sourcePageNumber,
      page.rotation,
      scale,
      canvas
    ).catch(() => {
      if (!cancelled) {
        // Keep clean white canvas fallback on error
      }
    });

    return () => {
      cancelled = true;
    };
  }, [page.sourceId, page.sourcePageNumber, page.rotation, page.width, page.height, sourceBytes, scale, targetWidth, displayHeight]);

  const modifiedCount =
    page.textBlocks.filter((b) => b.isModified || !b.isOriginal).length + page.overlays.length;

  return (
    <div
      className="relative bg-white border border-[#E2E5EC] rounded overflow-hidden mx-auto"
      style={{ width: targetWidth, height: displayHeight }}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        style={{ width: targetWidth, height: displayHeight }}
      />
      {modifiedCount > 0 && (
        <div
          title={`${modifiedCount} edit${modifiedCount === 1 ? '' : 's'} on page`}
          className="absolute bottom-1.5 right-1.5 bg-[#111827]/80 text-white text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
        >
          {modifiedCount}
        </div>
      )}
    </div>
  );
};
