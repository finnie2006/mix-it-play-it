import { useEffect, useMemo, useState } from 'react';
import type { DeckId, PlayoutSettings } from '@/lib/playout/model';
import { nextBacktime, planPlaylist } from '@/lib/playout/schedule';
import type { Backtime, PlaylistPlan, ScheduledStart } from '@/lib/playout/schedule';
import { playoutService } from '@/services/playout/playoutService';
import type { DeckSnapshot } from '@/services/playout/playoutService';

export interface PlaylistTiming {
  /** Wall clock, whole seconds are enough. */
  now: number;
  /** Fixed times, and fill blocks backtimed to them. */
  timed: ScheduledStart[];
  plan: PlaylistPlan;
  /** How the playlist meets the next timed start, if there is one. */
  backtime: Backtime | null;
}

/** Expected start times of the playlist, shared by the playlist and the clock bar. */
export const usePlaylistTiming = (
  settings: PlayoutSettings,
  deckIds: DeckId[],
  decks: Record<DeckId, DeckSnapshot>,
  missing: ReadonlySet<string>,
): PlaylistTiming => {
  const { playlist } = settings;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const timed = useMemo(
    () => playoutService.scheduled(now),
    // The schedule follows the playlist and the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist, now],
  );
  const plan = useMemo(
    () => planPlaylist(
      // Missing files are skipped on air, so they take no time
      playlist.filter(item => !(item.path && missing.has(item.path))),
      deckIds.map(id => ({ itemId: decks[id].item?.id ?? null, playing: decks[id].status === 'playing', position: decks[id].position })),
      item => playoutService.getCues(item),
      now,
      { starts: timed, softMaxLate: settings.broadcast.softMaxLate },
    ),
    // decks changes ten times a second while playing; the plan only needs whole seconds
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist, deckIds, missing, now, timed, settings.broadcast.softMaxLate],
  );
  const backtime = useMemo(() => nextBacktime(plan, timed, now), [plan, timed, now]);
  return { now, timed, plan, backtime };
};
