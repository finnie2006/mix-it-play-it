import React from 'react';
import { cn } from '@/lib/utils';

const MIN_DB = -60;
const toPercent = (db: number) => Math.max(0, Math.min(100, ((db - MIN_DB) / -MIN_DB) * 100));

/** Horizontal dBFS meter with RMS bar, peak tick and target zone (−35 … −15 dBFS). */
export const LevelMeter: React.FC<{ rmsDbfs: number; peakDbfs: number; active: boolean }> = ({ rmsDbfs, peakDbfs, active }) => {
  const rms = active ? toPercent(rmsDbfs) : 0;
  const peak = active ? toPercent(peakDbfs) : 0;
  const clipping = active && peakDbfs >= -1;
  const fmt = (db: number) => (active && Number.isFinite(db) ? db.toFixed(1) : '—');

  return (
    <div className="space-y-1.5">
      <div className="relative h-3 overflow-hidden rounded-full bg-slate-900/70 ring-1 ring-inset ring-slate-700">
        {/* Target zone */}
        <div
          className="absolute inset-y-0 bg-emerald-500/15"
          style={{ left: `${toPercent(-35)}%`, width: `${toPercent(-15) - toPercent(-35)}%` }}
        />
        <div
          className={cn(
            'absolute inset-y-0 left-0 rounded-full transition-[width] duration-100',
            rmsDbfs > -6 ? 'bg-red-500' : rmsDbfs > -15 ? 'bg-amber-400' : 'bg-emerald-500',
          )}
          style={{ width: `${rms}%` }}
        />
        {active && <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `calc(${peak}% - 1px)` }} />}
      </div>
      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
        <span>RMS {fmt(rmsDbfs)} dBFS</span>
        <span className={cn(clipping && 'font-semibold text-red-400')}>{clipping ? 'CLIP' : `Peak ${fmt(peakDbfs)}`}</span>
      </div>
    </div>
  );
};
