import React from 'react';
import { Eject, Pause, Play, Square, AlertTriangle, SlidersHorizontal, TrendingDown } from 'lucide-react';
import { displayTitle, formatTime } from '@/lib/playout/model';
import type { DeckSnapshot } from '@/services/playout/playoutService';
import { playoutService } from '@/services/playout/playoutService';
import { FaderBadge } from './FaderBadge';
import { Artwork } from './Artwork';
import { DeckMeter } from './DeckMeter';
import { DeckWave } from './DeckWave';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';

/** Seconds before the end (or start next) at which the countdown turns red. */
const END_WARNING_SECONDS = 10;

interface PlayerDeckProps {
  deck: DeckSnapshot;
  channelLabel: (channel: number) => string;
  onDropItem: (itemId: string) => void;
  onDropFiles: (event: React.DragEvent) => void;
  onEditMix: () => void;
  /** Cued and the one automation starts next. */
  isNext: boolean;
  /** Expected start (ms since epoch), when the playlist plan knows it. */
  startsAt?: number;
  /** Wall clock for the countdown to the start. */
  now: number;
  /** Smaller: no artwork, level meter or next line, a smaller countdown (Layout settings). */
  compact?: boolean;
}

const CONTROL = 'flex h-11 flex-1 items-center justify-center gap-2 rounded-md border text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40';

