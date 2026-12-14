import { describe, expect, it } from 'vitest';
import { diffWatch, matchesFilter, readLog, SeenItems, WatchState } from './eventLog';

const state = (change: Partial<WatchState> = {}): WatchState => ({
  decks: [
    { id: 'A', item: null, title: '', playing: false, error: null },
    { id: 'B', item: null, title: '', playing: false, error: null },
  ],
  carts: [{ id: 'c1', label: 'Jingle', playing: false }],
  automation: false,
  outputsLost: [],
  newsStale: [],
  lastAction: null,
  ...change,
});

const playing = (id: string, item: string, title = 'Artist – Title') => ({ id, item, title, playing: true, error: null });

describe('diffWatch', () => {
  it('logs an item once when it goes on air, not again after a pause', () => {
    const seen = new SeenItems();
    const before = state();
    const on = state({ decks: [playing('A', 'i1'), before.decks[1]] });
    expect(diffWatch(before, on, seen)).toEqual([{ kind: 'air', level: 'info', key: 'log.onAir', params: { player: 'A', title: 'Artist – Title' } }]);

    const paused = state({ decks: [{ ...playing('A', 'i1'), playing: false }, before.decks[1]] });
    expect(diffWatch(on, paused, seen)).toEqual([]);
    expect(diffWatch(paused, on, seen)).toEqual([]);
  });

  it('logs carts, automation, outputs, stale news and automation actions', () => {
    const seen = new SeenItems();
    const before = state();
    const after = state({
      carts: [{ id: 'c1', label: 'Jingle', playing: true }],
      automation: true,
      outputsLost: ['B', 'cartwall'],
      newsStale: ['ANP'],
      lastAction: { at: 5, text: 'Fallback started' },
    });
    expect(diffWatch(before, after, seen).map(entry => entry.key)).toEqual([
      'log.cart', 'log.automationOn', 'log.outputLost', 'log.outputLostCartwall', 'log.newsStale', 'log.action',
    ]);
    // Nothing changed: nothing new
    expect(diffWatch(after, after, seen)).toEqual([]);
    // Outputs back
    expect(diffWatch(after, { ...after, outputsLost: [] }, seen).map(entry => [entry.key, entry.level])).toEqual([
      ['log.outputBack', 'ok'],
      ['log.outputBackCartwall', 'ok'],
    ]);
  });

  it('logs a player error when it appears or changes', () => {
    const seen = new SeenItems();
    const before = state();
    const broken = state({ decks: [{ ...before.decks[0], item: 'x', error: 'File not found' }, before.decks[1]] });
    expect(diffWatch(before, broken, seen)).toEqual([{ kind: 'alert', level: 'warn', key: 'log.deckError', params: { player: 'A', error: 'File not found' } }]);
    expect(diffWatch(broken, broken, seen)).toEqual([]);
  });
});

describe('readLog', () => {
  it('keeps entries only', () => {
    expect(readLog(null)).toEqual([]);
    expect(readLog([{ id: 1, at: 2, key: 'log.started', kind: 'system', level: 'info' }, { nope: true }, 3])).toHaveLength(1);
  });
});

describe('matchesFilter', () => {
  const entry = (kind: 'air' | 'cart' | 'auto' | 'alert' | 'system', level: 'info' | 'ok' | 'warn' | 'bad' = 'info') => ({ id: 1, at: 1, kind, level, key: 'log.started' as const });

  it('puts carts with on air, and warnings with alerts', () => {
    expect(matchesFilter(entry('cart'), 'air')).toBe(true);
    expect(matchesFilter(entry('auto'), 'air')).toBe(false);
    expect(matchesFilter(entry('system', 'bad'), 'alerts')).toBe(true);
    expect(matchesFilter(entry('auto'), 'auto')).toBe(true);
    expect(matchesFilter(entry('air'), 'all')).toBe(true);
  });
});
