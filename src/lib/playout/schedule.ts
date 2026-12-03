import { FixedMode, PlaylistItem, TrackCues, fixedTimeAt, playWindow } from './model';

/** How long an item holds the air: from cue in to where the next one starts (start next, else its end). */
export const segueLength = (cues: TrackCues, duration: number | undefined): number | undefined => {
  const { start, end } = playWindow(cues, duration);
  if (end === undefined) return undefined;
  return Math.max(0, (cues.startNext ?? end) - start);
};

/**
 * The fill block of a fixed-time item: the unplayed items marked "fill" right before it,
 * in playlist order (empty when there are none).
 */
export const fillBlock = (playlist: PlaylistItem[], anchorIndex: number): PlaylistItem[] => {
  const block: PlaylistItem[] = [];
  for (let i = anchorIndex - 1; i >= 0; i--) {
    const item = playlist[i];
    if (!item.fill || item.played || item.fixedTime) break;
    block.unshift(item);
  }
  return block;
};

/** A start automation makes at a time of day. */
export interface ScheduledStart {
  /** The item that starts then. */
  itemId: string;
  /** When (ms since epoch). */
  at: number;
  mode: FixedMode;
  /** The fixed-time item this belongs to (itself, or the one its fill block leads up to). */
  anchorId: string;
  /** Every item of the block, in order, ending with the fixed-time item. */
  blockIds: string[];
}

/**
 * Every timed start in the playlist: each fixed-time item at its time and, when fill items
 * lead up to it, the first of those at the time minus the block's length (backtimed, so the
 * block ends exactly on the fixed time). A block with an item of unknown length starts
 * nowhere early: then only the fixed time counts.
 */
export const scheduledStarts = (
  playlist: PlaylistItem[],
  cuesOf: (item: PlaylistItem) => TrackCues,
  now: number,
  /** How long a passed time still counts as today's (ms); later it means tomorrow. */
  grace = 60_000,
): ScheduledStart[] => {
  const starts: ScheduledStart[] = [];
  playlist.forEach((item, index) => {
    if (item.played || !item.fixedTime) return;
    const at = fixedTimeAt(item.fixedTime, now, grace);
    if (at === null) return;
    const mode = item.fixedMode ?? 'hard';
    const block = fillBlock(playlist, index);
    const blockIds = [...block.map(b => b.id), item.id];
    if (block.length) {
      const lengths = block.map(b => segueLength(cuesOf(b), b.duration));
      if (lengths.every((l): l is number => l !== undefined)) {
        const total = lengths.reduce((sum, l) => sum + l, 0);
        starts.push({ itemId: block[0].id, at: at - total * 1000, mode, anchorId: item.id, blockIds });
      }
    }
    starts.push({ itemId: item.id, at, mode, anchorId: item.id, blockIds });
  });
  return starts;
};

/**
 * When a timed item really starts, seen from the hand-over time `t` the chain before it
 * would reach: hard on its time; soft after the item on air, but no later than the time
 * plus `softMaxLate` seconds (0: no limit), and never before its time.
 */
export const timedStart = (t: number, start: Pick<ScheduledStart, 'at' | 'mode'>, softMaxLate: number) => {
  if (start.mode === 'hard') return start.at;
  const latest = softMaxLate > 0 ? start.at + softMaxLate * 1000 : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(t, start.at), latest);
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
  /**
   * Timed items: when the playlist before them would hand over (ms since epoch), before
   * their fixed time is applied. Later than the time: it runs over; earlier: a gap.
   */
  arrivals: Map<string, number>;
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
  /** Fixed times and fill blocks to keep to (see scheduledStarts); none: a plain chain. */
  timed: { starts: ScheduledStart[]; softMaxLate: number } = { starts: [], softMaxLate: 0 },
): PlaylistPlan => {
  const timedStarts = new Map(timed.starts.map(start => [start.itemId, start]));
  const index = new Map(playlist.map((item, i) => [item.id, i]));
  const onAir = decks.filter(d => d.playing && d.itemId && index.has(d.itemId));
  const starts = new Map<string, number>();
  const arrivals = new Map<string, number>();

  let t = now;
  let from = 0;
  if (onAir.length) {
    const current = onAir.reduce((a, b) => (index.get(b.itemId!)! > index.get(a.itemId!)! ? b : a));
    const item = playlist[index.get(current.itemId!)!];
    const cues = cuesOf(item);
    const { end } = playWindow(cues, item.duration);
    const handover = cues.startNext ?? end;
    if (handover === undefined) return { starts, end: null, estimated: false, arrivals };
    t = now + Math.max(0, handover - current.position) * 1000;
    from = index.get(current.itemId!)! + 1;
  }
  const playing = new Set(onAir.map(d => d.itemId));

  for (const item of playlist.slice(from)) {
    if (item.played || playing.has(item.id)) continue;
    const at = timedStarts.get(item.id);
    if (at) {
      arrivals.set(item.id, t);
      t = timedStart(t, at, timed.softMaxLate);
    }
    starts.set(item.id, t);
    const length = segueLength(cuesOf(item), item.duration);
    if (length === undefined) return { starts, end: null, estimated: !onAir.length, arrivals };
    t += length * 1000;
  }
  return { starts, end: t, estimated: !onAir.length, arrivals };
};

/** Seconds from `time` to the next full hour after `now` (negative: past it). */
export const toTopOfHour = (time: number, now: number) => {
  const hour = new Date(now);
  hour.setMinutes(60, 0, 0);
  return (hour.getTime() - time) / 1000;
};

/** How the playlist meets the next timed start. */
export interface Backtime {
  /** The fixed-time item the start leads to. */
  anchorId: string;
  /** When the start is due (ms since epoch). */
  at: number;
  mode: FixedMode;
  /** Seconds: above 0 the playlist runs over (cut or late), below 0 it leaves a gap. */
  over: number;
}

/** Backtime to the first timed start still ahead, or null when there is none or a length is unknown. */
export const nextBacktime = (plan: PlaylistPlan, starts: ScheduledStart[], now: number): Backtime | null => {
  const next = starts
    .filter(start => start.at > now && plan.arrivals.has(start.itemId))
    .sort((a, b) => a.at - b.at)[0];
  if (!next) return null;
  return { anchorId: next.anchorId, at: next.at, mode: next.mode, over: (plan.arrivals.get(next.itemId)! - next.at) / 1000 };
};
