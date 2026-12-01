import { describe, expect, it } from 'vitest';
import { isOnAir, needsKeepAwake } from './onAirReporter';
import type { PlayoutSnapshot } from './playout/playoutService';

type Input = Parameters<typeof needsKeepAwake>[0];

const snapshot = ({ playing = false, cart = false, automation = false } = {}): Input => ({
  deckIds: ['A', 'B'],
  decks: { A: { status: playing ? 'playing' : 'ready' }, B: { status: 'empty' } } as unknown as PlayoutSnapshot['decks'],
  carts: [{ playing: cart }] as unknown as PlayoutSnapshot['carts'],
  settings: { automation } as PlayoutSnapshot['settings'],
});

describe('keep awake', () => {
  it('is needed while something plays', () => {
    expect(isOnAir(snapshot({ playing: true }))).toBe(true);
    expect(needsKeepAwake(snapshot({ playing: true }))).toBe(true);
    expect(needsKeepAwake(snapshot({ cart: true }))).toBe(true);
  });

  it('is needed while automation waits for its next item, even with nothing on air', () => {
    expect(isOnAir(snapshot({ automation: true }))).toBe(false);
    expect(needsKeepAwake(snapshot({ automation: true }))).toBe(true);
  });

  it('is not needed when the playout is idle', () => {
    expect(needsKeepAwake(snapshot())).toBe(false);
  });
});
