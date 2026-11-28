import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Crosshair, Loader2, Minus, Play, Plus, Scan, Square, Wand2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CueMarker, PlaylistItem, PlayoutTrack, TrackCues, displayTitle, normalizeCues } from '@/lib/playout/model';
import { Envelope, autoCues, computeEnvelope } from '@/lib/playout/waveform';
import { decodeTrack } from '@/services/playout/audioEngine';
import { playoutService } from '@/services/playout/playoutService';
import { usePlayout } from '@/hooks/usePlayout';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Artwork } from './Artwork';

interface MarkerSpec {
  key: CueMarker;
  label: string;
  hotkey: string;
  /** CSS colour token. */
  color: string;
  help: string;
}

const MARKERS: MarkerSpec[] = [
  { key: 'cueIn', label: 'Cue in', hotkey: 'I', color: '--color-ok', help: 'Playback starts here' },
  { key: 'introEnd', label: 'Intro end', hotkey: 'T', color: '--color-info', help: 'Players count down to the vocals' },
  { key: 'startNext', label: 'Start next', hotkey: 'N', color: '--color-warn', help: 'Players count down to the next item' },
  { key: 'cueOut', label: 'Cue out', hotkey: 'O', color: '--color-bad', help: 'Playback ends here' },
];

const MIN_SPAN = 1;
const HIT_PX = 7;

/** 83.456 → "1:23.45" */
const formatPrecise = (seconds: number | undefined) => {
  if (seconds === undefined || !Number.isFinite(seconds)) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

/** "1:23.45" or "83.45" → seconds */
const parsePrecise = (text: string): number | undefined => {
  const trimmed = text.trim().replace(',', '.');
  if (!trimmed) return undefined;
  const parts = trimmed.split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return undefined;
  return parts.reduce((total, part) => total * 60 + part, 0);
};

const cssColor = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim() || '#ccc';

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);

interface MixEditorProps {
  track: PlayoutTrack | null;
  onClose: () => void;
}

export const MixEditor: React.FC<MixEditorProps> = ({ track, onClose }) => (
  <Dialog open={!!track} onOpenChange={open => !open && onClose()}>
    <DialogContent className="max-h-[94vh] w-[min(96vw,90rem)] max-w-none overflow-y-auto border-rule bg-paper-2 text-ink sm:max-w-none">
      {track && <MixEditorBody key={track.id} track={track} onClose={onClose} />}
    </DialogContent>
  </Dialog>
);

