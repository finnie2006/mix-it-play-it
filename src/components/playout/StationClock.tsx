import React from 'react';
import { formatTime } from '@/lib/playout/model';
import type { PlaylistItem } from '@/lib/playout/model';
import { toTopOfHour } from '@/lib/playout/schedule';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import type { PlaylistTiming } from './usePlaylistTiming';

/** Within this many seconds a timed start counts as met exactly. */
const ON_TIME = 2;

const LABEL = 'mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted';

/**
 * The studio clock: time of day, time to the top of the hour, and how the playlist meets
 * the next fixed time (or, with none, when it ends). The question every presenter asks.
 */
export const StationClock: React.FC<{ timing: PlaylistTiming; playlist: PlaylistItem[]; talk?: number | null }> = ({
  timing: { now, plan, backtime },
  playlist,
  talk = null,
}) => {
  const t = useT();
  const date = new Date(now);
  const time = date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const day = date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  const toHour = Math.max(0, Math.ceil(toTopOfHour(now, now)));
  const upcoming = playlist.some(item => !item.played);
  const anchor = backtime ? playlist.find(item => item.id === backtime.anchorId) : undefined;

  let timingBlock: React.ReactNode = null;
  if (backtime && anchor) {
    const over = Math.round(backtime.over);
    const [text, tone, title] =
      Math.abs(over) < ON_TIME
        ? [t('clock.onTime'), 'text-ok', undefined]
        : over > 0
          ? [t('clock.over', { time: formatTime(over) }), 'text-warn', backtime.mode === 'hard' ? t('clock.overHardTitle') : t('clock.overSoftTitle')]
          : [t('clock.short', { time: formatTime(-over) }), 'text-info', t('clock.shortTitle')];
    timingBlock = (
      <div className="min-w-0" title={title}>
        <div className={`${LABEL} truncate`}>{t('clock.backtime', { name: anchor.title, time: anchor.fixedTime ?? '' })}</div>
        <div className={`text-2xl font-semibold leading-none tabular-nums ${tone}`}>{text}</div>
      </div>
    );
  } else if (plan.end !== null && upcoming) {
    const hour = toTopOfHour(plan.end, now);
    timingBlock = (
      <div className="min-w-0" title={plan.estimated ? t('nowPlaying.estimated') : t('playlist.whenLast')}>
        <div className={LABEL}>{t('clock.ends')}</div>
        <div className="flex items-baseline gap-2 leading-none tabular-nums">
          <span className="text-2xl font-semibold leading-none text-ink">
            {new Date(plan.end).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
          </span>
          {Math.abs(hour) < 3600 && (
            <span className={`text-sm leading-none ${hour < 0 ? 'text-warn' : 'text-muted'}`}>
              {hour >= 0 ? t('playlist.beforeHour', { time: formatTime(hour) }) : t('playlist.pastHour', { time: formatTime(-hour) })}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div role="timer" aria-label={t('clock.label')} className="flex min-h-16 flex-wrap items-end gap-x-6 gap-y-2 rounded-lg border border-rule bg-paper-2 px-5 py-3">
      <div>
        <div className={LABEL}>{day}</div>
        <div className="text-4xl font-semibold leading-none tabular-nums text-ink">{time}</div>
      </div>
      <div className="w-px self-stretch bg-rule" aria-hidden="true" />
      <div>
        <div className={LABEL}>{t('clock.toHour')}</div>
        <div className="text-2xl font-semibold leading-none tabular-nums text-ink">{formatTime(toHour)}</div>
      </div>
      {talk !== null && talk > 0 && (
        <div title={t('clock.talkTitle')}>
          <div className={LABEL}>{t('clock.talk')}</div>
          <div className="text-2xl font-semibold leading-none tabular-nums text-info">{formatTime(talk)}</div>
        </div>
      )}
      {timingBlock}
    </div>
  );
};
