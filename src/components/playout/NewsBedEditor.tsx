import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Minus, Play, Plus, Scan, Square } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MAX_BED_INTRO_SECONDS, PlayoutTrack } from '@/lib/playout/model';
import { Envelope, computeEnvelope } from '@/lib/playout/waveform';
import { decodeTrack } from '@/services/playout/audioEngine';
import { playoutService, tracksFromPaths } from '@/services/playout/playoutService';
import { cssColor, drawWave, formatPrecise, parsePrecise, useWidth } from './waveDraw';
import { useT } from '@/i18n/useT';

interface NewsBedEditorProps {
  open: boolean;
  bedPath: string;
  newsPath: string;
  newsAt: number;
  gainDb: number;
  onSave: (values: { newsAt: number; gainDb: number }) => void;
  onClose: () => void;
}

/**
 * The bed and the news on one timeline (seconds from the bed's cue in): drag the news to
 * where it comes in, or click in the bed. Before that point the bed plays at full level,
 * after it at its level under the news.
 */
export const NewsBedEditor: React.FC<NewsBedEditorProps> = ({ open, onClose, ...props }) => (
  <Dialog open={open} onOpenChange={next => !next && onClose()}>
    <DialogContent className="max-h-[94vh] w-[min(96vw,80rem)] max-w-none overflow-y-auto border-rule bg-paper-2 text-ink sm:max-w-none">
      {open && <Body {...props} onClose={onClose} />}
    </DialogContent>
  </Dialog>
);

const LANE_HEIGHT = 88;
const MIN_SPAN = 2;
const LEAD = 3;

