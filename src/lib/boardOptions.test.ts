import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD, readBoard } from './boardOptions';
import { readAppearance } from '@/services/appearanceService';

describe('dashboard options', () => {
  it('falls back to showing everything as before', () => {
    expect(readBoard(null)).toEqual(DEFAULT_BOARD);
    expect(readBoard({ clock: 'sundial', nowPlaying: 'no' })).toEqual(DEFAULT_BOARD);
    expect(readBoard({ clock: 'digital', statusBar: false, notes: true })).toEqual({ clock: 'digital', nowPlaying: true, statusBar: false, notes: true });
  });
});

describe('appearance', () => {
  it('keeps known accents and scales only', () => {
    expect(readAppearance({ accent: 'violet', scale: 125 })).toEqual({ accent: 'violet', scale: 125 });
    expect(readAppearance({ accent: 'green', scale: 300 })).toEqual({ accent: 'ink', scale: 100 });
  });
});
