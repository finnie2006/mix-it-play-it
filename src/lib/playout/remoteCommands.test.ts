import { describe, expect, it, vi } from 'vitest';
import { DeckId, defaultPlayoutSettings, PlaylistItem } from '@/lib/playout/model';
import type { DeckStatus } from '@/services/playout/playoutService';
import { parseRemoteCommand, RemoteControllable, runRemoteCommand } from './remoteCommands';

const item = (id: string): PlaylistItem => ({ id, title: id });

function fakePlayout(status: Partial<Record<DeckId, DeckStatus>> = {}) {
  const settings = defaultPlayoutSettings();
  settings.playlist = [item('one'), item('two'), item('three')];
  settings.deckItems = { A: 'one', B: null, C: null };
  const playout: RemoteControllable = {
    getSettings: () => settings,
    deckIds: () => ['A', 'B'],
    deckStatus: id => status[id] ?? (settings.deckItems[id] ? 'ready' : 'empty'),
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
  };
  return playout;
}

describe('parseRemoteCommand', () => {
  it('accepts known commands and nothing else', () => {
    expect(parseRemoteCommand({ type: 'deck', deck: 'A', action: 'play' })).toEqual({ type: 'deck', deck: 'A', action: 'play' });
    expect(parseRemoteCommand({ type: 'deck', deck: 'D', action: 'play' })).toBeNull();
    expect(parseRemoteCommand({ type: 'deck', deck: 'A', action: 'explode' })).toBeNull();
    expect(parseRemoteCommand({ type: 'automation', enabled: 'yes' })).toBeNull();
    expect(parseRemoteCommand({ type: 'playlist', itemId: '', action: 'remove' })).toBeNull();
    expect(parseRemoteCommand('stop')).toBeNull();
    // Extra fields are dropped
    expect(parseRemoteCommand({ type: 'stopCarts', evil: true })).toEqual({ type: 'stopCarts' });
  });
});

describe('runRemoteCommand', () => {
  it('plays a loaded player', async () => {
    const playout = fakePlayout();
    expect(await runRemoteCommand({ type: 'deck', deck: 'A', action: 'play' }, playout)).toEqual({ ok: true });
    expect(playout.playDeck).toHaveBeenCalledWith('A');
  });

  it('refuses what the local buttons refuse', async () => {
    const playout = fakePlayout({ A: 'playing' });
    expect((await runRemoteCommand({ type: 'deck', deck: 'B', action: 'play' }, playout)).ok).toBe(false);
    expect((await runRemoteCommand({ type: 'deck', deck: 'C', action: 'play' }, playout)).error).toMatch('not in use');
    expect((await runRemoteCommand({ type: 'deck', deck: 'A', action: 'eject' }, playout)).ok).toBe(false);
    expect((await runRemoteCommand({ type: 'playlist', itemId: 'one', action: 'remove' }, playout)).error).toMatch('on air');
    expect((await runRemoteCommand({ type: 'load', deck: 'A', itemId: 'two' }, playout)).ok).toBe(false);
    expect((await runRemoteCommand({ type: 'playlist', itemId: 'gone', action: 'up' }, playout)).ok).toBe(false);
    expect((await runRemoteCommand({ type: 'cart', cartId: 'nope' }, playout)).ok).toBe(false);
    expect(playout.ejectDeck).not.toHaveBeenCalled();
    expect(playout.removeFromPlaylist).not.toHaveBeenCalled();
  });

  it('moves items by id, within the playlist', async () => {
    const playout = fakePlayout();
    await runRemoteCommand({ type: 'playlist', itemId: 'two', action: 'up' }, playout);
    await runRemoteCommand({ type: 'playlist', itemId: 'one', action: 'up' }, playout);
    await runRemoteCommand({ type: 'playlist', itemId: 'three', action: 'down' }, playout);
    expect(playout.movePlaylistItem).toHaveBeenCalledTimes(1);
    expect(playout.movePlaylistItem).toHaveBeenCalledWith(1, 0);
  });
});
