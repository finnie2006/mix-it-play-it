import { advanceRemotePlayout, buildRemotePlayout, RemotePlayoutState } from '@/lib/playout/remotePlayout';
import {
  describeRemoteCommand, parseRemoteCommand, RemoteCommand, RemoteCommandResult, RemoteControllable, runRemoteCommand,
} from '@/lib/playout/remoteCommands';
import { cloudSyncApi, cloudSyncService, CloudSyncService } from './cloudSyncService';
import { playoutService } from './playout/playoutService';

/** The real playout, as remote commands see it. */
const localPlayout: RemoteControllable = {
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
};

/** Server: told about every command a client carried out (for a notice on screen). */
export type RemoteActionListener = (action: { client: string; text: string }) => void;

/** Server: how often the playout is handed to the sync server. */
const PUBLISH_MS = 500;
/** Client: how often the server's playout is fetched (this is also the client's heartbeat). */
const POLL_MS = 1000;
const REQUEST_TIMEOUT_MS = 3000;
/** Client: no answer for this long counts as disconnected. */
const STALE_MS = 5000;

export interface ServerPlayoutView {
  /** This computer is a sync client, so there is a server playout to follow. */
  active: boolean;
  /** The last poll succeeded recently. */
  connected: boolean;
  serverName: string;
  playout: RemotePlayoutState | null;
  /** Local time (ms) the playout was received; for advancing its countdowns. */
  receivedAt: number;
  error?: string;
}

const IDLE: ServerPlayoutView = { active: false, connected: false, serverName: '', playout: null, receivedAt: 0 };

/**
 * Shares the playout over Studio Sync. In server mode this computer's playout goes to
 * the sync server (which hands it to clients at GET /api/playout) and, when allowed,
 * clients' commands are carried out on it; in client mode the server's playout is
 * fetched every second, which also keeps this client on the server's list of
 * connected computers.
 */
export class ServerPlayoutSync {
  private view: ServerPlayoutView = IDLE;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: AbortController | null = null;
  private lastSuccess = 0;
  private stopCommands: (() => void) | null = null;
  private actionListeners = new Set<RemoteActionListener>();

  constructor(
    private readonly sync: CloudSyncService = cloudSyncService,
    private readonly buildState: () => RemotePlayoutState = () => ({
      ...buildRemotePlayout(playoutService.getSnapshot(), item => playoutService.getCues(item), Date.now()),
      dashboardPlayers: playoutService.dashboardPlayers(),
    }),
    private readonly playout: RemoteControllable = localPlayout,
  ) {}

  /** Runs until the returned function is called; follows cloud sync setting changes. */
  start(): () => void {
    this.apply();
    const unsubscribe = this.sync.onSettingsChange(() => this.apply());
    return () => {
      unsubscribe();
      this.stopTimer();
      this.setView(IDLE);
    };
  }

  getView(): ServerPlayoutView {
    return this.view;
  }

  /** The server's playout while this client is connected to it (countdowns brought up to now), else null. */
  followed(now = Date.now()): RemotePlayoutState | null {
    const { active, connected, playout, receivedAt } = this.view;
    if (!active || !connected || !playout) return null;
    return advanceRemotePlayout(playout, Math.min(Math.max(0, now - receivedAt), 2000) / 1000);
  }

  /** Server: called after each command a client carried out. */
  onRemoteAction(listener: RemoteActionListener): () => void {
    this.actionListeners.add(listener);
    return () => this.actionListeners.delete(listener);
  }

  /** Client: operates the server's playout, then fetches it again so the result shows at once. */
  async send(command: RemoteCommand): Promise<RemoteCommandResult> {
    const result = await this.sync.sendPlayoutCommand(command);
    void this.poll();
    return result;
  }

  /** Server: checks and carries out a command from a client. */
  async handleCommand(input: unknown, client: { name: string }): Promise<RemoteCommandResult & { status?: number }> {
    const settings = this.sync.getSettings();
    if (!settings.enabled || settings.mode !== 'server' || !settings.allowRemoteControl) {
      return { ok: false, status: 403, error: 'Remote control is switched off on the server' };
    }
    const command = parseRemoteCommand(input);
    if (!command) return { ok: false, status: 400, error: 'Unknown command' };
    let result: RemoteCommandResult;
    try {
      result = await runRemoteCommand(command, this.playout);
    } catch (error) {
      console.error('☁️ Remote playout command failed:', error);
      return { ok: false, status: 500, error: 'The command failed on the server' };
    }
    if (!result.ok) return { ...result, status: 409 };
    // Done: whatever happens below must not report it as failed
    const text = describeRemoteCommand(command);
    console.log(`☁️ ${client.name}: ${text}`);
    try {
      this.actionListeners.forEach(listener => listener({ client: client.name, text }));
      this.publish();
    } catch (error) {
      console.error('☁️ Could not announce a remote command:', error);
    }
    return result;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private apply() {
    this.stopTimer();
    const settings = this.sync.getSettings();
    if (settings.enabled && settings.mode === 'server' && cloudSyncApi()?.publishPlayout) {
      this.setView(IDLE);
      this.publish();
      this.timer = setInterval(() => this.publish(), PUBLISH_MS);
      const api = cloudSyncApi();
      this.stopCommands = api?.onCommand?.((id, command, client) => {
        void this.handleCommand(command, client).then(result => api.commandResult?.(id, result));
      }) ?? null;
    } else if (this.sync.isClientReady()) {
      this.lastSuccess = 0;
      this.setView({ ...IDLE, active: true });
      void this.poll();
      this.timer = setInterval(() => void this.poll(), POLL_MS);
    } else {
      this.setView(IDLE);
    }
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.inFlight?.abort();
    this.inFlight = null;
    this.stopCommands?.();
    this.stopCommands = null;
  }

  private publish() {
    let state: RemotePlayoutState | null;
    try {
      state = { ...this.buildState(), controllable: !!this.sync.getSettings().allowRemoteControl };
    } catch (error) {
      console.error('☁️ Could not build the playout state for sync clients:', error);
      state = null;
    }
    cloudSyncApi()?.publishPlayout?.(state, this.sync.getDeviceName());
  }

  async poll(): Promise<void> {
    if (this.inFlight) {
      // Still waiting for the previous answer: only mark the view stale
      this.checkStale();
      return;
    }
    const controller = new AbortController();
    this.inFlight = controller;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const answer = await this.sync.fetchServerPlayout(controller.signal);
      if (this.inFlight !== controller) return;
      this.lastSuccess = Date.now();
      this.setView({
        active: true,
        connected: true,
        serverName: answer.serverName,
        playout: answer.playout,
        receivedAt: this.lastSuccess,
      });
    } catch (error) {
      if (this.inFlight !== controller) return;
      const message = controller.signal.aborted
        ? 'The server does not answer'
        : error instanceof Error ? error.message : 'The server cannot be reached';
      this.setView({ ...this.view, active: true, connected: Date.now() - this.lastSuccess < STALE_MS && this.lastSuccess > 0, error: message });
    } finally {
      clearTimeout(timeout);
      if (this.inFlight === controller) this.inFlight = null;
    }
  }

  private checkStale() {
    if (this.view.connected && Date.now() - this.lastSuccess >= STALE_MS) {
      this.setView({ ...this.view, connected: false, error: 'The server does not answer' });
    }
  }

  private setView(view: ServerPlayoutView) {
    this.view = view;
    this.listeners.forEach(listener => listener());
  }
}

export const serverPlayoutSync = new ServerPlayoutSync();
