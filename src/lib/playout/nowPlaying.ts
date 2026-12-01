import { DeckId, displayTitle, PlaylistItem, TrackCues } from '@/lib/playout/model';
import { planPlaylist, scheduledStarts, toTopOfHour } from '@/lib/playout/schedule';
import type { PlayoutSnapshot } from '@/services/playout/playoutService';

/** Seconds before the hand-over at which the countdown turns red (same as the players). */
export const END_WARNING_SECONDS = 10;

/**
 * What the now-playing bar shows, as plain data: the app renders it directly and
 * also sends it to the browser dashboard, which has no playout of its own.
 */
export interface NowPlayingView {
  onAir: { deck: DeckId; title: string; artist?: string; fullTitle: string } | null;
  /** Seconds left of the intro (talk-up), while it runs. */
  introLeft?: number;
  /** Seconds to the hand-over (start next, else the end). */
  left?: number;
  leftLabel: 'Next in' | 'Remaining';
  ending: boolean;
  next: { text: string; title?: string; start?: number };
  upcoming: number;
  /** Wall-clock time (ms) at which the playlist runs out. */
  playlistEnd: number | null;
  playlistLeft?: number;
  /** Seconds the playlist end lies before (positive) or past (negative) the top of the hour. */
  toHour: number | null;
  estimated: boolean;
}

/** Null while the playout is not in use (empty playlist and nothing loaded). */
export function buildNowPlaying(
  { settings, deckIds, decks, missing }: Pick<PlayoutSnapshot, 'settings' | 'deckIds' | 'decks' | 'missing'>,
  getCues: (item: PlaylistItem) => TrackCues,
  now: number,
): NowPlayingView | null {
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

  const softMaxLate = settings.broadcast?.softMaxLate ?? 0;
  const plan = planPlaylist(
    playlist,
    deckIds.map(id => ({ itemId: decks[id].item?.id ?? null, playing: decks[id].status === 'playing', position: decks[id].position })),
    getCues,
    now,
    {
      starts: scheduledStarts(playlist, getCues, now, Math.max(60_000, (softMaxLate + 60) * 1000)),
      softMaxLate,
    },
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

  return {
    onAir: onAir?.item
      ? { deck: onAir.id, title: onAir.item.title, artist: onAir.item.artist || undefined, fullTitle: displayTitle(onAir.item) }
      : null,
    introLeft,
    left,
    leftLabel: onAir?.cues.startNext !== undefined ? 'Next in' : 'Remaining',
    ending: left !== undefined && left <= END_WARNING_SECONDS,
    next: next
      ? { text: displayTitle(next), title: displayTitle(next), start: nextStart !== undefined && !plan.estimated ? nextStart : undefined }
      : { text: 'Nothing left in the playlist' },
    upcoming: upcoming.length,
    playlistEnd: plan.end,
    playlistLeft: plan.end !== null ? Math.max(0, (plan.end - now) / 1000) : undefined,
    toHour: plan.end !== null ? toTopOfHour(plan.end, now) : null,
    estimated: plan.estimated,
  };
}
