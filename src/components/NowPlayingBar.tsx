import React, { useEffect, useState } from 'react';
import { Disc3, ListMusic, SkipForward } from 'lucide-react';
import { DeckId, displayTitle, formatTime } from '@/lib/playout/model';
import { planPlaylist, toTopOfHour } from '@/lib/playout/schedule';
import { usePlayout } from '@/hooks/usePlayout';
import { playoutService } from '@/services/playout/playoutService';

/** Seconds before the hand-over at which the countdown turns red (same as the players). */
const END_WARNING_SECONDS = 10;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

interface NowPlayingBarProps {
  size?: 'normal' | 'large';
}

/**
 * The built-in playout at a glance for the presenter: what is on air, how long it has left,
 * what follows and when the playlist runs out. Hidden while the playout is not in use.
 */
export const NowPlayingBar: React.FC<NowPlayingBarProps> = ({ size = 'normal' }) => {
  const { settings, deckIds, decks, missing } = usePlayout();
  const large = size === 'large';

  // Wall clock for the start and end times; a second is fine enough (the countdowns follow the players)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Missing files are skipped on air, so they take no time
  const playlist = settings.playlist.filter(item => !(item.path && missing.has(item.path)));
  const loaded = deckIds.some(id => decks[id].item);
  if (!playlist.length && !loaded) return null;

  // On air: the playing player furthest down the playlist (the newest start), as the playlist plan counts
  const index = new Map(playlist.map((item, i) => [item.id, i]));
  const playing = deckIds.filter(id => decks[id].status === 'playing' && decks[id].item);
  const onAirId: DeckId | undefined = playing.reduce<DeckId | undefined>(
    (best, id) => (best === undefined || (index.get(decks[id].item!.id) ?? -1) > (index.get(decks[best].item!.id) ?? -1) ? id : best),
    undefined,
  );
  const onAir = onAirId ? decks[onAirId] : undefined;

  const plan = planPlaylist(
    playlist,
    deckIds.map(id => ({ itemId: decks[id].item?.id ?? null, playing: decks[id].status === 'playing', position: decks[id].position })),
    item => playoutService.getCues(item),
    now,
  );
  const upcoming = playlist.filter(item => !item.played && !playing.some(id => decks[id].item!.id === item.id));
  const [nextId, nextStart] = [...plan.starts.entries()].sort((a, b) => a[1] - b[1])[0] ?? [];
  const next = nextId
    ? playlist.find(item => item.id === nextId)
    : upcoming[0] ?? deckIds.map(id => decks[id].item).find(item => item && !playing.some(p => decks[p].item!.id === item.id));

  // Countdowns of the item on air: intro (talk-up), then to the hand-over (start next, else the end)
  const introLeft = onAir && onAir.cues.introEnd !== undefined && onAir.position < onAir.cues.introEnd ? onAir.cues.introEnd - onAir.position : undefined;
  const handover = onAir ? onAir.cues.startNext ?? onAir.end : undefined;
  const left = onAir && handover !== undefined ? Math.max(0, handover - onAir.position) : undefined;
  const ending = left !== undefined && left <= END_WARNING_SECONDS;

  const playlistLeft = plan.end !== null ? Math.max(0, (plan.end - now) / 1000) : undefined;
  const toHour = plan.end !== null ? toTopOfHour(plan.end, now) : null;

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
            {onAir ? `Now playing · Player ${onAir.id}` : 'Playout stopped'}
          </div>
          <div className={`truncate font-semibold text-ink ${large ? 'text-2xl' : 'text-lg'}`} title={onAir?.item ? displayTitle(onAir.item) : undefined}>
            {onAir?.item ? onAir.item.title : '—'}
          </div>
          {onAir?.item?.artist && <div className={`truncate text-ink-2 ${large ? 'text-lg' : 'text-sm'}`}>{onAir.item.artist}</div>}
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
          <div className={`${label} text-muted`}>{onAir.cues.startNext !== undefined ? 'Next in' : 'Remaining'}</div>
          <div className={`${big} ${ending ? 'animate-pulse text-bad' : 'text-ok'}`}>-{formatTime(left, true)}</div>
        </div>
      )}

      {/* Up next */}
      <div className="flex min-w-[10rem] flex-[1.5] items-center gap-3 border-rule sm:border-l sm:pl-6">
        <SkipForward size={large ? 24 : 18} className="shrink-0 text-muted" />
        <div className="min-w-0">
          <div className={`${label} text-muted`}>
            Next{nextStart !== undefined && !plan.estimated ? <> · <span className="font-mono tabular-nums">{clock(nextStart)}</span></> : null}
          </div>
          <div className={`truncate text-ink ${large ? 'text-xl' : 'text-base'}`} title={next ? displayTitle(next) : undefined}>
            {next ? displayTitle(next) : 'Nothing left in the playlist'}
          </div>
        </div>
      </div>

      {/* Playlist */}
      <div className="flex shrink-0 items-center gap-3 border-rule sm:border-l sm:pl-6">
        <ListMusic size={large ? 24 : 18} className="shrink-0 text-muted" />
        <div className="text-right">
          <div className={`${label} text-muted`} title={plan.estimated ? 'Nothing is playing: times assume the next item starts now' : 'Until the last item hands over'}>
            Playlist · {upcoming.length} to go{plan.end !== null && upcoming.length > 0 ? <> · ends <span className="font-mono tabular-nums">{clock(plan.end)}</span></> : null}
          </div>
          <div className={`${big} ${onAir ? 'text-ink' : 'text-ink-2'}`}>
            {playlistLeft !== undefined ? formatTime(playlistLeft, true) : '--:--'}
          </div>
          {toHour !== null && upcoming.length > 0 && Math.abs(toHour) < 3600 && (
            <div className={`font-mono tabular-nums ${large ? 'text-sm' : 'text-xs'} ${toHour < 0 ? 'text-warn' : 'text-muted'}`}>
              {toHour >= 0 ? `${formatTime(toHour)} before the hour` : `${formatTime(-toHour)} past the hour`}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
