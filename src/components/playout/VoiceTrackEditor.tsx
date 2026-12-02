import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, Minus, Play, Plus, Scan, Square } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PlaylistItem, TrackCues, displayTitle, normalizeCues } from '@/lib/playout/model';
import { Envelope, computeEnvelope } from '@/lib/playout/waveform';
import { decodeTrack } from '@/services/playout/audioEngine';
import { playoutService } from '@/services/playout/playoutService';
import { usePlayout } from '@/hooks/usePlayout';
import { cssColor, drawWave, formatPrecise, parsePrecise, useWidth } from './waveDraw';
import { useT } from '@/i18n/useT';
import { t as tr } from '@/i18n/i18n';

interface VoiceTrackEditorProps {
  /** The voice track (a playlist item); null closes the editor. */
  item: PlaylistItem | null;
  onClose: () => void;
}

/**
 * Voice track editor: the end of the item before, the voice track and the start of
 * the item after, on one timeline. Slide the voice to where it comes in over the
 * outro, slide the next item to where it starts under the voice, trim the voice.
 */
export const VoiceTrackEditor: React.FC<VoiceTrackEditorProps> = ({ item, onClose }) => (
  <Dialog open={!!item} onOpenChange={open => !open && onClose()}>
    <DialogContent className="max-h-[94vh] w-[min(96vw,90rem)] max-w-none overflow-y-auto border-rule bg-paper-2 text-ink sm:max-w-none">
      {item && <Body key={item.id} itemId={item.id} onClose={onClose} />}
    </DialogContent>
  </Dialog>
);

const LEADS = [3, 6, 10];
const LANE_HEIGHT = 96;
const HIT_PX = 8;
const MIN_SPAN = 2;

type Lane = 'prev' | 'voice' | 'next';
type Drag =
  | { kind: 'pan'; lastX: number }
  | { kind: 'slideVoice'; startX: number; prevSN: number }
  | { kind: 'slideNext'; startX: number; voiceSN: number }
  | { kind: 'trimIn'; startX: number; cueIn: number; prevSN: number }
  | { kind: 'trimOut'; startX: number; cueOut: number };

