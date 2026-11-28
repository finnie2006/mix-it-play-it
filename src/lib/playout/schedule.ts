import { PlaylistItem, TrackCues, playWindow } from './model';

/** How long an item holds the air: from cue in to where the next one starts (start next, else its end). */
export const segueLength = (cues: TrackCues, duration: number | undefined): number | undefined => {
  const { start, end } = playWindow(cues, duration);
  if (end === undefined) return undefined;
  return Math.max(0, (cues.startNext ?? end) - start);
};

export interface ScheduleDeck {
  itemId: string | null;
  playing: boolean;
  /** Position in the file, seconds. */
  position: number;
}

export interface PlaylistPlan {
  /** Expected start time (ms since epoch) of each upcoming item. */
  starts: Map<string, number>;
  /** When the last planned item hands over; null when a length is unknown. */
  end: number | null;
  /** True when nothing plays: times assume the next item starts now. */
  estimated: boolean;
}

/**
 * Expected start times of the upcoming playlist items, counting from the item on
 * air (the last playing one in playlist order) and each item's start-next point.
 */
export const planPlaylist = (
  playlist: PlaylistItem[],
  decks: ScheduleDeck[],
  cuesOf: (item: PlaylistItem) => TrackCues,
  now: number,
): PlaylistPlan => {
  const index = new Map(playlist.map((item, i) => [item.id, i]));
  const onAir = decks.filter(d => d.playing && d.itemId && index.has(d.itemId));
  const starts = new Map<string, number>();

  let t = now;
  let from = 0;
  if (onAir.length) {
    const current = onAir.reduce((a, b) => (index.get(b.itemId!)! > index.get(a.itemId!)! ? b : a));
    const item = playlist[index.get(current.itemId!)!];
    const cues = cuesOf(item);
    const { end } = playWindow(cues, item.duration);
    const handover = cues.startNext ?? end;
    if (handover === undefined) return { starts, end: null, estimated: false };
    t = now + Math.max(0, handover - current.position) * 1000;
    from = index.get(current.itemId!)! + 1;
  }
  const playing = new Set(onAir.map(d => d.itemId));

  for (const item of playlist.slice(from)) {
    if (item.played || playing.has(item.id)) continue;
    starts.set(item.id, t);
    const length = segueLength(cuesOf(item), item.duration);
    if (length === undefined) return { starts, end: null, estimated: !onAir.length };
    t += length * 1000;
  }
  return { starts, end: t, estimated: !onAir.length };
};

/** Seconds from `time` to the next full hour after `now` (negative: past it). */
export const toTopOfHour = (time: number, now: number) => {
  const hour = new Date(now);
  hour.setMinutes(60, 0, 0);
  return (hour.getTime() - time) / 1000;
};
