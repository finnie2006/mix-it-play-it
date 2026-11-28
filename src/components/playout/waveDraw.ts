import { useEffect, useRef, useState } from 'react';
import type { Envelope } from '@/lib/playout/waveform';

// Shared by the mix editor and the voice track editor

/** 83.456 → "1:23.45" */
export const formatPrecise = (seconds: number | undefined) => {
  if (seconds === undefined || !Number.isFinite(seconds)) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

/** "1:23.45" or "83.45" → seconds */
export const parsePrecise = (text: string): number | undefined => {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return undefined;
  const parts = trimmed.split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return undefined;
  return parts.reduce((total, part) => total * 60 + part, 0);
};

export const cssColor = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim() || '#ccc';

export const useWidth = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

/** Draws peaks (outer) and RMS (inner) for a time range into a canvas. */
export const drawWave = (
  ctx: CanvasRenderingContext2D, env: Envelope, start: number, end: number, width: number, height: number,
  colors: { peak: string; rms: string },
) => {
  const mid = height / 2;
  const blocksPerPx = (end - start) / env.blockSeconds / width;
  for (let x = 0; x < width; x++) {
    const from = Math.floor((start / env.blockSeconds) + x * blocksPerPx);
    const to = Math.max(from + 1, Math.floor((start / env.blockSeconds) + (x + 1) * blocksPerPx));
    let peak = 0;
    let rms = 0;
    if (to <= 0 || from >= env.peak.length) continue; // outside the file (transition view)
    for (let b = Math.max(0, from); b < to && b < env.peak.length; b++) {
      if (env.peak[b] > peak) peak = env.peak[b];
      if (env.rms[b] > rms) rms = env.rms[b];
    }
    const ph = Math.max(0.5, peak * mid * 0.95);
    const rh = Math.max(0.5, Math.min(ph, rms * mid * 1.3));
    ctx.fillStyle = colors.peak;
    ctx.fillRect(x, mid - ph, 1, ph * 2);
    ctx.fillStyle = colors.rms;
    ctx.fillRect(x, mid - rh, 1, rh * 2);
  }
};