const useEnvelope = (track: PlaylistItem | null) => {
  const [state, setState] = useState<{ id: string; env: Envelope } | { id: string; error: string } | null>(null);
  const key = track ? `${track.id}|${track.path}` : null;
  useEffect(() => {
    if (!track) return;
    let current = true;
    decodeTrack(track)
      .then(buffer => {
        if (!current) return;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        setState({ id: track.id, env: computeEnvelope(channels, buffer.sampleRate) });
      })
      .catch(e => current && setState({ id: track.id, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      current = false;
    };
    // key stands for track
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!track || !state || state.id !== track.id) return { env: null, error: null };
  return 'env' in state ? { env: state.env, error: null } : { env: null, error: state.error };
};

const Body: React.FC<{ itemId: string; onClose: () => void }> = ({ itemId, onClose }) => {
  const t = useT();
  const playout = usePlayout();
  const playlist = playout.settings.playlist;
  const index = playlist.findIndex(p => p.id === itemId);
  const voice = index >= 0 ? playlist[index] : null;
  const prev = index > 0 ? playlist[index - 1] : null;
  const next = index >= 0 && index < playlist.length - 1 ? playlist[index + 1] : null;

  const prevWave = useEnvelope(prev);
  const voiceWave = useEnvelope(voice);
  const nextWave = useEnvelope(next);

  const [prevCues, setPrevCues] = useState<TrackCues>(() => (prev ? playoutService.getCues(prev) : {}));
  const [voiceCues, setVoiceCues] = useState<TrackCues>(() => (voice ? playoutService.getCues(voice) : {}));
  const [prevDirty, setPrevDirty] = useState(false);
  const [lead, setLead] = useState(6);
  const [view, setView] = useState<{ start: number; end: number } | null>(null);
  const [playStart, setPlayStart] = useState<{ at: number; origin: number; until: number } | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const duck = playout.settings.broadcast.duckDb;

  const prevDur = prevWave.env?.duration ?? prev?.duration ?? 0;
  const voiceDur = voiceWave.env?.duration ?? voice?.duration ?? 0;
  const prevIn = prevCues.cueIn ?? 0;
  const prevEnd = prevCues.cueOut ?? prevDur;
  const prevSN = prevCues.startNext ?? prevEnd;
  const vIn = voiceCues.cueIn ?? 0;
  const vOut = voiceCues.cueOut ?? voiceDur;
  const vSN = voiceCues.startNext ?? vOut;
  const nextCues = useMemo(() => (next ? playoutService.getCues(next) : {}), [next]);
  const nIn = nextCues.cueIn ?? 0;

  // Timeline: the previous item's file time; without one, 0 is where the voice starts
  const voiceStart = prev ? prevSN : 0;
  const nextStart = voiceStart + (vSN - vIn);
  const voiceEndT = voiceStart + (vOut - vIn);
  const ready = !!voiceWave.env && (!prev || !!prevWave.env);

  const fitView = useCallback(
    () => ({ start: voiceStart - 10, end: Math.max(voiceEndT, nextStart + 8) + 3 }),
    [voiceStart, voiceEndT, nextStart],
  );
  // The first view once the waveforms are in (adjusting state while rendering)
  if (ready && !view) setView(fitView());

  // Playhead while pre-listening
  useEffect(() => {
    if (!playStart) return;
    let frame = 0;
    const tick = () => {
      const t = playStart.origin + (performance.now() - playStart.at) / 1000;
      if (t > playStart.until) {
        setPlayStart(null);
        setPlayhead(null);
        return;
      }
      setPlayhead(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playStart]);

  // Stop pre-listening when the editor closes
  useEffect(() => () => void playoutService.previewStop(), []);

  const stop = useCallback(() => {
    void playoutService.previewStop();
    setPlayStart(null);
    setPlayhead(null);
  }, []);

  const play = useCallback(async () => {
    if (!voice) return;
    const voiceNorm = normalizeCues(voiceCues, voiceDur || undefined);
    const prevNorm = normalizeCues(prevCues, prevDur || undefined);
    await playoutService.previewVoiceTrack(
      {
        prev: prev ? { track: prev, cues: prevNorm, duration: prevDur } : null,
        voice: { track: voice, cues: voiceNorm, duration: voiceDur },
        next: next ? { track: next, cues: nextCues } : null,
      },
      lead,
    );
    const origin = prev ? Math.max(prevIn, voiceStart - lead) : voiceStart;
    setPlayStart({ at: performance.now(), origin, until: Math.max(voiceEndT, nextStart) + 8 });
  }, [voice, voiceCues, voiceDur, prevCues, prevDur, prev, next, nextCues, lead, prevIn, voiceStart, voiceEndT, nextStart]);

  // Space plays / stops
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== ' ' || (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))) return;
      event.preventDefault();
      if (playStart) stop();
      else void play();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playStart, play, stop]);

  const setPrevStartNext = (value: number | undefined) => {
    setPrevCues(c => ({ ...c, startNext: value === undefined ? undefined : clamp(value, prevIn, prevEnd) }));
    setPrevDirty(true);
  };
  const setVoice = (patch: Partial<TrackCues>) => setVoiceCues(c => ({ ...c, ...patch }));

  const zoom = (factor: number, around?: number) => {
    setView(v => {
      if (!v) return v;
      const center = around ?? (v.start + v.end) / 2;
      const span = Math.max(MIN_SPAN, (v.end - v.start) * factor);
      const ratio = (center - v.start) / (v.end - v.start);
      return { start: center - span * ratio, end: center + span * (1 - ratio) };
    });
  };

  const save = () => {
    if (!voice) return;
    playoutService.setCues(voice, voiceCues, voiceDur || undefined);
    if (prev && prevDirty) playoutService.setCues(prev, prevCues, prevDur || undefined);
    onClose();
  };

  if (!voice) return <p className="p-6 text-muted">{t('voiceEdit.thisVoiceTrackIsNo')}</p>;
  const error = voiceWave.error ?? prevWave.error ?? nextWave.error;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Mic size={18} /> {voice.title}</DialogTitle>
        <DialogDescription className="text-ink-2">
          {t('voiceEdit.dragTheVoiceTrackSideways')}{' '}
          {t('voiceEdit.db', { duck })}{' '}<kbd className="font-mono">{t('ui.space')}</kbd>{' '}{t('voiceEdit.playsItOnThePreview')}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => (playStart ? stop() : void play())} disabled={!ready} className={playStart ? 'bg-ok text-on-fill hover:bg-ok/90' : ''}>
          {playStart ? <Square size={16} /> : <Play size={16} />}
          {playStart ? t('ui.stop') : t('ui.play')}
        </Button>
        {prev && (
          <div className="flex items-center gap-1 text-sm text-muted">
            {t('ui.from')}
            <div className="flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('voiceEdit.secondsBeforeTheVoice')}>
              {LEADS.map(seconds => (
                <button
                  key={seconds}
                  type="button"
                  role="radio"
                  aria-checked={lead === seconds}
                  onClick={() => setLead(seconds)}
                  className={`rounded px-2 py-0.5 font-mono text-xs ${lead === seconds ? 'bg-paper-3 text-ink' : 'text-muted hover:text-ink'}`}
                >
                  {seconds}s
                </button>
              ))}
            </div>
            {t('voiceEdit.beforeTheVoice')}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <ToolButton onClick={() => zoom(1 / 1.6)} aria-label={t('ui.zoomIn')}><Plus size={14} /></ToolButton>
          <ToolButton onClick={() => zoom(1.6)} aria-label={t('ui.zoomOut')}><Minus size={14} /></ToolButton>
          <ToolButton onClick={() => setView(fitView())}><Scan size={14} />{' '}{t('voiceEdit.fit')}</ToolButton>
        </div>
      </div>

      {error && <p className="text-sm text-warn">{error}</p>}

      {!ready || !view ? (
        <div className="flex h-72 items-center justify-center gap-2 text-muted">
          <Loader2 size={18} className="animate-spin" />{' '}{t('voiceEdit.readingTheAudio')}
        </div>
      ) : (
        <Lanes
          view={view}
          lanes={{
            prev: prev && prevWave.env ? { title: displayTitle(prev), env: prevWave.env, offset: 0, from: prevIn, to: prevEnd } : null,
            voice: { title: voice.title, env: voiceWave.env!, offset: voiceStart - vIn, from: vIn, to: vOut },
            next: next && nextWave.env ? { title: displayTitle(next), env: nextWave.env, offset: nextStart - nIn, from: nIn, to: nextWave.env.duration } : null,
          }}
          voiceStart={voiceStart}
          voiceEnd={voiceEndT}
          nextStart={nextStart}
          duck={duck}
          playhead={playhead}
          onPan={dt => setView(v => (v ? { start: v.start + dt, end: v.end + dt } : v))}
          onZoom={zoom}
          onDrag={(drag, dt) => {
            if (drag.kind === 'slideVoice' && prev) setPrevStartNext(drag.prevSN + dt);
            if (drag.kind === 'slideNext') setVoice({ startNext: clamp(drag.voiceSN + dt, vIn, vOut) });
            if (drag.kind === 'trimIn') {
              const cueIn = clamp(drag.cueIn + dt, 0, Math.min(vSN, vOut) - 0.1);
              setVoice({ cueIn });
              // The audio stays where it is on the timeline: the voice now comes in later
              if (prev) setPrevStartNext(drag.prevSN + (cueIn - drag.cueIn));
            }
            if (drag.kind === 'trimOut') setVoice({ cueOut: clamp(drag.cueOut + dt, vIn + 0.1, voiceDur) });
          }}
          startDrag={(lane, t, tolerance): Drag | null => {
            const near = (x: number) => Math.abs(t - x) <= tolerance;
            if (lane === 'prev') return null;
            if (lane === 'next') return { kind: 'slideNext', startX: t, voiceSN: vSN };
            if (near(voiceStart)) return { kind: 'trimIn', startX: t, cueIn: vIn, prevSN };
            if (near(voiceEndT)) return { kind: 'trimOut', startX: t, cueOut: vOut };
            return prev ? { kind: 'slideVoice', startX: t, prevSN } : null;
          }}
        />
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <fieldset className="space-y-2 rounded-md border border-rule p-3" disabled={!prev}>
          <legend className="px-1 text-sm font-semibold">{t('voiceEdit.itemBefore')}</legend>
          <TimeField label={t('voiceEdit.voiceComesInAt')} color="--color-warn" value={prev ? prevSN : undefined} onChange={setPrevStartNext} />
          <p className="text-xs text-muted">
            {prev ? t('voiceEdit.talksOverTheLastOf', { value: formatSeconds(prevEnd - prevSN), value2: displayTitle(prev) }) : t('voiceEdit.theVoiceTrackIsThe')}
          </p>
        </fieldset>
        <fieldset className="space-y-2 rounded-md border border-rule p-3">
          <legend className="px-1 text-sm font-semibold">{t('ui.voiceTrack')}</legend>
          <div className="grid grid-cols-2 gap-2">
            <TimeField label="Cue in" color="--color-ok" value={vIn} onChange={v => setVoice({ cueIn: v })} />
            <TimeField label="Cue out" color="--color-bad" value={voiceCues.cueOut} onChange={v => setVoice({ cueOut: v })} />
            <NumberField label="Fade in (s)" value={voiceCues.fadeIn} onChange={v => setVoice({ fadeIn: v })} />
            <NumberField label="Fade out (s)" value={voiceCues.fadeOut} onChange={v => setVoice({ fadeOut: v })} />
          </div>
          <p className="text-xs text-muted">{t('voiceEdit.lengthOnAir', { value: formatSeconds(vOut - vIn) })}</p>
        </fieldset>
        <fieldset className="space-y-2 rounded-md border border-rule p-3" disabled={!next}>
          <legend className="px-1 text-sm font-semibold">{t('voiceEdit.itemAfter')}</legend>
          <TimeField label={t('voiceEdit.startsAtInTheVoice')} color="--color-info" value={voiceCues.startNext} onChange={v => setVoice({ startNext: v })} />
          <p className="text-xs text-muted">
            {next
              ? vOut - vSN > 0.05
                ? t('voiceEdit.startsBeforeTheVoiceEnds', { value: displayTitle(next), value2: formatSeconds(vOut - vSN) })
                : t('voiceEdit.startsWhenTheVoiceEnds', { value: displayTitle(next) })
              : t('voiceEdit.nothingAfterTheVoiceTrack')}
          </p>
        </fieldset>
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink" onClick={onClose}>{t('ui.cancel')}</Button>
        <Button onClick={save}>{t('ui.save')}</Button>
      </DialogFooter>
    </>
  );
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value));

const formatSeconds = (seconds: number) => `${Math.max(0, seconds).toFixed(1)} s`;

interface LaneSpec {
  title: string;
  env: Envelope;
  /** Timeline time of the file's 0. */
  offset: number;
  /** Played part of the file (cue in to cue out). */
  from: number;
  to: number;
}

interface LanesProps {
  view: { start: number; end: number };
  lanes: Record<Lane, LaneSpec | null>;
  voiceStart: number;
  voiceEnd: number;
  nextStart: number;
  duck: number;
  playhead: number | null;
  onPan: (dt: number) => void;
  onZoom: (factor: number, around?: number) => void;
  /** `tolerance`: how close (seconds) counts as grabbing an edge. */
  startDrag: (lane: Lane, t: number, tolerance: number) => Drag | null;
  onDrag: (drag: Drag, dt: number) => void;
}

const LANE_STYLE: Record<Lane, { peak: string; rms: string; label: string }> = {
  prev: { peak: '--color-ink-2', rms: '--color-muted', get label() { return tr('voiceEdit.before'); } },
  voice: { peak: '--color-info', rms: '--color-ink', get label() { return tr('voiceEdit.voice'); } },
  next: { peak: '--color-ink-2', rms: '--color-muted', get label() { return tr('voiceEdit.after'); } },
};

const Lanes: React.FC<LanesProps> = ({ view, lanes, voiceStart, voiceEnd, nextStart, duck, playhead, onPan, onZoom, startDrag, onDrag }) => {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvases = useRef<Record<Lane, HTMLCanvasElement | null>>({ prev: null, voice: null, next: null });
  const drag = useRef<Drag | null>(null);
  const span = view.end - view.start;
  const xOf = useCallback((t: number) => ((t - view.start) / span) * width, [view.start, span, width]);

  useEffect(() => {
    if (!width) return;
    const dpr = window.devicePixelRatio || 1;
    const colors = {
      rule: cssColor('--color-rule'),
      paper: cssColor('--color-paper'),
      ok: cssColor('--color-ok'),
      warn: cssColor('--color-warn'),
      bad: cssColor('--color-bad'),
      info: cssColor('--color-info'),
      ink: cssColor('--color-ink'),
    };
    (Object.keys(lanes) as Lane[]).forEach(lane => {
      const canvas = canvases.current[lane];
      const spec = lanes[lane];
      if (!canvas) return;
      canvas.width = width * dpr;
      canvas.height = LANE_HEIGHT * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, LANE_HEIGHT);
      if (!spec) return;
      const style = LANE_STYLE[lane];
      drawWave(ctx, spec.env, view.start - spec.offset, view.end - spec.offset, width, LANE_HEIGHT, {
        peak: cssColor(style.peak),
        rms: cssColor(style.rms),
      });
      // Not played: before cue in and after cue out
      ctx.fillStyle = colors.paper;
      ctx.globalAlpha = 0.75;
      const playFrom = xOf(spec.offset + spec.from);
      const playTo = xOf(spec.offset + spec.to);
      if (playFrom > 0) ctx.fillRect(0, 0, Math.min(width, playFrom), LANE_HEIGHT);
      if (playTo < width) ctx.fillRect(Math.max(0, playTo), 0, width - Math.max(0, playTo), LANE_HEIGHT);
      // Ducked under the voice
      if (lane !== 'voice') {
        const a = Math.max(xOf(voiceStart), playFrom);
        const b = Math.min(xOf(voiceEnd), playTo);
        if (b > a && duck < 0) {
          ctx.globalAlpha = 0.45;
          ctx.fillRect(a, 0, b - a, LANE_HEIGHT);
          ctx.globalAlpha = 1;
          ctx.fillStyle = colors.info;
          ctx.font = '11px ui-monospace, monospace';
          ctx.fillText(`${duck} dB`, a + 4, LANE_HEIGHT - 6);
        }
      }
      ctx.globalAlpha = 1;
      const line = (time: number, color: string, label?: string) => {
        const x = xOf(time);
        if (x < -1 || x > width + 1) return;
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x) - 1, 0, 2, LANE_HEIGHT);
        if (label) {
          ctx.font = '11px ui-sans-serif, system-ui';
          ctx.fillText(label, Math.min(width - 70, x + 4), 13);
        }
      };
      if (lane === 'prev') line(voiceStart, colors.warn, t('voiceEdit.voiceIn'));
      if (lane === 'voice') {
        line(voiceStart, colors.ok, 'cue in');
        line(voiceEnd, colors.bad);
        line(nextStart, colors.info, t('voiceEdit.next'));
      }
      if (lane === 'next') line(nextStart, colors.info, 'start');
      if (playhead !== null) line(playhead, colors.ink);
    });
  }, [lanes, view, width, xOf, voiceStart, voiceEnd, nextStart, duck, playhead, t]);

  const timeAt = (event: React.PointerEvent | React.WheelEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    return view.start + ((event.clientX - rect.left) / rect.width) * span;
  };

  return (
    <div ref={ref} className="space-y-1 select-none">
      {(Object.keys(LANE_STYLE) as Lane[]).map(lane => {
        const spec = lanes[lane];
        return (
          <div key={lane} className="relative overflow-hidden rounded-md border border-rule bg-raise">
            <span className="pointer-events-none absolute left-2 top-1 z-10 max-w-[60%] truncate rounded bg-paper-2/80 px-1.5 text-xs text-ink-2">
              {LANE_STYLE[lane].label}: {spec?.title ?? (lane === 'next' ? t('voiceEdit.nothingAfterTheVoiceTrack2') : t('voiceEdit.nothingBeforeTheVoiceTrack'))}
            </span>
            <canvas
              ref={el => {
                canvases.current[lane] = el;
              }}
              style={{ width: '100%', height: LANE_HEIGHT, cursor: lane === 'prev' ? 'grab' : 'ew-resize' }}
              onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId);
                const t = timeAt(event);
                drag.current = spec ? startDrag(lane, t, (HIT_PX * span) / Math.max(1, width)) ?? { kind: 'pan', lastX: event.clientX } : { kind: 'pan', lastX: event.clientX };
              }}
              onPointerMove={event => {
                const current = drag.current;
                if (!current) return;
                if (current.kind === 'pan') {
                  onPan(-((event.clientX - current.lastX) / width) * span);
                  drag.current = { kind: 'pan', lastX: event.clientX };
                  return;
                }
                onDrag(current, timeAt(event) - current.startX);
              }}
              onPointerUp={() => {
                drag.current = null;
              }}
              onWheel={event => onZoom(event.deltaY > 0 ? 1.25 : 0.8, timeAt(event))}
            />
          </div>
        );
      })}
    </div>
  );
};

const ToolButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', ...props }) => (
  <button
    type="button"
    className={`flex h-8 items-center gap-1 rounded-md border border-rule bg-raise px-2 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink ${className}`}
    {...props}
  />
);

const TimeField: React.FC<{ label: string; color: string; value: number | undefined; onChange: (value: number | undefined) => void }> = ({
  label, color, value, onChange,
}) => {
  const t = useT();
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
    <label className="block space-y-1.5 text-sm font-medium">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `var(${color})` }} />
        {label}
      </span>
      <Input
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
        placeholder={t('ui.notSet')}
        className="border-rule bg-raise font-mono text-ink"
      />
    </label>
  );
};

const NumberField: React.FC<{ label: string; value: number | undefined; onChange: (value: number | undefined) => void }> = ({ label, value, onChange }) => (
  <label className="block space-y-1.5 text-sm font-medium">
    <span>{label}</span>
    <Input
      type="number"
      min={0}
      step={0.1}
      value={value ?? ''}
      onChange={e => onChange(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))}
      placeholder="0"
      className="border-rule bg-raise font-mono text-ink"
    />
  </label>
);
