import React, { useEffect, useRef } from 'react';
import { BANDS, BAND_COUNT, formatFrequency } from '@/lib/rta/bands';
import { TOLERANCE_DB } from '@/lib/rta/analysis';
import { useT } from '@/i18n/useT';
import { t as tr } from '@/i18n/i18n';

export type ChartView = 'spectrum' | 'deviation';

export interface RTAChartProps {
  view: ChartView;
  /** Live band levels (dBFS), read every animation frame */
  liveLevelsRef: React.RefObject<number[] | null>;
  /** Averaged measurement (dBFS) */
  measurementDb?: number[] | null;
  noiseFloorDb?: number[] | null;
  /** Target curve aligned to the measurement (dBFS) */
  targetDb?: number[] | null;
  /** Deviation from target per band (dB), for the deviation view */
  deviations?: (number | null)[] | null;
  /** Deviation after the suggested EQ (dB) */
  correctedDeviations?: (number | null)[] | null;
  className?: string;
}

const SPECTRUM_SPAN_DB = 60;
const DEVIATION_RANGE_DB = 15;
const LOG_MIN = Math.log10(BANDS[0].lower);
const LOG_MAX = Math.log10(BANDS[BAND_COUNT - 1].upper);
const AXIS_LABELS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const PADDING = { top: 16, right: 16, bottom: 28, left: 44 };

interface Palette {
  background: string;
  grid: string;
  text: string;
  textMuted: string;
  primary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
}

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    background: v('--scheme-bg', '#0f172a'),
    grid: v('--scheme-border', '#475569'),
    text: v('--scheme-text', '#ffffff'),
    textMuted: v('--scheme-text-secondary', '#cbd5e1'),
    primary: v('--scheme-primary', '#10b981'),
    accent: v('--scheme-accent', '#3b82f6'),
    success: v('--scheme-success', '#10b981'),
    warning: v('--scheme-warning', '#f59e0b'),
    danger: v('--scheme-danger', '#ef4444'),
  };
}

const withAlpha = (color: string, alpha: number) => {
  if (!color.startsWith('#') || (color.length !== 7 && color.length !== 4)) return color;
  const hex = color.length === 4 ? color.replace(/#(.)(.)(.)/, '#$1$1$2$2$3$3') : color;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/** Canvas 1/3-octave chart, redrawn every animation frame from refs to avoid React re-renders. */
export const RTAChart: React.FC<RTAChartProps> = props => {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  const hoverRef = useRef<number | null>(null);
  const spectrumTopRef = useRef(-10);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let palette = readPalette();
    const observer = new MutationObserver(() => {
      palette = readPalette();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'style'] });

    let width = 0;
    let height = 0;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = container.clientWidth;
      height = container.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    let frame = 0;
    const draw = () => {
      drawChart(ctx, width, height, palette, propsRef.current, hoverRef.current, spectrumTopRef);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resizeObserver.disconnect();
    };
  }, []);

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const plotWidth = rect.width - PADDING.left - PADDING.right;
    const t = (event.clientX - rect.left - PADDING.left) / plotWidth;
    const frequency = 10 ** (LOG_MIN + t * (LOG_MAX - LOG_MIN));
    const index = BANDS.findIndex(b => frequency >= b.lower && frequency < b.upper);
    hoverRef.current = index >= 0 ? index : null;
  };

  return (
    <div ref={containerRef} className={`relative w-full ${props.className ?? ''}`}>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full cursor-crosshair"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => (hoverRef.current = null)}
        role="img"
        aria-label={props.view === 'spectrum' ? t('rta.13OctaveSpectrum') : t('rta.deviationFromTargetCurve')}
      />
    </div>
  );
};