const useEnvelope = (track: PlayoutTrack | null) => {
  const [state, setState] = useState<{ env: Envelope } | { error: string } | null>(null);
  const path = track?.path;
  useEffect(() => {
    if (!track) return;
    let current = true;
    decodeTrack(track)
      .then(buffer => {
        if (!current) return;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        setState({ env: computeEnvelope(channels, buffer.sampleRate) });
      })
      .catch(e => current && setState({ error: e instanceof Error ? e.message : String(e) }));
    return () => {
      current = false;
    };
    // path stands for track
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  if (!state) return { env: null, error: null };
  return 'env' in state ? { env: state.env, error: null } : { env: null, error: state.error };
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const Body: React.FC<Omit<NewsBedEditorProps, 'open'>> = ({ bedPath, newsPath, newsAt: initialAt, gainDb: initialGain, onSave, onClose }) => {
  const t = useT();
  const [bedTrack, newsTrack] = useState(() => tracksFromPaths([bedPath, newsPath]))[0];
  const bedWave = useEnvelope(bedTrack);
  const newsWave = useEnvelope(newsTrack);
  const bedCues = playoutService.getCues(bedTrack);
  const newsCues = playoutService.getCues(newsTrack);
  const bedIn = bedCues.cueIn ?? 0;
  const newsIn = newsCues.cueIn ?? 0;
  const bedDur = bedWave.env?.duration ?? 0;
  const newsDur = newsWave.env?.duration ?? 0;
  const newsLength = (newsCues.cueOut ?? newsDur) - newsIn;
  const maxAt = Math.min(MAX_BED_INTRO_SECONDS, Math.max(0, bedDur - bedIn));

  const [newsAt, setNewsAt] = useState(initialAt);
  const [gainDb, setGainDb] = useState(initialGain);
  const [atText, setAtText] = useState(formatPrecise(initialAt));
  const [view, setView] = useState<{ start: number; end: number } | null>(null);
  const [playStart, setPlayStart] = useState<{ at: number; origin: number } | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const ready = !!bedWave.env && !!newsWave.env;

  const fitView = useCallback(() => ({ start: -1, end: Math.max(newsAt + 15, 20) }), [newsAt]);
  if (ready && !view) setView(fitView());

  const changeAt = (value: number) => {
    const at = Math.round(clamp(value, 0, maxAt || MAX_BED_INTRO_SECONDS) * 100) / 100;
    setNewsAt(at);
    setAtText(formatPrecise(at));
  };

  useEffect(() => {
    if (!playStart) return;
    let frame = 0;
    const tick = () => {
      setPlayhead(playStart.origin + (performance.now() - playStart.at) / 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playStart]);

  useEffect(() => () => void playoutService.previewStop(), []);

  const stop = useCallback(() => {
    void playoutService.previewStop();
    setPlayStart(null);
    setPlayhead(null);
  }, []);

  const play = useCallback(async (from: number) => {
    const start = Math.max(0, Math.min(from, newsAt));
    await playoutService.previewNewsBed(bedPath, newsPath, newsAt, gainDb, start);
    setPlayStart({ at: performance.now(), origin: start });
  }, [bedPath, newsPath, newsAt, gainDb]);

  // Space plays from just before the news comes in / stops
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== ' ' || (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))) return;
      event.preventDefault();
      if (playStart) stop();
      else void play(newsAt - LEAD);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playStart, play, stop, newsAt]);

  const zoom = (factor: number) => setView(v => {
    if (!v) return v;
    const center = (v.start + v.end) / 2;
    const span = Math.max(MIN_SPAN, (v.end - v.start) * factor);
    return { start: center - span / 2, end: center + span / 2 };
  });

  const error = bedWave.error ?? newsWave.error;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('bedEdit.title')}</DialogTitle>
        <DialogDescription className="text-ink-2">{t('bedEdit.description')}</DialogDescription>
      </DialogHeader>

      {error ? (
        <p className="text-sm text-bad">{error}</p>
      ) : !ready || !view ? (
        <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> {t('bedEdit.loading')}</p>
      ) : (
        <Lanes
          view={view}
          bed={{ env: bedWave.env!, offset: -bedIn }}
          news={{ env: newsWave.env!, offset: newsAt - newsIn, length: newsLength }}
          newsAt={newsAt}
          gainDb={gainDb}
          playhead={playhead}
          onPan={dt => setView(v => (v ? { start: v.start + dt, end: v.end + dt } : v))}
          onMoveNews={changeAt}
        />
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-ink-2">{t('bedEdit.newsAt')}</span>
          <Input
            value={atText}
            onChange={e => setAtText(e.target.value)}
            onBlur={() => {
              const value = parsePrecise(atText);
              if (value === undefined) setAtText(formatPrecise(newsAt));
              else changeAt(value);
            }}
            onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="w-28 border-rule bg-raise font-mono text-ink"
          />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-ink-2">{t('news.bedLevel')}</span>
          <Input
            type="number"
            min={-40}
            max={0}
            value={gainDb}
            onChange={e => setGainDb(clamp(Math.round(Number(e.target.value) || 0), -40, 0))}
            className="w-20 border-rule bg-raise text-ink"
          />
          <span className="text-muted">dB</span>
        </label>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => zoom(1 / 1.5)} aria-label={t('bedEdit.zoomIn')} title={t('bedEdit.zoomIn')}><Plus size={14} /></Button>
          <Button variant="ghost" size="sm" onClick={() => zoom(1.5)} aria-label={t('bedEdit.zoomOut')} title={t('bedEdit.zoomOut')}><Minus size={14} /></Button>
          <Button variant="ghost" size="sm" onClick={() => setView(fitView())} aria-label={t('bedEdit.fit')} title={t('bedEdit.fit')}><Scan size={14} /></Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {playStart ? (
          <Button variant="outline" size="sm" className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2" onClick={stop}>
            <Square size={14} /> {t('bedEdit.stop')}
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2" disabled={!ready} onClick={() => void play(0)}>
              <Play size={14} /> {t('bedEdit.playFromStart')}
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2" disabled={!ready} onClick={() => void play(newsAt - LEAD)}>
              <Play size={14} /> {t('bedEdit.playAround', { seconds: LEAD })}
            </Button>
          </>
        )}
        <span className="text-xs text-muted">{t('bedEdit.previewOutput')}</span>
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          onClick={() => {
            onSave({ newsAt, gainDb });
            onClose();
          }}
        >
          {t('common.save')}
        </Button>
      </DialogFooter>
    </>
  );
};

interface LanesProps {
  view: { start: number; end: number };
  bed: { env: Envelope; offset: number };
  news: { env: Envelope; offset: number; length: number };
  newsAt: number;
  gainDb: number;
  playhead: number | null;
  onPan: (dt: number) => void;
  onMoveNews: (at: number) => void;
}

