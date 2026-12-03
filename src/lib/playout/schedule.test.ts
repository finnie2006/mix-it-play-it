import { describe, expect, it } from 'vitest';
import { fillBlock, nextBacktime, planPlaylist, scheduledStarts, segueLength, timedStart, toTopOfHour } from './schedule';
import type { PlaylistItem, TrackCues } from './model';

const items: PlaylistItem[] = [
  { id: 'a', title: 'A', duration: 200, played: true },
  { id: 'b', title: 'B', duration: 180 },
  { id: 'c', title: 'C', duration: 240 },
  { id: 'd', title: 'D', duration: 120 },
];
const cues: Record<string, TrackCues> = { b: { cueIn: 2, startNext: 170 }, c: { cueOut: 230 } };
const cuesOf = (item: PlaylistItem) => cues[item.id] ?? {};

describe('planPlaylist', () => {
  it('counts from the start-next point of the item on air', () => {
    const plan = planPlaylist(items, [{ itemId: 'b', playing: true, position: 100 }, { itemId: 'c', playing: false, position: 0 }], cuesOf, 0);
    expect(plan.starts.get('c')).toBe(70_000); // 170 - 100
    expect(plan.starts.get('d')).toBe(70_000 + 230_000); // C runs 0 → cue out 230
    expect(plan.end).toBe(300_000 + 120_000);
    expect(plan.starts.has('a')).toBe(false); // played
    expect(plan.estimated).toBe(false);
  });

  it('assumes "starting now" when nothing plays', () => {
    const plan = planPlaylist(items, [], cuesOf, 1000);
    expect(plan.estimated).toBe(true);
    expect(plan.starts.get('b')).toBe(1000);
    expect(plan.starts.get('c')).toBe(1000 + 168_000);
  });

  it('stops at an item of unknown length', () => {
    const plan = planPlaylist([...items, { id: 'x', title: 'X' }, { id: 'y', title: 'Y', duration: 10 }], [], cuesOf, 0);
    expect(plan.starts.has('x')).toBe(true);
    expect(plan.starts.has('y')).toBe(false);
    expect(plan.end).toBeNull();
  });
});

describe('helpers', () => {
  it('segue length uses start next, else the end', () => {
    expect(segueLength({ cueIn: 2, startNext: 170 }, 180)).toBe(168);
    expect(segueLength({ cueOut: 230 }, 240)).toBe(230);
    expect(segueLength({}, undefined)).toBeUndefined();
  });
  it('measures to the next full hour', () => {
    const now = new Date(2026, 0, 1, 14, 50, 0).getTime();
    expect(toTopOfHour(new Date(2026, 0, 1, 14, 58, 30).getTime(), now)).toBe(90);
    expect(toTopOfHour(new Date(2026, 0, 1, 15, 1, 0).getTime(), now)).toBe(-60);
  });
});

describe('fill blocks and fixed times', () => {
  const at = (h: number, m: number, s = 0) => {
    const d = new Date();
    d.setHours(h, m, s, 0);
    return d.getTime();
  };
  const list: PlaylistItem[] = [
    { id: 'song', title: 'Song', duration: 200 },
    { id: 'ad1', title: 'Ad 1', duration: 30, fill: true },
    { id: 'ad2', title: 'Ad 2', duration: 25, fill: true },
    { id: 'news', title: 'News', duration: 180, fixedTime: '14:00', fixedMode: 'hard' },
    { id: 'after', title: 'After', duration: 100 },
  ];
  const none = () => ({});

  it('finds the fill items right before a fixed-time item', () => {
    expect(fillBlock(list, 3).map(i => i.id)).toEqual(['ad1', 'ad2']);
    expect(fillBlock(list, 1)).toEqual([]);
  });

  it('backtimes the block so it ends exactly on the fixed time', () => {
    const starts = scheduledStarts(list, none, at(13, 50));
    expect(starts).toEqual([
      { itemId: 'ad1', at: at(14, 0) - 55_000, mode: 'hard', anchorId: 'news', blockIds: ['ad1', 'ad2', 'news'] },
      { itemId: 'news', at: at(14, 0), mode: 'hard', anchorId: 'news', blockIds: ['ad1', 'ad2', 'news'] },
    ]);
  });

  it('a block with an item of unknown length only keeps the fixed time', () => {
    const unknown = list.map(i => (i.id === 'ad2' ? { ...i, duration: undefined } : i));
    expect(scheduledStarts(unknown, none, at(13, 50)).map(s => s.itemId)).toEqual(['news']);
  });

  it('soft starts wait for the item on air, but no longer than the limit', () => {
    const start = { at: 1_000_000, mode: 'soft' as const };
    expect(timedStart(990_000, start, 120)).toBe(1_000_000); // the chain gets there early: waits for the time
    expect(timedStart(1_030_000, start, 120)).toBe(1_030_000); // runs a little late
    expect(timedStart(1_500_000, start, 120)).toBe(1_120_000); // at most 120 s late
    expect(timedStart(1_500_000, start, 0)).toBe(1_500_000); // no limit
    expect(timedStart(1_500_000, { at: 1_000_000, mode: 'hard' }, 120)).toBe(1_000_000);
  });

  it('the plan keeps to fixed times and backtimed blocks', () => {
    const now = at(13, 50);
    const plan = planPlaylist(list, [], none, now, { starts: scheduledStarts(list, none, now), softMaxLate: 120 });
    expect(plan.starts.get('song')).toBe(now);
    expect(plan.starts.get('ad1')).toBe(at(14, 0) - 55_000);
    expect(plan.starts.get('ad2')).toBe(at(14, 0) - 25_000);
    expect(plan.starts.get('news')).toBe(at(14, 0));
    expect(plan.starts.get('after')).toBe(at(14, 3));
  });

  it('backtime: how the playlist meets the next timed start', () => {
    const now = at(13, 50);
    const timed = { starts: scheduledStarts(list, none, now), softMaxLate: 120 };
    // 200 s of song, then the block is due at 13:59:05: a gap of 345 s
    const early = nextBacktime(planPlaylist(list, [], none, now, timed), timed.starts, now);
    expect(early).toEqual({ anchorId: 'news', at: at(14, 0) - 55_000, mode: 'hard', over: -345 });
    // A 600 s song runs 55 s into the block
    const long = list.map(i => (i.id === 'song' ? { ...i, duration: 600 } : i));
    expect(nextBacktime(planPlaylist(long, [], none, now, timed), timed.starts, now)?.over).toBe(55);
    // Nothing timed ahead
    expect(nextBacktime(planPlaylist(list, [], none, now), [], now)).toBeNull();
  });
});