const MixEditorBody: React.FC<{ track: PlayoutTrack; onClose: () => void }> = ({ track, onClose }) => {
  const playout = usePlayout();
  const [env, setEnv] = useState<Envelope | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cues, setCues] = useState<TrackCues>(() => playoutService.getCues(track));
  const [view, setView] = useState<{ start: number; end: number } | null>(null);
  const [cursor, setCursor] = useState(0);
  const duration = env?.duration ?? track.duration ?? 0;

  const [mode, setMode] = useState<'track' | 'transition'>('track');

  // Transition: the item that follows this one (by default the next one in the playlist)
  // Numbered as in the playlist
  const candidates = useMemo(
    () => playout.settings.playlist.map((item, i) => ({ ...item, position: i + 1 })).filter(item => item.id !== track.id),
    [playout.settings.playlist, track.id],
  );
  const [nextId, setNextId] = useState<string | null>(() => defaultNextId(playoutService.getSettings().playlist, track));
  const nextTrack = candidates.find(item => item.id === nextId) ?? null;
  const [nextCues, setNextCues] = useState<TrackCues>(() => {
    const next = playoutService.getSettings().playlist.find(item => item.id === nextId);
    return next ? playoutService.getCues(next) : {};
  });
  const [nextDirty, setNextDirty] = useState(false);
  const [nextEnv, setNextEnv] = useState<{ id: string; env: Envelope } | null>(null);
  const [tview, setTview] = useState<{ start: number; end: number } | null>(null);
  const [lead, setLead] = useState(6);

  const preview = playout.preview;
  const transitionPlaying = !!preview.next && (preview.playing || preview.next.playing);
  const previewing = preview.playing && preview.track?.id === track.id && !preview.next;

  // Decode once for the waveform
  useEffect(() => {
    let current = true;
    decodeTrack(track)
      .then(buffer => {
        if (!current) return;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        const envelope = computeEnvelope(channels, buffer.sampleRate);
        setEnv(envelope);
        setView({ start: 0, end: envelope.duration });
        setCursor(playoutService.getCues(track).cueIn ?? 0);
      })
      .catch(e => current && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      current = false;
    };
  }, [track]);

  // Decode the next track once one is chosen
  const nextKey = nextTrack ? `${nextTrack.id}|${nextTrack.path ?? nextTrack.blobUrl}` : null;
  useEffect(() => {
    if (mode !== 'transition' || !nextTrack || nextEnv?.id === nextTrack.id) return;
    let current = true;
    const id = nextTrack.id;
    decodeTrack(nextTrack)
      .then(buffer => {
        if (!current) return;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        setNextEnv({ id, env: computeEnvelope(channels, buffer.sampleRate) });
      })
      .catch(e => current && setError(`Next track: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      current = false;
    };
    // nextKey stands for nextTrack
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, nextKey, nextEnv?.id]);

  // Stop pre-listening when the editor closes
  useEffect(() => () => {
    const p = playoutService.getSnapshot().preview;
    if ((p.playing || p.next) && p.track?.id === track.id) void playoutService.previewStop();
  }, [track.id]);

  const setMarker = useCallback((key: keyof TrackCues, value: number | undefined) => {
    setCues(prev => ({ ...prev, [key]: value }));
  }, []);

  const play = useCallback((from: number) => {
    setCursor(from);
    void playoutService.previewPlay(track, from);
  }, [track]);

  const normalizedNext = useMemo(
    () => normalizeCues(nextCues, (nextEnv?.id === nextTrack?.id ? nextEnv?.env.duration : undefined) ?? nextTrack?.duration),
    [nextCues, nextEnv, nextTrack],
  );

  const toggleTransition = useCallback(() => {
    if (transitionPlaying) {
      void playoutService.previewStop();
      return;
    }
    if (!nextTrack) return;
    const outCues = normalizeCues(cues, duration || undefined);
    void playoutService.previewTransition(track, outCues, nextTrack, normalizedNext, lead);
  }, [transitionPlaying, nextTrack, cues, duration, track, normalizedNext, lead]);

  const togglePlay = useCallback(() => {
    if (previewing) {
      void playoutService.previewStop();
      setCursor(playoutService.getSnapshot().preview.position);
    } else {
      play(cursor);
    }
  }, [previewing, play, cursor]);

  /** Where the playhead is now: the preview position while playing, else the cursor. */
  const playhead = useCallback(
    () => (previewing ? playoutService.getSnapshot().preview.position : cursor),
    [previewing, cursor],
  );

  // Keyboard: space plays, I/T/N/O set markers at the playhead
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (mode === 'transition') toggleTransition();
        else togglePlay();
        return;
      }
      if (mode === 'transition') return;
      const marker = MARKERS.find(m => m.hotkey === event.key.toUpperCase());
      if (marker) {
        event.preventDefault();
        setMarker(marker.key, Math.round(playhead() * 100) / 100);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, toggleTransition, mode, setMarker, playhead]);

  const normalized = useMemo(() => normalizeCues(cues, duration || undefined), [cues, duration]);
  const playStart = normalized.cueIn ?? 0;
  const playEnd = normalized.cueOut ?? duration;

  const save = () => {
    playoutService.setCues(track, cues, duration || undefined);
    if (nextTrack && nextDirty) {
      playoutService.setCues(nextTrack, nextCues, (nextEnv?.id === nextTrack.id ? nextEnv.env.duration : undefined) ?? nextTrack.duration);
    }
    onClose();
  };

  const setNextMarker = (key: keyof TrackCues, value: number | undefined) => {
    setNextCues(prev => ({ ...prev, [key]: value }));
    setNextDirty(true);
  };

  const chooseNext = (id: string) => {
    if (nextDirty && !window.confirm('Discard the changes to the next track’s mix points?')) return;
    const next = candidates.find(item => item.id === id);
    setNextId(id);
    setNextCues(next ? playoutService.getCues(next) : {});
    setNextDirty(false);
    setNextEnv(null);
  };

  const anchor = normalized.startNext ?? playEnd;
  const openTransition = () => {
    if (transitionPlaying) void playoutService.previewStop();
    if (previewing) void playoutService.previewStop();
    setMode('transition');
    if (!tview) setTview({ start: Math.max(0, anchor - 14), end: anchor + 14 });
  };

  const zoomTransition = (factor: number, around?: number) => {
    if (!tview) return;
    const span = Math.min(600, Math.max(MIN_SPAN, (tview.end - tview.start) * factor));
    const center = around ?? (tview.start + tview.end) / 2;
    const ratio = (center - tview.start) / (tview.end - tview.start);
    const start = Math.max(0, center - span * ratio);
    setTview({ start, end: start + span });
  };

  const zoom = (factor: number, around?: number) => {
    if (!view || !duration) return;
    const span = Math.min(duration, Math.max(MIN_SPAN, (view.end - view.start) * factor));
    const center = around ?? (view.start + view.end) / 2;
    const ratio = (center - view.start) / (view.end - view.start);
    let start = center - span * ratio;
    start = Math.max(0, Math.min(duration - span, start));
    setView({ start, end: start + span });
  };

  const showAround = (time: number, span = 12) => {
    if (!duration) return;
    const s = Math.min(duration, span);
    const start = Math.max(0, Math.min(duration - s, time - s / 2));
    setView({ start, end: start + s });
  };

  return (
    <>
      <DialogHeader className="flex-row items-center gap-3 space-y-0">
        <Artwork path={track.path} className="h-12 w-12 rounded-md" />
        <div className="min-w-0 flex-1 space-y-1">
          <DialogTitle className="truncate pr-8">Mix editor · {displayTitle(track)}</DialogTitle>
          <DialogDescription className="sr-only">Mix points of this track, and its transition into the next one</DialogDescription>
          <div className="flex rounded-md border border-rule bg-raise p-0.5 w-fit" role="tablist" aria-label="Editor">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'track'}
              onClick={() => { if (transitionPlaying) void playoutService.previewStop(); setMode('track'); }}
              className={`rounded px-3 py-1 text-sm ${mode === 'track' ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              This track
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'transition'}
              onClick={openTransition}
              disabled={!env}
              className={`flex items-center gap-1.5 rounded px-3 py-1 text-sm disabled:opacity-40 ${mode === 'transition' ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              <ArrowRightLeft size={14} /> Transition to next
            </button>
          </div>
        </div>
        <TrackInfo track={track} />
      </DialogHeader>

      {mode === 'transition' && env && tview ? (
        <TransitionSection
          track={track}
          env={env}
          cues={normalized}
          candidates={candidates}
          nextTrack={nextTrack}
          nextEnv={nextEnv && nextEnv.id === nextTrack?.id ? nextEnv.env : null}
          nextCues={normalizedNext}
          view={tview}
          lead={lead}
          playing={transitionPlaying}
          error={preview.error}
          onLead={setLead}
          onChooseNext={chooseNext}
          onTogglePlay={toggleTransition}
          onOutCue={setMarker}
          onNextCue={setNextMarker}
          onView={setTview}
          onZoom={zoomTransition}
        />
      ) : (
      <>
      <div>
        <p className="text-sm text-ink-2">
          Set where the track starts and ends, the end of the intro and where the next item should start. Pre-listen plays on
          the preview output. Keys: <kbd className="font-mono">Space</kbd> play/stop,{' '}
          {MARKERS.map(m => (
            <span key={m.key}><kbd className="font-mono">{m.hotkey}</kbd> {m.label.toLowerCase()}, </span>
          ))}
          scroll to zoom.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={togglePlay} disabled={!env} className={previewing ? 'bg-ok text-on-fill hover:bg-ok/90' : 'bg-primary text-on-fill hover:opacity-90'}>
          {previewing ? <Square size={16} /> : <Play size={16} />}
          {previewing ? 'Stop' : 'Play'}
        </Button>
        <ToolButton disabled={!env} onClick={() => play(playStart)}>From cue in</ToolButton>
        <ToolButton disabled={!env || normalized.introEnd === undefined} onClick={() => play(Math.max(playStart, (normalized.introEnd ?? 0) - 5))}>
          Intro end −5 s
        </ToolButton>
        <ToolButton disabled={!env || normalized.startNext === undefined} onClick={() => play(Math.max(0, (normalized.startNext ?? 0) - 5))}>
          Start next −5 s
        </ToolButton>
        <ToolButton disabled={!env} onClick={() => play(Math.max(0, playEnd - 10))}>Last 10 s</ToolButton>
        <span className="ml-auto font-mono text-sm tabular-nums text-ink-2">
          <PlayheadReadout previewing={previewing} cursor={cursor} /> / {formatPrecise(duration)}
        </span>
        {preview.error && <span className="text-sm text-warn">{preview.error}</span>}
      </div>

      <div className="space-y-2">
        {error ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-rule bg-paper-3 text-warn">{error}</div>
        ) : !env || !view ? (
          <div className="flex h-56 items-center justify-center gap-2 rounded-md border border-rule bg-paper-3 text-muted">
            <Loader2 className="animate-spin" size={18} /> Reading the waveform…
          </div>
        ) : (
          <>
            <WaveformView
              env={env}
              view={view}
              cues={normalized}
              cursor={cursor}
              previewing={previewing}
              onCursor={time => {
                setCursor(time);
                if (previewing) playoutService.previewSeek(time);
              }}
              onMarker={setMarker}
              onZoom={zoom}
              onPan={delta => {
                const span = view.end - view.start;
                const start = Math.max(0, Math.min(env.duration - span, view.start + delta));
                setView({ start, end: start + span });
              }}
            />
            <Overview env={env} view={view} cues={normalized} onCenter={time => showAround(time, view.end - view.start)} />
            <div className="flex items-center gap-2">
              <ToolButton onClick={() => zoom(1 / 1.6)} aria-label="Zoom in"><Plus size={14} /></ToolButton>
              <ToolButton onClick={() => zoom(1.6)} aria-label="Zoom out"><Minus size={14} /></ToolButton>
              <ToolButton onClick={() => setView({ start: 0, end: env.duration })}><Scan size={14} /> Whole track</ToolButton>
              <span className="text-xs text-muted">Click to place the playhead, drag a marker to move it.</span>
            </div>
          </>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {MARKERS.map(marker => (
          <MarkerField
            key={marker.key}
            marker={marker}
            value={cues[marker.key]}
            effective={normalized[marker.key]}
            onChange={value => setMarker(marker.key, value)}
            onSetHere={() => setMarker(marker.key, Math.round(playhead() * 100) / 100)}
            onShow={() => normalized[marker.key] !== undefined && showAround(normalized[marker.key]!)}
          />
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(0,14rem))_1fr] sm:items-end">
        <FadeField label="Fade in (s)" value={cues.fadeIn} onChange={v => setMarker('fadeIn', v)} />
        <FadeField label="Fade out (s)" value={cues.fadeOut} onChange={v => setMarker('fadeOut', v)} />
        <p className="text-xs text-muted">
          Plays {formatPrecise(playStart)} → {formatPrecise(playEnd)} ({formatPrecise(Math.max(0, playEnd - playStart))}).
          Fades are applied by the players and carts.
        </p>
      </div>
      </>
      )}

      <DialogFooter className="gap-2 sm:justify-between">
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="border-rule bg-raise text-ink hover:bg-raise-2"
            disabled={!env || mode !== 'track'}
            onClick={() => env && setCues(prev => ({ ...prev, ...autoCues(env) }))}
          >
            <Wand2 size={16} /> Auto detect
          </Button>
          <Button variant="ghost" className="text-ink-2 hover:bg-raise-2 hover:text-ink" disabled={mode !== 'track'} onClick={() => setCues({})}>
            Clear all
          </Button>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" className="text-ink-2 hover:bg-raise-2 hover:text-ink" onClick={onClose}>Cancel</Button>
          <Button onClick={save} className="bg-primary text-on-fill hover:opacity-90">
            {nextTrack && nextDirty ? 'Save mix points (both tracks)' : 'Save mix points'}
          </Button>
        </div>
      </DialogFooter>
    </>
  );
};

const ToolButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', ...props }) => (
  <button
    type="button"
    className={`flex h-9 items-center gap-1 rounded-md border border-rule bg-raise px-3 text-sm text-ink hover:bg-raise-2 disabled:pointer-events-none disabled:opacity-40 ${className}`}
    {...props}
  />
);

/** Ticks with the preview without re-rendering the whole editor. */
const PlayheadReadout: React.FC<{ previewing: boolean; cursor: number }> = ({ previewing, cursor }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!previewing) {
      if (ref.current) ref.current.textContent = formatPrecise(cursor);
      return;
    }
    let frame = 0;
    const tick = () => {
      if (ref.current) ref.current.textContent = formatPrecise(playoutService.getSnapshot().preview.position);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [previewing, cursor]);
  return <span ref={ref}>{formatPrecise(cursor)}</span>;
};

const useWidth = <T extends HTMLElement>() => {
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
const drawWave = (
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

interface WaveformViewProps {
  env: Envelope;
  view: { start: number; end: number };
  cues: TrackCues;
  cursor: number;
  previewing: boolean;
  onCursor: (time: number) => void;
  onMarker: (key: CueMarker, time: number) => void;
  onZoom: (factor: number, around: number) => void;
  onPan: (deltaSeconds: number) => void;
}

const WAVE_HEIGHT = 220;

const WaveformView: React.FC<WaveformViewProps> = ({ env, view, cues, cursor, previewing, onCursor, onMarker, onZoom, onPan }) => {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<CueMarker | 'cursor' | null>(null);
  const span = view.end - view.start;
  const toX = useCallback((t: number) => ((t - view.start) / span) * width, [view.start, span, width]);
  const toTime = useCallback((x: number) => Math.max(0, Math.min(env.duration, view.start + (x / width) * span)), [view.start, span, width, env.duration]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = WAVE_HEIGHT * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, WAVE_HEIGHT);

    drawWave(ctx, env, view.start, view.end, width, WAVE_HEIGHT, { peak: cssColor('--color-rule-2'), rms: cssColor('--color-ink-2') });

    // Dim what will not be played
    const start = cues.cueIn ?? 0;
    const end = cues.cueOut ?? env.duration;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    if (start > view.start) ctx.fillRect(0, 0, Math.max(0, toX(start)), WAVE_HEIGHT);
    if (end < view.end) ctx.fillRect(toX(end), 0, width - toX(end), WAVE_HEIGHT);

    // Gain line with fades
    if (cues.fadeIn || cues.fadeOut) {
      const top = 8;
      const bottom = WAVE_HEIGHT - 8;
      ctx.strokeStyle = cssColor('--color-warn');
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(start), cues.fadeIn ? bottom : top);
      ctx.lineTo(toX(start + (cues.fadeIn ?? 0)), top);
      ctx.lineTo(toX(end - (cues.fadeOut ?? 0)), top);
      ctx.lineTo(toX(end), cues.fadeOut ? bottom : top);
      ctx.stroke();
    }

    // Markers
    ctx.font = '600 11px "Host Grotesk", sans-serif';
    for (const marker of MARKERS) {
      const t = cues[marker.key];
      if (t === undefined || t < view.start || t > view.end) continue;
      const x = Math.round(toX(t)) + 0.5;
      const color = cssColor(marker.color);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WAVE_HEIGHT);
      ctx.stroke();
      const label = marker.label;
      const w = ctx.measureText(label).width + 8;
      const lx = Math.min(width - w, Math.max(0, x - (marker.key === 'cueOut' ? w : 0)));
      ctx.fillStyle = color;
      ctx.fillRect(lx, 0, w, 16);
      ctx.fillStyle = cssColor('--color-on-fill');
      ctx.fillText(label, lx + 4, 12);
    }
  }, [env, view, cues, width, toX]);

  // Playhead follows the preview smoothly
  useEffect(() => {
    const el = playheadRef.current;
    if (!el) return;
    const place = (t: number) => {
      const x = toX(t);
      el.style.transform = `translateX(${x}px)`;
      el.style.opacity = x < 0 || x > width ? '0' : '1';
    };
    if (!previewing) {
      place(cursor);
      return;
    }
    let frame = 0;
    const tick = () => {
      place(playoutService.getSnapshot().preview.position);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [previewing, cursor, toX, width]);

  const pickMarker = (x: number): CueMarker | null => {
    let best: CueMarker | null = null;
    let bestDistance = HIT_PX;
    for (const marker of MARKERS) {
      const t = cues[marker.key];
      if (t === undefined) continue;
      const d = Math.abs(toX(t) - x);
      if (d <= bestDistance) {
        best = marker.key;
        bestDistance = d;
      }
    }
    return best;
  };

  const localX = (event: React.PointerEvent | React.WheelEvent) =>
    event.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left;

  // Wheel zooms around the pointer; horizontal scroll (or shift) pans. Native listener: React's is passive.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const x = event.clientX - el.getBoundingClientRect().left;
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        onPan(((event.shiftKey ? event.deltaY : event.deltaX) / width) * span);
      } else {
        onZoom(event.deltaY > 0 ? 1.25 : 0.8, toTime(x));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wrapRef, onPan, onZoom, toTime, width, span]);

  return (
    <div
      ref={wrapRef}
      className="relative overflow-hidden rounded-md border border-rule bg-paper-3"
      style={{ height: WAVE_HEIGHT, touchAction: 'none' }}
      onPointerDown={event => {
        const x = localX(event);
        const marker = pickMarker(x);
        dragging.current = marker ?? 'cursor';
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        if (!marker) onCursor(toTime(x));
      }}
      onPointerMove={event => {
        const x = localX(event);
        const el = event.currentTarget as HTMLElement;
        if (!dragging.current) {
          el.style.cursor = pickMarker(x) ? 'ew-resize' : 'crosshair';
          return;
        }
        const t = Math.round(toTime(x) * 100) / 100;
        if (dragging.current === 'cursor') onCursor(t);
        else onMarker(dragging.current, t);
      }}
      onPointerUp={() => { dragging.current = null; }}
      onPointerCancel={() => { dragging.current = null; }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: WAVE_HEIGHT }} />
      <div ref={playheadRef} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-ink" aria-hidden>
        <Crosshair size={12} className="-ml-[5.5px] text-ink" />
      </div>
    </div>
  );
};

const OVERVIEW_HEIGHT = 44;

const Overview: React.FC<{ env: Envelope; view: { start: number; end: number }; cues: TrackCues; onCenter: (time: number) => void }> = ({
  env, view, cues, onCenter,
}) => {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = OVERVIEW_HEIGHT * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, OVERVIEW_HEIGHT);
    drawWave(ctx, env, 0, env.duration, width, OVERVIEW_HEIGHT, { peak: cssColor('--color-rule'), rms: cssColor('--color-rule-2') });
    const toX = (t: number) => (t / env.duration) * width;
    for (const marker of MARKERS) {
      const t = cues[marker.key];
      if (t === undefined) continue;
      ctx.fillStyle = cssColor(marker.color);
      ctx.fillRect(Math.round(toX(t)), 0, 2, OVERVIEW_HEIGHT);
    }
    ctx.strokeStyle = cssColor('--color-ink');
    ctx.lineWidth = 1;
    ctx.strokeRect(toX(view.start) + 0.5, 0.5, Math.max(2, toX(view.end) - toX(view.start) - 1), OVERVIEW_HEIGHT - 1);
  }, [env, view, cues, width]);

  const center = (event: React.PointerEvent) => {
    const x = event.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left;
    onCenter((x / width) * env.duration);
  };

  return (
    <div
      ref={wrapRef}
      className="cursor-pointer overflow-hidden rounded-md border border-rule bg-paper-3"
      style={{ height: OVERVIEW_HEIGHT, touchAction: 'none' }}
      title="Click or drag to move the zoomed view"
      onPointerDown={event => {
        dragging.current = true;
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        center(event);
      }}
      onPointerMove={event => dragging.current && center(event)}
      onPointerUp={() => { dragging.current = false; }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: OVERVIEW_HEIGHT }} />
    </div>
  );
};

const MarkerField: React.FC<{
  marker: MarkerSpec;
  value: number | undefined;
  effective: number | undefined;
  onChange: (value: number | undefined) => void;
  onSetHere: () => void;
  onShow: () => void;
}> = ({ marker, value, effective, onChange, onSetHere, onShow }) => {
  const [text, setText] = useState(formatPrecise(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(formatPrecise(value));
  }
  const commit = () => {
    const parsed = parsePrecise(text);
    onChange(parsed);
    setText(formatPrecise(parsed));
  };
  const ignored = value !== undefined && effective === undefined;
  return (
    <div className="space-y-2 rounded-md border border-rule p-3" style={{ borderLeft: `3px solid var(${marker.color})` }}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{marker.label}</span>
        <kbd className="rounded bg-raise px-1.5 font-mono text-xs text-muted">{marker.hotkey}</kbd>
      </div>
      <p className="text-xs text-muted">{ignored ? 'Outside the play range: ignored' : marker.help}</p>
      <Input
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
        placeholder="not set"
        aria-label={`${marker.label} time`}
        className="border-rule bg-raise font-mono text-ink"
      />
      <div className="flex gap-1">
        <ToolButton className="h-8 flex-1 justify-center px-2" onClick={onSetHere}>Set at playhead</ToolButton>
        <ToolButton className="h-8 px-2" onClick={onShow} disabled={effective === undefined}>Show</ToolButton>
        <ToolButton className="h-8 px-2" onClick={() => onChange(undefined)} disabled={value === undefined}>Clear</ToolButton>
      </div>
    </div>
  );
};

const FadeField: React.FC<{ label: string; value: number | undefined; onChange: (value: number | undefined) => void }> = ({ label, value, onChange }) => {
  const [text, setText] = useState(value ? String(value) : '');
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value ? String(value) : '');
  }
  const commit = () => {
    const parsed = Number(text.replace(',', '.'));
    const next = text.trim() && Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : undefined;
    onChange(next);
    setText(next ? String(next) : '');
  };
  return (
    <label className="space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      <Input
        value={text}
        inputMode="decimal"
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
        placeholder="none"
        className="border-rule bg-raise font-mono text-ink"
      />
    </label>
  );
};

/** The item after `track` in the playlist (skipping played ones), or the first unplayed other item. */
const defaultNextId = (playlist: PlaylistItem[], track: PlayoutTrack): string | null => {
  const index = playlist.findIndex(item => item.id === track.id);
  const after = index >= 0 ? playlist.slice(index + 1) : playlist;
  return (after.find(item => !item.played && item.id !== track.id) ?? after.find(item => item.id !== track.id))?.id ?? null;
};

const LEADS = [3, 6, 10, 15];

interface TransitionSectionProps {
  track: PlayoutTrack;
  env: Envelope;
  cues: TrackCues;
  candidates: Array<PlaylistItem & { position: number }>;
  nextTrack: PlaylistItem | null;
  nextEnv: Envelope | null;
  nextCues: TrackCues;
  view: { start: number; end: number };
  lead: number;
  playing: boolean;
  error?: string;
  onLead: (seconds: number) => void;
  onChooseNext: (id: string) => void;
  onTogglePlay: () => void;
  onOutCue: (key: keyof TrackCues, value: number | undefined) => void;
  onNextCue: (key: keyof TrackCues, value: number | undefined) => void;
  onView: (view: { start: number; end: number }) => void;
  onZoom: (factor: number, around?: number) => void;
}

/** Two tracks under each other on one timeline: where the next one comes in, and how they overlap. */
const TransitionSection: React.FC<TransitionSectionProps> = ({
  track, env, cues, candidates, nextTrack, nextEnv, nextCues, view, lead, playing, error,
  onLead, onChooseNext, onTogglePlay, onOutCue, onNextCue, onView, onZoom,
}) => {
  const outEnd = cues.cueOut ?? env.duration;
  const anchor = cues.startNext ?? outEnd;
  const overlap = outEnd - anchor;

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">
        The next track is lined up at <span className="text-warn">start next</span>. Drag the lower track sideways to move it,
        drag its <span className="text-ok">cue in</span> to trim its start. <kbd className="font-mono">Space</kbd> plays the
        transition on the preview output. Scroll to zoom, drag the upper track to pan.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={onTogglePlay}
          disabled={!nextTrack || !nextEnv}
          className={playing ? 'bg-ok text-on-fill hover:bg-ok/90' : 'bg-primary text-on-fill hover:opacity-90'}
        >
          {playing ? <Square size={16} /> : <Play size={16} />}
          {playing ? 'Stop' : 'Play transition'}
        </Button>
        <div className="flex items-center gap-1 text-sm text-muted">
          from
          <div className="flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label="Seconds before start next">
            {LEADS.map(seconds => (
              <button
                key={seconds}
                type="button"
                role="radio"
                aria-checked={lead === seconds}
                onClick={() => onLead(seconds)}
                className={`rounded px-2 py-0.5 font-mono text-xs ${lead === seconds ? 'bg-paper-3 text-ink' : 'text-muted hover:text-ink'}`}
              >
                {seconds}s
              </button>
            ))}
          </div>
          before
        </div>
        <span className={`ml-auto text-sm ${overlap > 0 ? 'text-ink-2' : 'text-muted'}`}>
          {overlap > 0.005 ? `Overlap ${overlap.toFixed(2)} s` : 'No overlap: next starts when this one ends'}
        </span>
        {error && <span className="text-sm text-warn">{error}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">Next track</span>
        {candidates.length === 0 ? (
          <span className="text-sm text-ink-2">The playlist has no other items. Add the next track to the playlist first.</span>
        ) : (
          <Select value={nextTrack?.id ?? ''} onValueChange={onChooseNext}>
            <SelectTrigger className="h-9 w-[min(100%,32rem)] border-rule bg-raise text-ink">
              <SelectValue placeholder="Choose the next track" />
            </SelectTrigger>
            <SelectContent className="border-rule bg-paper-2 text-ink">
              {candidates.map(item => (
                <SelectItem key={item.id} value={item.id} className="text-ink hover:bg-raise-2">
                  <span className={item.played ? 'text-muted' : ''}>{item.position}. {displayTitle(item)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <TransitionView
        outTitle={displayTitle(track)}
        inTitle={nextTrack ? displayTitle(nextTrack) : null}
        outEnv={env}
        inEnv={nextEnv}
        outCues={cues}
        inCues={nextCues}
        view={view}
        playing={playing}
        onOutCue={onOutCue}
        onNextCue={onNextCue}
        onView={onView}
        onZoom={onZoom}
      />

      <div className="flex flex-wrap items-center gap-2">
        <ToolButton onClick={() => onZoom(1 / 1.6)} aria-label="Zoom in"><Plus size={14} /></ToolButton>
        <ToolButton onClick={() => onZoom(1.6)} aria-label="Zoom out"><Minus size={14} /></ToolButton>
        <ToolButton onClick={() => onView({ start: Math.max(0, anchor - 14), end: anchor + 14 })}>
          <Scan size={14} /> Around the transition
        </ToolButton>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <fieldset className="space-y-2 rounded-md border border-rule p-3">
          <legend className="px-1 text-sm font-semibold">This track</legend>
          <div className="grid grid-cols-3 gap-2">
            <TimeField label="Start next" color="--color-warn" value={cues.startNext} onChange={v => onOutCue('startNext', v)} />
            <TimeField label="Cue out" color="--color-bad" value={cues.cueOut} onChange={v => onOutCue('cueOut', v)} />
            <FadeField label="Fade out (s)" value={cues.fadeOut} onChange={v => onOutCue('fadeOut', v)} />
          </div>
        </fieldset>
        <fieldset className="space-y-2 rounded-md border border-rule p-3" disabled={!nextTrack}>
          <legend className="px-1 text-sm font-semibold">Next track</legend>
          <div className="grid grid-cols-3 gap-2">
            <TimeField label="Cue in" color="--color-ok" value={nextCues.cueIn} onChange={v => onNextCue('cueIn', v)} />
            <TimeField label="Intro end" color="--color-info" value={nextCues.introEnd} onChange={v => onNextCue('introEnd', v)} />
            <FadeField label="Fade in (s)" value={nextCues.fadeIn} onChange={v => onNextCue('fadeIn', v)} />
          </div>
        </fieldset>
      </div>
      <p className="text-xs text-muted">
        Changes to the next track are saved with this one. The players count down to start next; you (or fader start) still
        start the next item.
      </p>
    </div>
  );
};

const TimeField: React.FC<{ label: string; color: string; value: number | undefined; onChange: (value: number | undefined) => void }> = ({
  label, color, value, onChange,
}) => {
  const [text, setText] = useState(formatPrecise(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(formatPrecise(value));
  }
  const commit = () => {
    const parsed = parsePrecise(text);
    onChange(parsed);
    setText(formatPrecise(parsed));
  };
  return (
    <label className="space-y-1.5 text-sm font-medium">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `var(${color})` }} />
        {label}
      </span>
      <Input
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
        placeholder="not set"
        className="border-rule bg-raise font-mono text-ink"
      />
    </label>
  );
};

const LANE_HEIGHT = 118;

type TransitionDrag =
  | { kind: 'out'; key: 'startNext' | 'cueOut' }
  | { kind: 'pan'; lastX: number }
  | { kind: 'cueIn'; anchor: number; inStart: number }
  | { kind: 'introEnd'; shift: number }
  | { kind: 'slide'; startX: number; anchor: number };

interface TransitionViewProps {
  outTitle: string;
  inTitle: string | null;
  outEnv: Envelope;
  inEnv: Envelope | null;
  outCues: TrackCues;
  inCues: TrackCues;
  view: { start: number; end: number };
  playing: boolean;
  onOutCue: (key: keyof TrackCues, value: number | undefined) => void;
  onNextCue: (key: keyof TrackCues, value: number | undefined) => void;
  onView: (view: { start: number; end: number }) => void;
  onZoom: (factor: number, around?: number) => void;
}

const drawMarker = (ctx: CanvasRenderingContext2D, x: number, height: number, color: string, label: string, width: number, alignRight = false) => {
  const px = Math.round(x) + 0.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, 0);
  ctx.lineTo(px, height);
  ctx.stroke();
  const w = ctx.measureText(label).width + 8;
  const lx = Math.min(width - w, Math.max(0, px - (alignRight ? w : 0)));
  ctx.fillStyle = color;
  ctx.fillRect(lx, height - 16, w, 16);
  ctx.fillStyle = cssColor('--color-on-fill');
  ctx.fillText(label, lx + 4, height - 4);
};

const TransitionView: React.FC<TransitionViewProps> = ({
  outTitle, inTitle, outEnv, inEnv, outCues, inCues, view, playing, onOutCue, onNextCue, onView, onZoom,
}) => {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const outCanvas = useRef<HTMLCanvasElement>(null);
  const inCanvas = useRef<HTMLCanvasElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const drag = useRef<TransitionDrag | null>(null);

  const span = view.end - view.start;
  const outStart = outCues.cueIn ?? 0;
  const outEnd = outCues.cueOut ?? outEnv.duration;
  const anchor = outCues.startNext ?? outEnd;
  const inStart = inCues.cueIn ?? 0;
  /** Next track's file time + shift = time on this track's timeline. */
  const shift = anchor - inStart;
  const inEnd = inEnv ? (inCues.cueOut ?? inEnv.duration) : 0;

  const toX = useCallback((t: number) => ((t - view.start) / span) * width, [view.start, span, width]);
  const toTime = useCallback((x: number) => Math.max(0, view.start + (x / width) * span), [view.start, span, width]);
  const round = (t: number) => Math.round(t * 100) / 100;
  const clampAnchor = (t: number) => Math.min(outEnd, Math.max(outStart, t));

  // Upper lane: this track
  useEffect(() => {
    const canvas = outCanvas.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = LANE_HEIGHT * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, LANE_HEIGHT);
    // Overlap region
    ctx.fillStyle = 'rgba(255,200,80,0.08)';
    ctx.fillRect(toX(anchor), 0, Math.max(0, toX(outEnd) - toX(anchor)), LANE_HEIGHT);
    drawWave(ctx, outEnv, view.start, view.end, width, LANE_HEIGHT, { peak: cssColor('--color-rule-2'), rms: cssColor('--color-ink-2') });
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    if (outStart > view.start) ctx.fillRect(0, 0, Math.max(0, toX(outStart)), LANE_HEIGHT);
    ctx.fillRect(toX(outEnd), 0, Math.max(0, width - toX(outEnd)), LANE_HEIGHT);
    if (outCues.fadeOut) {
      ctx.strokeStyle = cssColor('--color-warn');
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(toX(outEnd - outCues.fadeOut), 6);
      ctx.lineTo(toX(outEnd), LANE_HEIGHT - 6);
      ctx.stroke();
    }
    ctx.font = '600 11px "Host Grotesk", sans-serif';
    drawMarker(ctx, toX(anchor), LANE_HEIGHT, cssColor('--color-warn'), 'Start next', width);
    if (outCues.cueOut !== undefined) drawMarker(ctx, toX(outEnd), LANE_HEIGHT, cssColor('--color-bad'), 'Cue out', width, true);
  }, [outEnv, outCues, view, width, toX, anchor, outStart, outEnd]);

  // Lower lane: the next track, lined up at start next
  useEffect(() => {
    const canvas = inCanvas.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = LANE_HEIGHT * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, LANE_HEIGHT);
    if (!inEnv) return;
    ctx.fillStyle = 'rgba(255,200,80,0.08)';
    ctx.fillRect(toX(anchor), 0, Math.max(0, toX(outEnd) - toX(anchor)), LANE_HEIGHT);
    drawWave(ctx, inEnv, view.start - shift, view.end - shift, width, LANE_HEIGHT, { peak: cssColor('--color-rule-2'), rms: cssColor('--color-info') });
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    // Before cue in: audible only in the editor, not on air
    const startX = toX(anchor);
    const firstX = toX(shift);
    if (startX > firstX) ctx.fillRect(Math.max(0, firstX), 0, startX - Math.max(0, firstX), LANE_HEIGHT);
    const endX = toX(inEnd + shift);
    if (endX < width) ctx.fillRect(endX, 0, width - endX, LANE_HEIGHT);
    if (inCues.fadeIn) {
      ctx.strokeStyle = cssColor('--color-warn');
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(startX, LANE_HEIGHT - 6);
      ctx.lineTo(toX(anchor + inCues.fadeIn), 6);
      ctx.stroke();
    }
    ctx.font = '600 11px "Host Grotesk", sans-serif';
    drawMarker(ctx, startX, LANE_HEIGHT, cssColor('--color-ok'), 'Cue in', width);
    if (inCues.introEnd !== undefined) drawMarker(ctx, toX(inCues.introEnd + shift), LANE_HEIGHT, cssColor('--color-info'), 'Intro end', width);
  }, [inEnv, inCues, view, width, toX, anchor, outEnd, shift, inEnd]);

  // Playhead across both lanes while the transition plays
  useEffect(() => {
    const el = playheadRef.current;
    if (!el) return;
    if (!playing) {
      el.style.opacity = '0';
      return;
    }
    let frame = 0;
    const tick = () => {
      const p = playoutService.getSnapshot().preview;
      const t = p.next?.playing ? p.next.position + shift : p.position;
      const x = toX(t);
      el.style.transform = `translateX(${x}px)`;
      el.style.opacity = x < 0 || x > width ? '0' : '1';
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing, shift, toX, width]);

  // Wheel zooms around the pointer; shift or horizontal scroll pans
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const x = event.clientX - el.getBoundingClientRect().left;
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        const delta = ((event.shiftKey ? event.deltaY : event.deltaX) / width) * span;
        const start = Math.max(0, view.start + delta);
        onView({ start, end: start + span });
      } else {
        onZoom(event.deltaY > 0 ? 1.25 : 0.8, toTime(x));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wrapRef, onView, onZoom, toTime, width, span, view.start]);

  const localX = (event: React.PointerEvent) => event.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left;
  const near = (x: number, t: number | undefined) => t !== undefined && Math.abs(toX(t) - x) <= HIT_PX;

  const pickOut = (x: number): TransitionDrag => {
    if (near(x, anchor)) return { kind: 'out', key: 'startNext' };
    if (outCues.cueOut !== undefined && near(x, outEnd)) return { kind: 'out', key: 'cueOut' };
    return { kind: 'pan', lastX: x };
  };

  const pickIn = (x: number): TransitionDrag | null => {
    if (!inEnv) return null;
    if (near(x, anchor)) return { kind: 'cueIn', anchor, inStart };
    if (inCues.introEnd !== undefined && near(x, inCues.introEnd + shift)) return { kind: 'introEnd', shift };
    return { kind: 'slide', startX: x, anchor };
  };

  const move = (x: number) => {
    const d = drag.current;
    if (!d) return;
    switch (d.kind) {
      case 'out':
        onOutCue(d.key, round(d.key === 'startNext' ? clampAnchor(toTime(x)) : Math.min(outEnv.duration, Math.max(outStart, toTime(x)))));
        break;
      case 'pan': {
        const start = Math.max(0, view.start - ((x - d.lastX) / width) * span);
        d.lastX = x;
        onView({ start, end: start + span });
        break;
      }
      case 'cueIn': {
        // The waveform stays put: trimming the start moves start next along with it
        const t = clampAnchor(toTime(x));
        const cueIn = Math.max(0, d.inStart + (t - d.anchor));
        onOutCue('startNext', round(d.anchor + (cueIn - d.inStart)));
        onNextCue('cueIn', round(cueIn));
        break;
      }
      case 'introEnd':
        onNextCue('introEnd', round(Math.max(0, toTime(x) - d.shift)));
        break;
      case 'slide':
        onOutCue('startNext', round(clampAnchor(d.anchor + ((x - d.startX) / width) * span)));
        break;
    }
  };

  const cursorFor = (pick: TransitionDrag | null) =>
    !pick ? 'default' : pick.kind === 'pan' ? 'grab' : pick.kind === 'slide' ? 'move' : 'ew-resize';

  const laneOf = (event: React.PointerEvent) => (event.currentTarget as HTMLElement).dataset.lane;
  const pickAt = (event: React.PointerEvent, x: number) => (laneOf(event) === 'out' ? pickOut(x) : pickIn(x));

  const onLaneDown = (event: React.PointerEvent) => {
    drag.current = pickAt(event, localX(event));
    if (drag.current) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };
  const onLaneMove = (event: React.PointerEvent) => {
    const x = localX(event);
    if (drag.current) move(x);
    else (event.currentTarget as HTMLElement).style.cursor = cursorFor(pickAt(event, x));
  };
  const onLaneUp = () => {
    drag.current = null;
  };
  const laneHandlers = { onPointerDown: onLaneDown, onPointerMove: onLaneMove, onPointerUp: onLaneUp, onPointerCancel: onLaneUp };

  return (
    <div ref={wrapRef} className="relative space-y-1.5" style={{ touchAction: 'none' }}>
      <div className="relative overflow-hidden rounded-md border border-rule bg-paper-3" style={{ height: LANE_HEIGHT }} data-lane="out" {...laneHandlers}>
        <canvas ref={outCanvas} style={{ width: '100%', height: LANE_HEIGHT }} />
        <span className="pointer-events-none absolute left-2 top-1.5 max-w-[60%] truncate rounded bg-paper/80 px-1.5 text-xs text-ink-2">
          This track · {outTitle}
        </span>
      </div>
      <div className="relative overflow-hidden rounded-md border border-rule bg-paper-3" style={{ height: LANE_HEIGHT }} data-lane="in" {...laneHandlers}>
        <canvas ref={inCanvas} style={{ width: '100%', height: LANE_HEIGHT }} />
        <span className="pointer-events-none absolute left-2 top-1.5 max-w-[60%] truncate rounded bg-paper/80 px-1.5 text-xs text-ink-2">
          {inTitle ? `Next · ${inTitle}` : 'Next track'}
        </span>
        {inTitle && !inEnv && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted">
            <Loader2 className="animate-spin" size={16} /> Reading the waveform…
          </span>
        )}
      </div>
      <div ref={playheadRef} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-ink opacity-0" aria-hidden />
    </div>
  );
};

/** Where the mix points come from, and the measured loudness. */
const TrackInfo: React.FC<{ track: PlayoutTrack }> = ({ track }) => {
  const source = playoutService.cueSource(track);
  const analysis = playoutService.getAnalysis(track);
  const gain = playoutService.trimFor(track);
  const measured = analysis && analysis.lufs > -99;
  return (
    <div className="shrink-0 space-y-0.5 pr-8 text-right text-xs text-muted">
      <div>
        {source === 'manual' ? 'Mix points set by hand' : source === 'auto' ? 'Automatic mix points (edit to override)' : 'No mix points yet'}
      </div>
      <div className="font-mono tabular-nums">
        {measured
          ? `${analysis.lufs.toFixed(1)} LUFS · peak ${analysis.peakDb.toFixed(1)} dBFS · gain ${gain > 0 ? '+' : ''}${gain.toFixed(1)} dB`
          : analysis ? 'Silent or could not be measured' : 'Not analysed yet'}
      </div>
    </div>
  );
};
