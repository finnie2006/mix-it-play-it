import { describe, expect, it } from 'vitest';
import { advanceRemotePlayout, RemotePlayoutState } from './remotePlayout';

const state = (): RemotePlayoutState => ({
  automation: true,
  decks: [
    { id: 'A', status: 'playing', title: 'Song', position: 100, start: 0, end: 105, fading: false },
    { id: 'B', status: 'ready', title: 'Next', position: 0, start: 0, end: 200, fading: false },
  ],
  playlist: [],
  playlistTotal: 0,
  carts: [],
  cartColumns: 4,
  nowPlaying: {
    onAir: { deck: 'A', title: 'Song', fullTitle: 'Song' },
    left: 15, introLeft: 1, leftLabel: 'Remaining', ending: false,
    next: { text: 'Next' }, upcoming: 1, playlistEnd: null, playlistLeft: 215, toHour: null, estimated: false,
  },
});

describe('advanceRemotePlayout', () => {
  it('runs the playing player and the countdowns on, and nothing else', () => {
    const next = advanceRemotePlayout(state(), 6);
    expect(next.decks[0].position).toBe(105); // stops at the end
    expect(next.decks[1].position).toBe(0);
    expect(next.nowPlaying?.left).toBe(9);
    expect(next.nowPlaying?.ending).toBe(true);
    expect(next.nowPlaying?.introLeft).toBeUndefined();
    expect(next.nowPlaying?.playlistLeft).toBe(209);
  });
});
