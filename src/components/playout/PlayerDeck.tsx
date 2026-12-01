import React from 'react';
import { Eject, Pause, Play, Square, AlertTriangle, SlidersHorizontal, TrendingDown } from 'lucide-react';
import { displayTitle, formatTime } from '@/lib/playout/model';
import type { DeckSnapshot } from '@/services/playout/playoutService';
import { playoutService } from '@/services/playout/playoutService';
import { FaderBadge } from './FaderBadge';
import { Artwork } from './Artwork';
import { DeckMeter } from './DeckMeter';
import { useT } from '@/i18n/useT';

/** Seconds before the end (or start next) at which the countdown turns red. */
const END_WARNING_SECONDS = 10;

interface PlayerDeckProps {
  deck: DeckSnapshot;
  channelLabel: (channel: number) => string;
  onDropItem: (itemId: string) => void;
  onDropFiles: (event: React.DragEvent) => void;
  onEditMix: () => void;
}

const CONTROL = 'flex h-12 flex-1 items-center justify-center gap-2 rounded-md border text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40';

export const PlayerDeck: React.FC<PlayerDeckProps> = ({ deck, channelLabel, onDropItem, onDropFiles, onEditMix }) => {
  const t = useT();
  const { id, item, status, position, start, end, cues } = deck;
  const length = end !== undefined ? end - start : undefined;
  const elapsed = Math.max(0, position - start);
  const remaining = end !== undefined ? Math.max(0, end - position) : undefined;
  const progress = length ? Math.min(1, elapsed / length) : 0;
  const playing = status === 'playing';
  const hasItem = !!item;

  // Talk-up: time left until the vocals, then until the next item should start
  const introLeft = cues.introEnd !== undefined && position < cues.introEnd ? cues.introEnd - position : undefined;
  const nextLeft = cues.startNext !== undefined && position < cues.startNext ? cues.startNext - position : undefined;
  const warnLeft = cues.startNext !== undefined ? nextLeft ?? 0 : remaining;
  const ending = playing && warnLeft !== undefined && warnLeft <= END_WARNING_SECONDS;

  const frame = ending
    ? 'border-bad bg-bad-soft'
    : playing
      ? 'border-ok bg-ok-soft'
      : status === 'error'
        ? 'border-warn bg-warn-soft'
        : 'border-rule bg-paper-2';

  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!length || playing) return;
    const rect = event.currentTarget.getBoundingClientRect();
    playoutService.seekDeck(id, start + ((event.clientX - rect.left) / rect.width) * length);
  };

  const mark = (time: number | undefined) => (time !== undefined && length ? `${((time - start) / length) * 100}%` : undefined);

  return (
    <section
      aria-label={t('deck.player', { id })}
      className={`flex flex-col gap-3 rounded-lg border p-4 transition-colors ${frame}`}
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        const itemId = event.dataTransfer.getData('application/x-playlist-item');
        if (itemId) onDropItem(itemId);
        else onDropFiles(event);
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`rounded px-2 py-0.5 font-mono text-sm font-bold ${playing ? 'bg-ok text-on-fill' : 'bg-raise text-ink'}`}>
            {t('deck.playerTag', { id })}
          </span>
          <span className="text-xs uppercase tracking-wide text-muted">
            {t(`deck.status.${status}`)}
          </span>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          {deck.next && (
            <span className="min-w-0 truncate text-xs text-muted" title={t('deck.nextTitle')}>
              {t('deck.nextLabel')} <span className="text-ink-2">{displayTitle(deck.next)}</span>
            </span>
          )}
          <FaderBadge channel={deck.faderChannel} open={deck.faderOpen} label={channelLabel} />
        </div>
      </header>

      <div className="flex min-h-16 items-center gap-3">
        <Artwork key={item?.path} path={item?.path} className="h-16 w-16 rounded-md" iconSize={22} />
        <div className="min-w-0 flex-1">
          <div className={`truncate text-xl font-semibold ${hasItem ? 'text-ink' : 'text-muted'}`} title={item ? displayTitle(item) : undefined}>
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
              <div className="mt-0.5 truncate text-sm text-ink-2">{item.artist || '\u00a0'}</div>
              <div className="truncate text-xs text-muted" title={item.album}>
                {[
                  formatTime(length),
                  cues.introEnd !== undefined ? t('deck.intro', { time: formatTime(cues.introEnd - start) }) : null,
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
      </div>

      <div
        className={`relative h-3 overflow-hidden rounded-full bg-paper-3 ${length && !playing ? 'cursor-pointer' : ''}`}
        onClick={seek}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={Math.round(length ?? 0)}
        aria-valuenow={Math.round(elapsed)}
        title={length && !playing ? t('deck.seekHint') : undefined}
      >
        {mark(cues.introEnd) && <div className="absolute inset-y-0 left-0 bg-info/25" style={{ width: mark(cues.introEnd) }} />}
        {mark(cues.startNext) && <div className="absolute inset-y-0 right-0 bg-warn/25" style={{ left: mark(cues.startNext) }} />}
        <div
          className={`absolute inset-y-0 left-0 ${ending ? 'bg-bad' : playing ? 'bg-ok' : 'bg-rule-2'}`}
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <DeckMeter deckId={id} active={playing} />

      <div className="flex items-end justify-between gap-3 font-mono tabular-nums">
        <div>
          <div className="font-body text-xs uppercase tracking-wide text-muted">{t('deck.elapsed')}</div>
          <div className="text-xl text-ink-2">{hasItem ? formatTime(elapsed) : '--:--'}</div>
        </div>
        {hasItem && introLeft !== undefined && (
          <div className="text-center">
            <div className="font-body text-xs uppercase tracking-wide text-info">{t('nowPlaying.intro')}</div>
            <div className="text-2xl font-bold text-info">{formatTime(introLeft, true)}</div>
          </div>
        )}
        {hasItem && introLeft === undefined && nextLeft !== undefined && cues.startNext !== undefined && (
          <div className="text-center">
            <div className="font-body text-xs uppercase tracking-wide text-warn">{t('nowPlaying.nextIn')}</div>
            <div className={`text-2xl font-bold ${ending ? 'text-bad' : 'text-warn'}`}>{formatTime(nextLeft, true)}</div>
          </div>
        )}
        <div className="text-right">
          <div className="font-body text-xs uppercase tracking-wide text-muted">{t('nowPlaying.remaining')}</div>
          <div className={`text-4xl font-bold ${ending ? 'animate-pulse text-bad' : playing ? 'text-ok' : 'text-ink'}`}>
            {hasItem ? `-${formatTime(remaining, true)}` : '--:--'}
          </div>
        </div>
      </div>

      <div className="flex gap-2">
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
    </section>
  );
};