const Lanes: React.FC<LanesProps> = ({ view, bed, news, newsAt, gainDb, playhead, onPan, onMoveNews }) => {
  const t = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const bedCanvas = useRef<HTMLCanvasElement>(null);
  const newsCanvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ kind: 'news' | 'pan'; lastX: number; startAt: number; startX: number } | null>(null);
  const span = view.end - view.start;
  const xOf = useCallback((time: number) => ((time - view.start) / span) * width, [view.start, span, width]);
  const timeOf = (x: number) => view.start + (x / width) * span;

  useEffect(() => {
    if (!width) return;
    const dpr = window.devicePixelRatio || 1;
    const paper = cssColor('--color-paper');
    const info = cssColor('--color-info');
    const ok = cssColor('--color-ok');
    const warn = cssColor('--color-warn');
    const draw = (canvas: HTMLCanvasElement | null, lane: 'bed' | 'news') => {
      if (!canvas) return;
      canvas.width = width * dpr;
      canvas.height = LANE_HEIGHT * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, LANE_HEIGHT);
      const spec = lane === 'bed' ? bed : news;
      drawWave(ctx, spec.env, view.start - spec.offset, view.end - spec.offset, width, LANE_HEIGHT, {
        peak: cssColor(lane === 'bed' ? '--color-ink-2' : '--color-info'),
        rms: cssColor(lane === 'bed' ? '--color-muted' : '--color-ink'),
      });
      ctx.fillStyle = paper;
      ctx.globalAlpha = 0.75;
      if (lane === 'bed') {
        // Before the bed's cue in: not played
        const x0 = xOf(0);
        if (x0 > 0) ctx.fillRect(0, 0, Math.min(width, x0), LANE_HEIGHT);
        // Under the news: at its lower level
        const a = Math.max(0, xOf(newsAt));
        if (a < width) {
          ctx.globalAlpha = 0.45;
          ctx.fillRect(a, 0, width - a, LANE_HEIGHT);
          ctx.globalAlpha = 1;
          ctx.fillStyle = info;
          ctx.font = '11px ui-monospace, monospace';
          ctx.fillText(`${gainDb} dB`, a + 4, LANE_HEIGHT - 6);
        }
      } else {
        const a = xOf(newsAt);
        const b = xOf(newsAt + news.length);
        if (a > 0) ctx.fillRect(0, 0, Math.min(width, a), LANE_HEIGHT);
        if (b < width) ctx.fillRect(Math.max(0, b), 0, width - Math.max(0, b), LANE_HEIGHT);
      }
      ctx.globalAlpha = 1;
      const line = (time: number, color: string) => {
        const x = xOf(time);
        if (x < -1 || x > width + 1) return;
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x) - 1, 0, 2, LANE_HEIGHT);
      };
      line(newsAt, ok);
      if (playhead !== null) line(playhead, warn);
    };
    draw(bedCanvas.current, 'bed');
    draw(newsCanvas.current, 'news');
  }, [width, view, bed, news, newsAt, gainDb, playhead, xOf]);

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const lane = event.currentTarget.dataset.lane;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (lane === 'bed' && !event.shiftKey) {
      // A click in the bed puts the news there
      onMoveNews(timeOf(x));
      drag.current = { kind: 'news', lastX: x, startAt: timeOf(x), startX: x };
    } else if (lane === 'news' && !event.shiftKey) {
      drag.current = { kind: 'news', lastX: x, startAt: newsAt, startX: x };
    } else {
      drag.current = { kind: 'pan', lastX: x, startAt: 0, startX: x };
    }
  };
  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    if (d.kind === 'news') onMoveNews(d.startAt + ((x - d.startX) / width) * span);
    else onPan(-((x - d.lastX) / width) * span);
    d.lastX = x;
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  return (
    <div ref={ref} className="space-y-1 select-none">
      <div className="text-xs text-muted">{t('bedEdit.bed')}</div>
      <canvas
        ref={bedCanvas}
        style={{ width: '100%', height: LANE_HEIGHT }}
        className="block cursor-crosshair rounded border border-rule bg-paper"
        data-lane="bed"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
      <div className="text-xs text-muted">{t('bedEdit.news')}</div>
      <canvas
        ref={newsCanvas}
        style={{ width: '100%', height: LANE_HEIGHT }}
        className="block cursor-ew-resize rounded border border-rule bg-paper"
        data-lane="news"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
      <p className="text-xs text-muted">{t('bedEdit.hint')}</p>
    </div>
  );
};
