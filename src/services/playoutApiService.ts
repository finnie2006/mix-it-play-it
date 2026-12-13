import { BridgeClient, bridgeClient } from './bridgeClient';
import { playoutService } from './playout/playoutService';
import {
  buildPlayoutApiState, parsePlayoutApiCommand, PlayoutApiState, PlayoutButtons, runPlayoutApiCommand,
} from '@/lib/playout/playoutApi';
import type { RemoteCommandResult } from '@/lib/playout/remoteCommands';

/** Countdowns on the buttons move in whole seconds; this keeps them on time. */
const PUBLISH_INTERVAL_MS = 500;

/** The real playout, as Stream Deck buttons see it. */
const localButtons: PlayoutButtons = {
  getSettings: () => playoutService.getSettings(),
  deckIds: () => playoutService.getSnapshot().deckIds,
  deckStatus: id => playoutService.getSnapshot().decks[id].status,
  playDeck: id => playoutService.playDeck(id),
  pauseDeck: id => playoutService.pauseDeck(id),
  stopDeck: id => playoutService.stopDeck(id),
  fadeOutDeck: id => playoutService.fadeOutDeck(id),
  ejectDeck: id => playoutService.ejectDeck(id),
  loadItemIntoDeck: (id, itemId) => playoutService.loadItemIntoDeck(id, itemId),
  setAutomation: enabled => playoutService.setAutomation(enabled),
  removeFromPlaylist: itemId => playoutService.removeFromPlaylist(itemId),
  movePlaylistItem: (from, to) => playoutService.movePlaylistItem(from, to),
  setPlayed: (itemId, played) => playoutService.setPlayed(itemId, played),
  triggerCart: cartId => playoutService.triggerCart(cartId),
  stopAllCarts: () => playoutService.stopAllCarts(),
  cartIds: () => playoutService.getSettings().cartwall.carts.map(cart => cart.id),
  startNext: () => playoutService.startNext(),
};

const defaultState = (): PlayoutApiState => buildPlayoutApiState(playoutService.getSnapshot(), playoutService.nextDeck());

/**
 * The playout for Companion / Stream Deck: sends its state to the bridge (GET
 * /api/playout and the Companion variables) and carries out the buttons the bridge
 * passes on (POST /api/playout/...). Only changes are sent; after a reconnect the
 * current state goes out again.
 */
export class PlayoutApiService {
  private last = '';

  constructor(
    private readonly bridge: BridgeClient = bridgeClient,
    private readonly buttons: PlayoutButtons = localButtons,
    private readonly build: () => PlayoutApiState = defaultState,
  ) {}

  /** Runs until the returned function is called. */
  start(): () => void {
    const unsubscribeOpen = this.bridge.onOpen(() => {
      this.last = '';
      this.publish();
    });
    const unsubscribeMessages = this.bridge.subscribe(message => {
      if (message.type === 'playout_command') void this.handle(message.id, message.command);
    });
    const timer = setInterval(() => this.publish(), PUBLISH_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      unsubscribeOpen();
      unsubscribeMessages();
    };
  }

  publish(): void {
    let text: string;
    try {
      text = JSON.stringify(this.build());
    } catch (error) {
      console.error('🎛️ Could not build the playout state for Stream Deck:', error);
      return;
    }
    if (text === this.last) return;
    if (this.bridge.send({ type: 'playout_state', state: JSON.parse(text) })) this.last = text;
  }

  async handle(id: unknown, input: unknown): Promise<void> {
    const command = parsePlayoutApiCommand(input);
    let result: RemoteCommandResult;
    if (!command) {
      result = { ok: false, error: 'Unknown command' };
    } else {
      try {
        result = await runPlayoutApiCommand(command, this.buttons);
      } catch (error) {
        console.error('🎛️ Stream Deck command failed:', error);
        result = { ok: false, error: 'The command failed in the app' };
      }
    }
    console.log(`🎛️ Stream Deck: ${JSON.stringify(input)} → ${result.ok ? 'done' : result.error}`);
    this.bridge.send({ type: 'playout_command_result', id, ok: result.ok, error: result.error });
    // The buttons show the result at once, not at the next tick
    this.publish();
  }
}

export const playoutApiService = new PlayoutApiService();
