import React, { useEffect, useRef, useState } from 'react';
import type { PlaylistItem, TrackCues } from '@/lib/playout/model';
import { decodeTrack } from '@/services/playout/audioEngine';
import { cssColor, useWidth } from './waveDraw';

/** Peaks per file: enough for a player's width, small enough to keep a handful. */
const BINS = 1200;
/** Longer files (shows, mixes) are not decoded for the overview: too much memory. */
const MAX_SECONDS = 20 * 60;
const KEEP = 12;

interface Peaks {
  peaks: Float32Array;
  duration: number;
}

/** Recently used files, newest last; a file shared by two players is decoded once. */
const cache = new Map<string, Promise<Peaks>>();

const peaksOf = (item: PlaylistItem): Promise<Peaks> | null => {
  const key = item.path ?? item.blobUrl;
  if (!key || item.kind === 'stream' || (item.duration ?? 0) > MAX_SECONDS) return null;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = decodeTrack(item).then(buffer => {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const peaks = new Float32Array(BINS);
    const per = buffer.length / BINS;
    let max = 0;
    for (let b = 0; b < BINS; b++) {
      const from = Math.floor(b * per);
      const to = Math.min(buffer.length, Math.floor((b + 1) * per));
      let peak = 0;
      // Every other sample is plenty for an overview
      for (const data of channels) {
        for (let i = from; i < to; i += 2) {
          const v = Math.abs(data[i]);
          if (v > peak) peak = v;
        }
      }
      peaks[b] = peak;
      if (peak > max) max = peak;
    }
    if (max > 0) for (let b = 0; b < BINS; b++) peaks[b] /= max;
    return { peaks, duration: buffer.duration };
  });
  job.catch(() => cache.delete(key));
  cache.set(key, job);
  while (cache.size > KEEP) cache.delete(cache.keys().next().value!);
  return job;
};

interface DeckWaveProps {
  item: PlaylistItem | null;
  /** Play window, seconds in the file. */
  start: number;
  end: number | undefined;
  position: number;
  cues: TrackCues;
  playing: boolean;
  ending: boolean;
  onSeek?: (seconds: number) => void;
  seekTitle?: string;
  label: string;
}

/**
 * A player's overview: the waveform of the play window, the intro and the start-next zone,
 * what has played dimmed and a playhead. Falls back to a plain bar for streams, long files
 * and files that cannot be decoded.
 */
export const DeckWave: React.FC<DeckWaveProps> = ({ item, start, end, position, cues, playing, ending, onSeek, seekTitle, label }) => {
  const [boxRef, width] = useWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = item ? item.path ?? item.blobUrl ?? item.id : null;
  const [loaded, setLoaded] = useState<{ key: string; peaks: Peaks } | null>(null);
  // Only the waveform of the file loaded now
  const peaks = loaded && loaded.key === key ? loaded.peaks : null;
  const length = end !== undefined ? end - start : undefined;
  const progress = length ? Math.min(1, Math.max(0, (position - start) / length)) : 0;
  const pct = (time: number | undefined) => (time !== undefined && length ? `${Math.min(100, Math.max(0, ((time - start) / length) * 100))}%` : undefined);
  const height = 56;

  useEffect(() => {
    if (!item || !key) return;
    let current = true;
    peaksOf(item)?.then(p => current && setLoaded({ key, peaks: p }), () => undefined);
    return () => {
      current = false;
    };
    // The file, not the item object, decides the waveform
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks || !width || !length) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = cssColor(playing ? (ending ? '--color-bad' : '--color-ok') : '--color-ink-2');
    const mid = height / 2;
    const step = 2;
    for (let x = 0; x < width; x += step) {
      const t0 = start + (x / width) * length;
      const t1 = start + ((x + step) / width) * length;
      const b0 = Math.floor((t0 / peaks.duration) * BINS);
      const b1 = Math.max(b0 + 1, Math.floor((t1 / peaks.duration) * BINS));
      let peak = 0;
      for (let b = Math.max(0, b0); b < b1 && b < BINS; b++) if (peaks.peaks[b] > peak) peak = peaks.peaks[b];
      const h = Math.max(1, peak * mid * 0.92);
      ctx.fillRect(x, mid - h, step - 0.5, h * 2);
    }
  }, [peaks, width, start, length, playing, ending]);

  const seekable = !!onSeek && !!length && !playing;

  return (
    <div
      ref={boxRef}
      className={`relative h-14 overflow-hidden rounded-md ${item ? 'bg-paper-3' : 'border border-dashed border-rule'} ${seekable ? 'cursor-pointer' : ''}`}
      onClick={event => {
        if (!seekable) return;
        const rect = event.currentTarget.getBoundingClientRect();
        onSeek!(start + ((event.clientX - rect.left) / rect.width) * length!);
      }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(length ?? 0)}
      aria-valuenow={Math.round(Math.max(0, position - start))}
      title={seekable ? seekTitle : undefined}
    >
      {pct(cues.introEnd) && <div className="absolute inset-y-0 left-0 bg-info/15" style={{ width: pct(cues.introEnd) }} />}
      {pct(cues.startNext) && <div className="absolute inset-y-0 right-0 bg-warn/20" style={{ left: pct(cues.startNext) }} />}
      {peaks && length ? (
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      ) : item ? (
        // No waveform (stream, long file, still decoding): a plain bar
        <div className={`absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 ${playing ? (ending ? 'bg-bad/30' : 'bg-ok/30') : 'bg-rule'}`} />
      ) : null}
      {pct(cues.introEnd) && <div className="absolute inset-y-0 w-0.5 bg-warn" style={{ left: pct(cues.introEnd) }} />}
      {progress > 0 && (
        <>
          {/* What has played: dimmed */}
          <div className="absolute inset-y-0 left-0 bg-paper-3/70" style={{ width: `${progress * 100}%` }} />
          <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${progress * 100}%` }} />
        </>
      )}
    </div>
  );
};
