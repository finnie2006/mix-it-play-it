import { CartColor, DECK_IDS, DeckId } from '@/lib/playout/model';
import type { PlayoutSnapshot } from '@/services/playout/playoutService';
import { RemoteCommandResult, RemoteControllable, runRemoteCommand } from './remoteCommands';

/**
 * The playout as Stream Deck buttons see it, through the bridge's HTTP API
 * (/api/playout/...) and the Companion variables. Buttons work by player and by cart
 * number, not by item: a button stays the same whatever is loaded.
 */
export type PlayoutApiCommand =
  | { type: 'deck'; deck: DeckId; action: DeckButtonAction }
  | { type: 'next' }
  | { type: 'cart'; number: number }
  | { type: 'stopCarts' }
  | { type: 'automation'; mode: 'on' | 'off' | 'toggle' };

/** toggle: play, or pause while it plays (like the player's own button). */
export type DeckButtonAction = 'play' | 'pause' | 'stop' | 'fade' | 'toggle';

const DECK_ACTIONS: readonly DeckButtonAction[] = ['play', 'pause', 'stop', 'fade', 'toggle'];
const AUTOMATION_MODES = ['on', 'off', 'toggle'] as const;
/** Cart numbers a button can name (the cartwall has fewer). */
export const MAX_CART_NUMBER = 99;

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.includes(value as T);

/** A command from the bridge, checked field by field; null when it is not one. */
export function parsePlayoutApiCommand(input: unknown): PlayoutApiCommand | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Record<string, unknown>;
  switch (c.type) {
    case 'deck':
      return oneOf(DECK_IDS, c.deck) && oneOf(DECK_ACTIONS, c.action) ? { type: 'deck', deck: c.deck, action: c.action } : null;
    case 'next':
      return { type: 'next' };
    case 'cart':
      return Number.isInteger(c.number) && (c.number as number) >= 1 && (c.number as number) <= MAX_CART_NUMBER
        ? { type: 'cart', number: c.number as number }
        : null;
    case 'stopCarts':
      return { type: 'stopCarts' };
    case 'automation':
      return oneOf(AUTOMATION_MODES, c.mode) ? { type: 'automation', mode: c.mode } : null;
    default:
      return null;
  }
}

export interface PlayoutButtons extends RemoteControllable {
  cartIds(): string[];
  startNext(): Promise<{ ok: true; deck: DeckId } | { ok: false; error: string }>;
}

/** Carries out a button: through the same checks as Studio Sync's remote commands. */
export async function runPlayoutApiCommand(command: PlayoutApiCommand, playout: PlayoutButtons): Promise<RemoteCommandResult> {
  switch (command.type) {
    case 'deck': {
      if (!playout.deckIds().includes(command.deck)) return { ok: false, error: `Player ${command.deck} is not in use` };
      const action = command.action === 'toggle'
        ? (playout.deckStatus(command.deck) === 'playing' ? 'pause' : 'play')
        : command.action;
      return runRemoteCommand({ type: 'deck', deck: command.deck, action }, playout);
    }
    case 'next': {
      const result = await playout.startNext();
      return result.ok ? { ok: true } : result;
    }
    case 'cart': {
      const cartId = playout.cartIds()[command.number - 1];
      if (!cartId) return { ok: false, error: `The cartwall has no cart ${command.number}` };
      // Pressing a playing cart stops it, as on screen
      return runRemoteCommand({ type: 'cart', cartId }, playout);
    }
    case 'stopCarts':
      return runRemoteCommand({ type: 'stopCarts' }, playout);
    case 'automation': {
      const enabled = command.mode === 'toggle' ? !playout.getSettings().automation : command.mode === 'on';
      return runRemoteCommand({ type: 'automation', enabled }, playout);
    }
  }
}

export interface PlayoutApiDeck {
  id: DeckId;
  status: PlayoutSnapshot['decks'][DeckId]['status'];
  title: string;
  artist: string;
  /** Whole seconds left in the play window; null without a known end (empty, a stream). */
  remaining: number | null;
  fading: boolean;
}

export interface PlayoutApiCart {
  number: number;
  title: string;
  playing: boolean;
  /** Its colour on the cartwall, so Stream Deck buttons can match. */
  color: CartColor;
  /** Whole seconds left while it plays. */
  remaining: number | null;
}

export interface PlayoutApiState {
  automation: boolean;
  /** The player "next" starts now. */
  next: DeckId | null;
  decks: PlayoutApiDeck[];
  carts: PlayoutApiCart[];
}

const secondsLeft = (position: number, end: number | undefined) => (end === undefined ? null : Math.max(0, Math.ceil(end - position)));

export function buildPlayoutApiState(
  snapshot: Pick<PlayoutSnapshot, 'settings' | 'deckIds' | 'decks' | 'carts'>,
  next: DeckId | null,
): PlayoutApiState {
  return {
    automation: !!snapshot.settings.automation,
    next,
    decks: snapshot.deckIds.map(id => {
      const deck = snapshot.decks[id];
      return {
        id,
        status: deck.status,
        // A stream shows what it plays now
        title: deck.item ? deck.streamTitle || deck.item.title : '',
        artist: deck.item?.artist ?? '',
        remaining: deck.item ? secondsLeft(deck.position, deck.end) : null,
        fading: deck.fading,
      };
    }),
    carts: snapshot.carts.map((cart, index) => ({
      number: index + 1,
      title: cart.slot.track ? cart.slot.label || cart.slot.track.title : '',
      playing: cart.playing,
      color: cart.slot.color ?? 'grey',
      remaining: cart.playing ? secondsLeft(cart.position, cart.end) : null,
    })),
  };
}