function drawChart(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: Palette,
  props: RTAChartProps,
  hover: number | null,
  spectrumTopRef: React.RefObject<number>,
) {
  const plot = {
    left: PADDING.left,
    top: PADDING.top,
    width: width - PADDING.left - PADDING.right,
    height: height - PADDING.top - PADDING.bottom,
  };
  if (plot.width <= 0 || plot.height <= 0) return;

  const xOf = (frequency: number) =>
    plot.left + ((Math.log10(frequency) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * plot.width;

  const live = props.liveLevelsRef.current;
  const isSpectrum = props.view === 'spectrum';

  // Y range: spectrum auto-ranges with hysteresis; deviation is fixed ±15 dB
  let yMax: number;
  let yMin: number;
  if (isSpectrum) {
    const visible = [...(live ?? []), ...(props.measurementDb ?? [])].filter(Number.isFinite);
    const loudest = visible.length ? Math.max(...visible) : -30;
    const wanted = Math.ceil((loudest + 6) / 10) * 10;
    if (wanted > spectrumTopRef.current || wanted < spectrumTopRef.current - 10) {
      spectrumTopRef.current = Math.min(10, wanted);
    }
    yMax = spectrumTopRef.current;
    yMin = yMax - SPECTRUM_SPAN_DB;
  } else {
    yMax = DEVIATION_RANGE_DB;
    yMin = -DEVIATION_RANGE_DB;
  }
  const yOf = (db: number) => plot.top + ((yMax - Math.max(yMin, Math.min(yMax, db))) / (yMax - yMin)) * plot.height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  // Grid
  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  const yStep = isSpectrum ? 10 : 5;
  for (let db = yMin; db <= yMax; db += yStep) {
    const y = Math.round(yOf(db)) + 0.5;
    ctx.strokeStyle = withAlpha(palette.grid, db === 0 && !isSpectrum ? 0.9 : 0.35);
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.left + plot.width, y);
    ctx.stroke();
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(isSpectrum ? `${db}` : `${db > 0 ? '+' : ''}${db}`, plot.left - 8, y);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const frequency of AXIS_LABELS) {
    const x = Math.round(xOf(frequency)) + 0.5;
    ctx.strokeStyle = withAlpha(palette.grid, 0.35);
    ctx.beginPath();
    ctx.moveTo(x, plot.top);
    ctx.lineTo(x, plot.top + plot.height);
    ctx.stroke();
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(formatFrequency(frequency).replace(' ', ''), x, plot.top + plot.height + 8);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, plot.width, plot.height);
  ctx.clip();

  const barGeometry = (i: number) => {
    const x0 = xOf(BANDS[i].lower);
    const x1 = xOf(BANDS[i].upper);
    const gap = Math.max(1, (x1 - x0) * 0.15);
    return { x: x0 + gap / 2, w: x1 - x0 - gap, cx: (x0 + x1) / 2 };
  };

  const strokeLine = (values: (number | null)[], color: string, dash: number[] = [], lineWidth = 2) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let pen = false;
    values.forEach((value, i) => {
      if (value === null || !Number.isFinite(value)) {
        pen = false;
        return;
      }
      const { cx } = barGeometry(i);
      if (pen) ctx.lineTo(cx, yOf(value));
      else ctx.moveTo(cx, yOf(value));
      pen = true;
    });
    ctx.stroke();
    ctx.setLineDash([]);
  };

  if (isSpectrum) {
    // Target with tolerance band
    if (props.targetDb) {
      ctx.fillStyle = withAlpha(palette.success, 0.12);
      ctx.beginPath();
      props.targetDb.forEach((t, i) => {
        const { cx } = barGeometry(i);
        if (i === 0) ctx.moveTo(cx, yOf(t + TOLERANCE_DB));
        else ctx.lineTo(cx, yOf(t + TOLERANCE_DB));
      });
      for (let i = BAND_COUNT - 1; i >= 0; i--) {
        ctx.lineTo(barGeometry(i).cx, yOf(props.targetDb[i] - TOLERANCE_DB));
      }
      ctx.closePath();
      ctx.fill();
    }

    if (props.noiseFloorDb) {
      ctx.fillStyle = withAlpha(palette.textMuted, 0.12);
      props.noiseFloorDb.forEach((db, i) => {
        const { x, w } = barGeometry(i);
        ctx.fillRect(x, yOf(db), w, plot.top + plot.height - yOf(db));
      });
    }

    if (live) {
      live.forEach((db, i) => {
        const { x, w } = barGeometry(i);
        const y = yOf(db);
        const gradient = ctx.createLinearGradient(0, y, 0, plot.top + plot.height);
        gradient.addColorStop(0, withAlpha(palette.accent, 0.95));
        gradient.addColorStop(1, withAlpha(palette.accent, 0.35));
        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, w, plot.top + plot.height - y);
      });
    }

    if (props.targetDb) strokeLine(props.targetDb, withAlpha(palette.success, 0.9), [6, 4], 1.5);
    if (props.measurementDb) strokeLine(props.measurementDb, palette.warning, [], 2.5);
  } else {
    // Tolerance band around 0 dB
    ctx.fillStyle = withAlpha(palette.success, 0.1);
    ctx.fillRect(plot.left, yOf(TOLERANCE_DB), plot.width, yOf(-TOLERANCE_DB) - yOf(TOLERANCE_DB));

    props.deviations?.forEach((deviation, i) => {
      const { x, w, cx } = barGeometry(i);
      if (deviation === null) {
        ctx.fillStyle = withAlpha(palette.textMuted, 0.4);
        ctx.fillRect(cx - 1, yOf(0) - 1, 2, 2);
        return;
      }
      const magnitude = Math.abs(deviation);
      const color = magnitude <= TOLERANCE_DB ? palette.success : magnitude <= 6 ? palette.warning : palette.danger;
      ctx.fillStyle = withAlpha(color, 0.8);
      const y0 = yOf(0);
      const y1 = yOf(deviation);
      ctx.fillRect(x, Math.min(y0, y1), w, Math.max(1, Math.abs(y1 - y0)));
    });

    if (props.correctedDeviations) strokeLine(props.correctedDeviations, palette.accent, [5, 3], 2);
  }

  ctx.restore();

  // Hover readout
  if (hover !== null) {
    const { x, w, cx } = barGeometry(hover);
    ctx.fillStyle = withAlpha(palette.text, 0.08);
    ctx.fillRect(x, plot.top, w, plot.height);

    const fmt = (db: number | null | undefined, signed = false) =>
      db === null || db === undefined || !Number.isFinite(db) ? '—' : `${signed && db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
    const lines = [formatFrequency(BANDS[hover].nominal)];
    if (isSpectrum) {
      if (live) lines.push(`Live ${fmt(live[hover])}`);
      if (props.measurementDb) lines.push(tr('rta.measured', { value: fmt(props.measurementDb[hover]) }));
      if (props.targetDb) lines.push(tr('rta.target', { value: fmt(props.targetDb[hover]) }));
      if (props.noiseFloorDb) lines.push(tr('rta.noise', { value: fmt(props.noiseFloorDb[hover]) }));
    } else {
      lines.push(tr('rta.deviation', { value: fmt(props.deviations?.[hover], true) }));
      if (props.correctedDeviations) lines.push(tr('rta.afterEq2', { value: fmt(props.correctedDeviations[hover], true) }));
    }

    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const boxWidth = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16;
    const boxHeight = lines.length * 16 + 10;
    const bx = Math.min(width - boxWidth - 4, Math.max(4, cx + 10));
    const by = plot.top + 6;
    ctx.fillStyle = withAlpha(palette.background, 0.92);
    ctx.strokeStyle = withAlpha(palette.grid, 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxWidth, boxHeight, 6);
    ctx.fill();
    ctx.stroke();
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? palette.text : palette.textMuted;
      ctx.fillText(line, bx + 8, by + 6 + i * 16);
    });
  }
}
