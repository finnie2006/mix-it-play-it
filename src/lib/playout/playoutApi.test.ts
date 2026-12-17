import { describe, expect, it, vi } from 'vitest';
import { buildPlayoutApiState, parsePlayoutApiCommand, PlayoutButtons, runPlayoutApiCommand } from './playoutApi';
import type { DeckId } from './model';
import type { DeckStatus } from '@/services/playout/playoutService';

const buttons = (status: Partial<Record<DeckId, DeckStatus>> = {}, automation = false): PlayoutButtons => {
  const carts = [{ id: 'c1', track: { id: 't', title: 'Jingle' } }, { id: 'c2' }];
  return {
    getSettings: vi.fn(() => ({ automation, deckItems: {}, playlist: [], cartwall: { carts } }) as never),
    deckIds: vi.fn(() => ['A', 'B'] as DeckId[]),
    deckStatus: vi.fn((id: DeckId) => status[id] ?? 'ready'),
    playDeck: vi.fn(async () => {}),
    pauseDeck: vi.fn(async () => {}),
    stopDeck: vi.fn(async () => {}),
    fadeOutDeck: vi.fn(async () => {}),
    ejectDeck: vi.fn(),
    loadItemIntoDeck: vi.fn(() => true),
    setAutomation: vi.fn(),
    removeFromPlaylist: vi.fn(),
    movePlaylistItem: vi.fn(),
    setPlayed: vi.fn(),
    triggerCart: vi.fn(async () => {}),
    stopAllCarts: vi.fn(),
    cartIds: vi.fn(() => carts.map(cart => cart.id)),
    startNext: vi.fn(async () => ({ ok: true as const, deck: 'B' as DeckId })),
  };
};

describe('playout API commands', () => {
  it('checks commands field by field', () => {
    expect(parsePlayoutApiCommand({ type: 'deck', deck: 'A', action: 'toggle' })).toEqual({ type: 'deck', deck: 'A', action: 'toggle' });
    expect(parsePlayoutApiCommand({ type: 'cart', number: 3 })).toEqual({ type: 'cart', number: 3 });
    expect(parsePlayoutApiCommand({ type: 'automation', mode: 'off' })).toEqual({ type: 'automation', mode: 'off' });
    for (const bad of [null, 'next', { type: 'deck', deck: 'D', action: 'play' }, { type: 'deck', deck: 'A', action: 'eject' },
      { type: 'cart', number: 0 }, { type: 'cart', number: 1.5 }, { type: 'automation', mode: 'yes' }, { type: 'reboot' }]) {
      expect(parsePlayoutApiCommand(bad)).toBeNull();
    }
  });

  it('toggle plays a player that does not play, and pauses one that does', async () => {
    const idle = buttons();
    await runPlayoutApiCommand({ type: 'deck', deck: 'A', action: 'toggle' }, idle);
    expect(idle.playDeck).toHaveBeenCalledWith('A');

    const onAir = buttons({ A: 'playing' });
    await runPlayoutApiCommand({ type: 'deck', deck: 'A', action: 'toggle' }, onAir);
    expect(onAir.pauseDeck).toHaveBeenCalledWith('A');
    expect(onAir.playDeck).not.toHaveBeenCalled();
  });

  it('refuses a player that is not in use or has nothing loaded', async () => {
    expect(await runPlayoutApiCommand({ type: 'deck', deck: 'C', action: 'play' }, buttons())).toMatchObject({ ok: false });
    expect(await runPlayoutApiCommand({ type: 'deck', deck: 'A', action: 'play' }, buttons({ A: 'empty' }))).toMatchObject({ ok: false });
  });

  it('presses carts by number and refuses empty or missing ones', async () => {
    const b = buttons();
    expect(await runPlayoutApiCommand({ type: 'cart', number: 1 }, b)).toEqual({ ok: true });
    expect(b.triggerCart).toHaveBeenCalledWith('c1');
    expect(await runPlayoutApiCommand({ type: 'cart', number: 2 }, b)).toMatchObject({ ok: false });
    expect(await runPlayoutApiCommand({ type: 'cart', number: 9 }, b)).toMatchObject({ ok: false, error: expect.stringContaining('9') });
  });

  it('switches automation on, off or over', async () => {
    const off = buttons({}, false);
    await runPlayoutApiCommand({ type: 'automation', mode: 'toggle' }, off);
    expect(off.setAutomation).toHaveBeenCalledWith(true);
    const on = buttons({}, true);
    await runPlayoutApiCommand({ type: 'automation', mode: 'toggle' }, on);
    expect(on.setAutomation).toHaveBeenCalledWith(false);
    await runPlayoutApiCommand({ type: 'automation', mode: 'on' }, on);
    expect(on.setAutomation).toHaveBeenLastCalledWith(true);
  });

  it('passes on why next could not start', async () => {
    const b = buttons();
    vi.mocked(b.startNext).mockResolvedValueOnce({ ok: false, error: 'No player is ready' });
    expect(await runPlayoutApiCommand({ type: 'next' }, b)).toEqual({ ok: false, error: 'No player is ready' });
  });
});

describe('playout API state', () => {
  it('shows players and carts with whole seconds left', () => {
    const state = buildPlayoutApiState({
      settings: { automation: true } as never,
      deckIds: ['A', 'B'],
      decks: {
        A: { status: 'playing', item: { title: 'Oons heurde nie klaage', artist: 'CV Fienut' }, position: 10.2, end: 217.4, fading: false },
        B: { status: 'empty', item: null, position: 0, fading: false },
      } as never,
      carts: [
        { slot: { track: { title: 'Jingle' }, label: '', color: 'teal' }, playing: true, position: 1, end: 4.5 },
        { slot: {}, playing: false, position: 0 },
      ] as never,
    }, 'B');
    expect(state).toEqual({
      automation: true,
      next: 'B',
      decks: [
        { id: 'A', status: 'playing', title: 'Oons heurde nie klaage', artist: 'CV Fienut', remaining: 208, fading: false },
        { id: 'B', status: 'empty', title: '', artist: '', remaining: null, fading: false },
      ],
      carts: [
        { number: 1, title: 'Jingle', playing: true, color: 'teal', remaining: 4 },
        { number: 2, title: '', playing: false, color: 'grey', remaining: null },
      ],
    });
  });
});
