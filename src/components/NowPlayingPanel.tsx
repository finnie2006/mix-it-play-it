import React from 'react';
import { Disc3, ListMusic, SkipForward } from 'lucide-react';
import { formatTime } from '@/lib/playout/model';
import type { NowPlayingView } from '@/lib/playout/nowPlaying';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** The bar itself, from plain data (also used by the browser dashboard). */
export const NowPlayingPanel: React.FC<{ view: NowPlayingView; size?: 'normal' | 'large' }> = ({ view, size = 'normal' }) => {
  const large = size === 'large';
  const { onAir, introLeft, left, ending, next, upcoming, playlistEnd, playlistLeft, toHour } = view;

  const label = `font-body uppercase tracking-wide ${large ? 'text-sm' : 'text-xs'}`;
  const big = `font-mono font-bold tabular-nums ${large ? 'text-4xl' : 'text-2xl'}`;

  return (
    <div
      aria-label="Playout"
      className={`flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border transition-colors ${
        ending ? 'border-bad bg-bad-soft' : onAir ? 'border-ok bg-ok-soft' : 'border-rule bg-paper-2'
      } ${large ? 'px-6 py-4' : 'px-4 py-3'}`}
    >
      {/* Now playing */}
      <div className="flex min-w-[12rem] flex-[2] items-center gap-3">
        <Disc3 size={large ? 32 : 22} className={`shrink-0 ${onAir ? 'animate-spin text-ok [animation-duration:3s]' : 'text-muted'}`} />
        <div className="min-w-0">
          <div className={`${label} ${onAir ? 'text-ok' : 'text-muted'}`}>
            {onAir ? `Now playing · Player ${onAir.deck}` : 'Playout stopped'}
          </div>
          <div className={`truncate font-semibold text-ink ${large ? 'text-2xl' : 'text-lg'}`} title={onAir?.fullTitle}>
            {onAir ? onAir.title : '—'}
          </div>
          {onAir?.artist && <div className={`truncate text-ink-2 ${large ? 'text-lg' : 'text-sm'}`}>{onAir.artist}</div>}
        </div>
      </div>

      {introLeft !== undefined && (
        <div className="shrink-0 text-center">
          <div className={`${label} text-info`}>Intro</div>
          <div className={`${big} text-info`}>{formatTime(introLeft, true)}</div>
        </div>
      )}

      {onAir && (
        <div className="shrink-0 text-right">
          <div className={`${label} text-muted`}>{view.leftLabel}</div>
          <div className={`${big} ${ending ? 'animate-pulse text-bad' : 'text-ok'}`}>-{formatTime(left, true)}</div>
        </div>
      )}

      {/* Up next */}
      <div className="flex min-w-[10rem] flex-[1.5] items-center gap-3 border-rule sm:border-l sm:pl-6">
        <SkipForward size={large ? 24 : 18} className="shrink-0 text-muted" />
        <div className="min-w-0">
          <div className={`${label} text-muted`}>
            Next{next.start !== undefined ? <> · <span className="font-mono tabular-nums">{clock(next.start)}</span></> : null}
          </div>
          <div className={`truncate text-ink ${large ? 'text-xl' : 'text-base'}`} title={next.title}>
            {next.text}
          </div>
        </div>
      </div>

      {/* Playlist */}
      <div className="flex shrink-0 items-center gap-3 border-rule sm:border-l sm:pl-6">
        <ListMusic size={large ? 24 : 18} className="shrink-0 text-muted" />
        <div className="text-right">
          <div className={`${label} text-muted`} title={view.estimated ? 'Nothing is playing: times assume the next item starts now' : 'Until the last item hands over'}>
            Playlist · {upcoming} to go{playlistEnd !== null && upcoming > 0 ? <> · ends <span className="font-mono tabular-nums">{clock(playlistEnd)}</span></> : null}
          </div>
          <div className={`${big} ${onAir ? 'text-ink' : 'text-ink-2'}`}>
            {playlistLeft !== undefined ? formatTime(playlistLeft, true) : '--:--'}
          </div>
          {toHour !== null && upcoming > 0 && Math.abs(toHour) < 3600 && (
            <div className={`font-mono tabular-nums ${large ? 'text-sm' : 'text-xs'} ${toHour < 0 ? 'text-warn' : 'text-muted'}`}>
              {toHour >= 0 ? `${formatTime(toHour)} before the hour` : `${formatTime(-toHour)} past the hour`}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
