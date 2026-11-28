import { DECK_IDS, DeckId, PlayoutSettings } from '@/lib/playout/model';
import type { DeckStatus } from '@/services/playout/playoutService';

/**
 * What a Studio Sync client may do with the server's playout. Items, players and
 * carts are named by id (never by position), so a command sent from a view that is
 * a second old still hits the right thing.
 */
export type RemoteCommand =
  | { type: 'deck'; deck: DeckId; action: 'play' | 'pause' | 'stop' | 'fade' | 'eject' }
  | { type: 'load'; deck: DeckId; itemId: string }
  | { type: 'automation'; enabled: boolean }
  | { type: 'playlist'; itemId: string; action: 'remove' | 'up' | 'down' | 'played' | 'unplayed' }
  | { type: 'cart'; cartId: string }
  | { type: 'stopCarts' };

export interface RemoteCommandResult {
  ok: boolean;
  error?: string;
}

const DECK_ACTIONS = ['play', 'pause', 'stop', 'fade', 'eject'] as const;
const PLAYLIST_ACTIONS = ['remove', 'up', 'down', 'played', 'unplayed'] as const;
const MAX_ID_LENGTH = 200;

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
const isDeck = (value: unknown): value is DeckId => DECK_IDS.includes(value as DeckId);
const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.includes(value as T);

/** A command from the network, checked field by field; null when it is not one. */
export function parseRemoteCommand(input: unknown): RemoteCommand | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Record<string, unknown>;
  switch (c.type) {
    case 'deck':
      return isDeck(c.deck) && oneOf(DECK_ACTIONS, c.action) ? { type: 'deck', deck: c.deck, action: c.action } : null;
    case 'load':
      return isDeck(c.deck) && isId(c.itemId) ? { type: 'load', deck: c.deck, itemId: c.itemId } : null;
    case 'automation':
      return typeof c.enabled === 'boolean' ? { type: 'automation', enabled: c.enabled } : null;
    case 'playlist':
      return isId(c.itemId) && oneOf(PLAYLIST_ACTIONS, c.action) ? { type: 'playlist', itemId: c.itemId, action: c.action } : null;
    case 'cart':
      return isId(c.cartId) ? { type: 'cart', cartId: c.cartId } : null;
    case 'stopCarts':
      return { type: 'stopCarts' };
    default:
      return null;
  }
}

/** The parts of the playout service a remote command uses. */
export interface RemoteControllable {
  getSettings(): PlayoutSettings;
  deckIds(): DeckId[];
  deckStatus(id: DeckId): DeckStatus;
  playDeck(id: DeckId): Promise<void>;
  pauseDeck(id: DeckId): Promise<void>;
  stopDeck(id: DeckId): Promise<void>;
  fadeOutDeck(id: DeckId): Promise<void>;
  ejectDeck(id: DeckId): void;
  loadItemIntoDeck(id: DeckId, itemId: string): boolean;
  setAutomation(enabled: boolean): void;
  removeFromPlaylist(itemId: string): void;
  movePlaylistItem(from: number, to: number): void;
  setPlayed(itemId: string, played: boolean): void;
  triggerCart(cartId: string): Promise<void>;
  stopAllCarts(): void;
}

const fail = (error: string): RemoteCommandResult => ({ ok: false, error });

/** Carries out a checked command; refuses (with a reason) what the local buttons would refuse too. */
export async function runRemoteCommand(command: RemoteCommand, playout: RemoteControllable): Promise<RemoteCommandResult> {
  const settings = playout.getSettings();
  const inUse = (deck: DeckId) => playout.deckIds().includes(deck);
  const loadedOnPlaying = (itemId: string) =>
    playout.deckIds().find(id => settings.deckItems[id] === itemId && playout.deckStatus(id) === 'playing');
  const findItem = (itemId: string) => settings.playlist.findIndex(item => item.id === itemId);

  switch (command.type) {
    case 'deck': {
      if (!inUse(command.deck)) return fail(`Player ${command.deck} is not in use on the server`);
      const status = playout.deckStatus(command.deck);
      switch (command.action) {
        case 'play':
          if (status === 'empty') return fail(`Nothing is loaded in player ${command.deck}`);
          await playout.playDeck(command.deck);
          break;
        case 'pause': await playout.pauseDeck(command.deck); break;
        case 'stop': await playout.stopDeck(command.deck); break;
        case 'fade': await playout.fadeOutDeck(command.deck); break;
        case 'eject':
          if (status === 'playing') return fail(`Player ${command.deck} is playing: stop it first`);
          playout.ejectDeck(command.deck);
          break;
      }
      return { ok: true };
    }
    case 'load': {
      if (!inUse(command.deck)) return fail(`Player ${command.deck} is not in use on the server`);
      if (findItem(command.itemId) < 0) return fail('That item is no longer in the playlist');
      if (playout.deckStatus(command.deck) === 'playing') return fail(`Player ${command.deck} is playing`);
      if (loadedOnPlaying(command.itemId)) return fail('That item is on air');
      return playout.loadItemIntoDeck(command.deck, command.itemId) ? { ok: true } : fail(`Could not load into player ${command.deck}`);
    }
    case 'automation':
      playout.setAutomation(command.enabled);
      return { ok: true };
    case 'playlist': {
      const index = findItem(command.itemId);
      if (index < 0) return fail('That item is no longer in the playlist');
      switch (command.action) {
        case 'remove':
          if (loadedOnPlaying(command.itemId)) return fail('That item is on air');
          playout.removeFromPlaylist(command.itemId);
          break;
        case 'up':
          if (index > 0) playout.movePlaylistItem(index, index - 1);
          break;
        case 'down':
          if (index < settings.playlist.length - 1) playout.movePlaylistItem(index, index + 1);
          break;
        case 'played':
        case 'unplayed':
          if (playout.deckIds().some(id => settings.deckItems[id] === command.itemId)) return fail('That item is loaded in a player');
          playout.setPlayed(command.itemId, command.action === 'played');
          break;
      }
      return { ok: true };
    }
    case 'cart':
      if (!settings.cartwall.carts.some(cart => cart.id === command.cartId && cart.track)) return fail('That cart is empty');
      await playout.triggerCart(command.cartId);
      return { ok: true };
    case 'stopCarts':
      playout.stopAllCarts();
      return { ok: true };
  }
}

/** Short text for the server's log. */
export function describeRemoteCommand(command: RemoteCommand): string {
  switch (command.type) {
    case 'deck': return `${command.action} player ${command.deck}`;
    case 'load': return `load an item into player ${command.deck}`;
    case 'automation': return `automation ${command.enabled ? 'on' : 'off'}`;
    case 'playlist': return `${command.action} a playlist item`;
    case 'cart': return 'fire a cart';
    case 'stopCarts': return 'stop all carts';
  }
}