export const PlayerDeck: React.FC<PlayerDeckProps> = ({ deck, channelLabel, onDropItem, onDropFiles, onEditMix, isNext, startsAt, now, compact = false }) => {
  const t = useT();
  const { id, item, status, position, start, end, cues } = deck;
  const length = end !== undefined ? end - start : undefined;
  const elapsed = Math.max(0, position - start);
  const remaining = end !== undefined ? Math.max(0, end - position) : undefined;
  const playing = status === 'playing';
  const hasItem = !!item;

  // Talk-up: time left until the vocals, then until the next item should start
  const introLeft = cues.introEnd !== undefined && position < cues.introEnd ? cues.introEnd - position : undefined;
  const nextLeft = cues.startNext !== undefined && position < cues.startNext ? cues.startNext - position : undefined;
  const warnLeft = cues.startNext !== undefined ? nextLeft ?? 0 : remaining;
  const ending = playing && warnLeft !== undefined && warnLeft <= END_WARNING_SECONDS;

  /** One look per state: the header bar carries it, readable from across the studio. */
  const look = ending
    ? { frame: 'border-bad', bar: 'bg-bad text-on-fill', label: 'deck.status.ending' as const }
    : playing
      ? { frame: 'border-ok', bar: 'bg-ok text-on-fill', label: 'deck.status.playing' as const }
      : status === 'error'
        ? { frame: 'border-warn', bar: 'bg-warn text-on-fill', label: 'deck.status.error' as const }
        : status === 'paused'
          ? { frame: 'border-rule-2', bar: 'bg-raise-2 text-ink', label: 'deck.status.paused' as const }
          : status === 'ready' && isNext
            ? { frame: 'border-warn/60', bar: 'bg-warn-soft text-warn', label: 'deck.status.next' as const }
            : status === 'ready'
              ? { frame: 'border-rule', bar: 'bg-raise text-ink-2', label: 'deck.status.ready' as const }
              : { frame: 'border-dashed border-rule-2', bar: 'text-muted', label: 'deck.status.empty' as const };

  const startsIn = !playing && startsAt !== undefined ? Math.max(0, (startsAt - now) / 1000) : undefined;
  const introLength = cues.introEnd !== undefined ? cues.introEnd - start : undefined;

  return (
    <section
      aria-label={t('deck.player', { id })}
      className={`flex flex-col overflow-hidden rounded-lg border bg-paper-2 transition-colors ${look.frame}`}
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        const itemId = event.dataTransfer.getData('application/x-playlist-item');
        if (itemId) onDropItem(itemId);
        else onDropFiles(event);
      }}
    >
      <header className={`flex min-h-9 items-center gap-3 px-3 py-1.5 transition-colors ${look.bar}`}>
        <span className="text-lg font-bold leading-none">{id}</span>
        <span className="text-sm font-bold uppercase tracking-widest">{t(look.label)}</span>
        <span className="flex-1" />
        {startsAt !== undefined && !playing && (
          <span className="text-sm font-semibold tabular-nums">{t('deck.startsAt', { time: clockTime(startsAt) })}</span>
        )}
        <FaderBadge channel={deck.faderChannel} open={deck.faderOpen} label={channelLabel} />
      </header>

      <div className={`flex flex-1 flex-col ${compact ? 'gap-1.5 p-2' : 'gap-2.5 p-3'}`}>
        {/* Title on the left, the time left large on the right */}
        <div className="flex items-center gap-3">
          {!compact && <Artwork key={item?.path} path={item?.path} className="h-14 w-14 rounded-md" iconSize={20} />}
          <div className="min-w-0 flex-1">
            <div className={`truncate text-lg font-semibold leading-tight ${hasItem ? 'text-ink' : 'text-muted'}`} title={item ? displayTitle(item) : undefined}>
              {item ? item.title : t('deck.nothingLoaded')}
            </div>
            {deck.error ? (
              <div className="mt-0.5 flex items-center gap-1 text-sm text-warn">
                <AlertTriangle size={14} /> {deck.error}
              </div>
            ) : item?.kind === 'stream' ? (
              <>
                <div className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-ink-2">
                  <span className={`shrink-0 rounded px-1 text-[10px] font-bold ${playing ? 'bg-bad text-on-fill' : 'bg-raise-2 text-muted'}`}>{t('deck.live')}</span>
                  <span className="truncate">{deck.streamTitle ?? t('deck.streamConnecting')}</span>
                </div>
                <div className="truncate text-xs text-muted" title={item.streamUrl}>{[formatTime(length), item.streamUrl].filter(Boolean).join(' · ')}</div>
              </>
            ) : hasItem ? (
              <>
                <div className="mt-0.5 truncate text-base text-ink-2">{item.artist || '\u00a0'}</div>
                <div className="truncate text-xs text-muted" title={item.album}>
                  {[
                    item.year,
                    item.genre,
                    item.bpm ? `${item.bpm} BPM` : null,
                    deck.gainDb ? `${deck.gainDb > 0 ? '+' : ''}${deck.gainDb.toFixed(1)} dB` : null,
                    deck.cueSource === 'auto' ? t('deck.autoCues') : null,
                    item.album,
                  ].filter(Boolean).join(' · ')}
                </div>
              </>
            ) : (
              <div className="mt-0.5 text-sm text-muted">{t('deck.dropHint')}</div>
            )}
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">{t('nowPlaying.remaining')}</div>
            <div className={`${compact ? 'text-4xl' : 'text-5xl'} font-semibold leading-none ${ending ? 'text-bad motion-safe:animate-pulse' : playing ? 'text-ok' : hasItem ? 'text-ink' : 'text-muted'}`}>
              {hasItem ? `-${formatTime(remaining, true)}` : '0:00'}
            </div>
          </div>
        </div>

        {deck.next && !compact && (
          <div className="truncate text-xs text-muted" title={t('deck.nextTitle')}>
            {t('deck.nextLabel')} <span className="text-ink-2">{displayTitle(deck.next)}</span>
          </div>
        )}

        <DeckWave
          item={item}
          start={start}
          end={end}
          position={position}
          cues={cues}
          playing={playing}
          ending={ending}
          onSeek={seconds => playoutService.seekDeck(id, seconds)}
          seekTitle={t('deck.seekHint')}
          label={t('deck.position', { id })}
        />

        {/* Kept in place while empty, so the cards keep their height */}
        {!compact && (
          <div className={hasItem ? undefined : 'invisible'}>
            <DeckMeter deckId={id} active={playing} />
          </div>
        )}

        {/* Timers and controls share a line; on a narrow card the controls wrap below */}
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2.5">
          <div className="flex min-h-11 items-end gap-5 tabular-nums">
            {(playing || status === 'paused') && <Reading label={t('deck.elapsed')} value={formatTime(elapsed)} />}
            {hasItem && introLeft !== undefined && (playing || status === 'paused') ? (
              <Reading label={t('nowPlaying.intro')} value={formatTime(introLeft, true)} tone="text-warn" strong />
            ) : hasItem && !playing && introLength !== undefined ? (
              <Reading label={t('nowPlaying.intro')} value={formatTime(introLength)} tone="text-warn" />
            ) : null}
            {hasItem && playing && introLeft === undefined && nextLeft !== undefined && cues.startNext !== undefined && (
              <Reading label={t('nowPlaying.nextIn')} value={formatTime(nextLeft, true)} tone={ending ? 'text-bad' : 'text-ink'} strong />
            )}
            {hasItem && startsIn !== undefined && (
              <Reading label={t('deck.startsIn')} value={formatTime(startsIn)} tone={isNext ? 'text-warn' : 'text-ink-2'} />
            )}
          </div>
          <div className="flex min-w-[18rem] flex-1 basis-[22rem] gap-2">
        <button
          type="button"
          className={`${CONTROL} ${playing ? 'border-ok bg-ok text-on-fill' : 'border-rule bg-raise text-ink hover:bg-raise-2'}`}
          onClick={() => void playoutService.togglePlayDeck(id)}
          disabled={!hasItem || status === 'error'}
          aria-label={playing ? t('deck.pauseAria', { id }) : t('deck.playAria', { id })}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
          {playing ? t('deck.pause') : status === 'paused' ? t('deck.resume') : t('deck.play')}
        </button>
        <button
          type="button"
          className={`${CONTROL} border-rule bg-raise text-ink hover:bg-raise-2`}
          onClick={() => void playoutService.stopDeck(id)}
          disabled={!hasItem}
          aria-label={t('deck.stopAria', { id })}
        >
          <Square size={16} /> {t('deck.stop')}
        </button>
        <button
          type="button"
          className={`${CONTROL} ${deck.fading ? 'animate-pulse border-warn bg-warn-soft text-warn' : 'border-rule bg-raise text-ink hover:bg-raise-2'}`}
          onClick={() => void playoutService.fadeOutDeck(id)}
          disabled={!playing}
          aria-label={deck.fading ? t('deck.stopNowAria', { id }) : t('deck.fadeAria', { id })}
          title={deck.fading ? t('deck.fadingTitle') : t('deck.fadeTitle')}
        >
          <TrendingDown size={16} /> {deck.fading ? t('deck.fading') : t('deck.fade')}
        </button>
        <button
          type="button"
          className={`${CONTROL} max-w-14 border-rule bg-raise text-ink hover:bg-raise-2`}
          onClick={onEditMix}
          disabled={!hasItem || item?.kind === 'stream'}
          aria-label={t('deck.mixEditorAria', { id })}
          title={t('deck.mixEditor')}
        >
          <SlidersHorizontal size={16} />
        </button>
        <button
          type="button"
          className={`${CONTROL} max-w-14 border-rule bg-raise text-ink hover:bg-raise-2`}
          onClick={() => playoutService.ejectDeck(id)}
          disabled={!hasItem || playing}
          aria-label={t('deck.unloadAria', { id })}
          title={t('deck.unload')}
        >
          <Eject size={16} />
        </button>
          </div>
        </div>
      </div>
    </section>
  );
};

/** A small timer: label over value. */
const Reading: React.FC<{ label: string; value: string; tone?: string; strong?: boolean }> = ({ label, value, tone = 'text-ink-2', strong }) => (
  <div>
    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</div>
    <div className={`text-xl leading-tight ${strong ? 'font-semibold' : 'font-medium'} ${tone}`}>{value}</div>
  </div>
);

/** 14:03:21 */
const clockTime = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
