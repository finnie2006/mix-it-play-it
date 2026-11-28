import { describe, expect, it } from 'vitest';
import { planPlaylist, segueLength, toTopOfHour } from './schedule';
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
