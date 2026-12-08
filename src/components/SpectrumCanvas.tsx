import { useEffect, useRef } from 'react';
import type { LiveSignals, PaletteId } from '../types/signals';
import { STAGE_PALETTES } from '../scenes/palettes';

interface SpectrumCanvasProps {
  signalsRef: React.RefObject<LiveSignals>;
  paletteId: PaletteId;
}

/**
 * Ultra-Low-Latency 30Hz Spectrum & Band Meter Canvas.
 * - Eliminates expensive CPU software `ctx.shadowBlur`
 * - Caches LinearGradient per palette/height
 * - Skips every other frame (30Hz) so 99% of main-thread & GPU budget goes to the 60FPS WebGL Stage.
 */
export function SpectrumCanvas({ signalsRef, paletteId }: SpectrumCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useRef<PaletteId>(paletteId);
  paletteRef.current = paletteId;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let frameSkip = 0;
    let cachedGrad: CanvasGradient | null = null;
    let cachedPaletteId: PaletteId | null = null;

    const draw = () => {
      rafId = requestAnimationFrame(draw);
      frameSkip = (frameSkip + 1) & 1;
      if (frameSkip !== 0) return; // 30Hz lightweight HUD refresh

      const signals = signalsRef.current;
      if (!signals) return;

      const width = 276;
      const height = 104;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        cachedGrad = null;
      }

      ctx.fillStyle = '#121314';
      ctx.fillRect(0, 0, width, height);

      const palette = STAGE_PALETTES[paletteRef.current];
      const specHeight = 52;

      if (!cachedGrad || cachedPaletteId !== palette.id) {
        cachedPaletteId = palette.id;
        cachedGrad = ctx.createLinearGradient(0, specHeight, 0, 0);
        cachedGrad.addColorStop(0, palette.secondaryHex);
        cachedGrad.addColorStop(0.6, palette.primaryHex);
        cachedGrad.addColorStop(1, palette.accentHex);
      }

      const barCount = 32;
      const gap = 2;
      const barWidth = (width - gap * (barCount - 1)) / barCount;
      const freq = signals.frequencyData;
      const maxBin = Math.floor(freq.length * 0.55);

      ctx.fillStyle = cachedGrad;
      for (let i = 0; i < barCount; i++) {
        const t = i / barCount;
        const binIdx = Math.min(maxBin - 1, Math.floor(t * t * maxBin));
        const val = (freq[binIdx] ?? 0) / 255;
        const barH = Math.max(2, val * specHeight);
        ctx.fillRect(i * (barWidth + gap), specHeight - barH, barWidth, barH);
      }

      ctx.fillStyle = 'rgba(244,244,242,0.12)';
      ctx.fillRect(0, specHeight + 1, width, 1);

      const meterY = specHeight + 9;
      const bands = [
        { label: 'BASS', value: signals.bass, color: palette.primaryHex },
        { label: 'MID', value: signals.mid, color: palette.secondaryHex },
        { label: 'HIGH', value: signals.treble, color: palette.accentHex },
      ];

      ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      const trackX = 34;
      const trackW = width - 92;

      for (let idx = 0; idx < 3; idx++) {
        const b = bands[idx];
        const y = meterY + idx * 13;
        ctx.fillStyle = '#8A8C8E';
        ctx.fillText(b.label, 4, y + 8);

        ctx.fillStyle = 'rgba(244,244,242,0.08)';
        ctx.fillRect(trackX, y + 2, trackW, 5);

        ctx.fillStyle = b.color;
        ctx.fillRect(trackX, y + 2, Math.min(1, b.value) * trackW, 5);
      }

      // Fast Beat LED (no shadowBlur!)
      const rightX = width - 48;
      const isBeat = signals.beatIntensity > 0.25;
      if (isBeat) {
        ctx.fillStyle = 'rgba(255, 89, 0, 0.28)';
        ctx.beginPath();
        ctx.arc(rightX + 8, meterY + 11, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isBeat ? palette.primaryHex : 'rgba(244,244,242,0.18)';
      ctx.beginPath();
      ctx.arc(rightX + 8, meterY + 11, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isBeat ? '#F4F4F2' : '#8A8C8E';
      ctx.fillText('BEAT', rightX + 17, meterY + 14);
      ctx.fillStyle = '#A8BBD6';
      ctx.fillText(`${Math.round(signals.fps)} FPS`, rightX + 2, meterY + 33);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [signalsRef]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-[94px] block rounded-[4px] bg-[#111214] border border-white/[0.08]"
    />
  );
}
