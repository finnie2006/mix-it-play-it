import { localBridgePort } from '@/lib/bridgePort';

/**
 * The app's single WebSocket connection to the bridge server.
 *
 * Every service and component used to open its own socket (each with its own
 * reconnect loop). They now share this one: subscribe to messages, send, and
 * get notified whenever the connection (re)opens to re-send their requests.
 */

// Messages are untyped JSON from the bridge; consumers narrow them by `type`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BridgeMessage = { type: string; [key: string]: any };

type MessageListener = (message: BridgeMessage) => void;
type StatusListener = (open: boolean) => void;

const DEFAULT_HOST = 'localhost';
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 10000;

export class BridgeClient {
  private ws: WebSocket | null = null;
  private host = DEFAULT_HOST;
  private port = localBridgePort();
  private token = '';
  /** Extra query parameters, e.g. view=dashboard for the view-only browser dashboard. */
  private params: Record<string, string> = {};
  private started = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = RECONNECT_MIN_MS;
  private messageListeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();
  private openListeners = new Set<() => void>();

  constructor(private readonly createSocket: (url: string) => WebSocket = url => new WebSocket(url)) {}

  get url(): string {
    const entries = Object.entries({ ...(this.token ? { token: this.token } : {}), ...this.params });
    const query = entries.length ? `/?${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}` : '';
    return `ws://${this.host}:${this.port}${query}`;
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Points the client at another bridge; reconnects if the address changed. */
  configure(options: { host?: string; port?: number; token?: string; params?: Record<string, string> }): void {
    const next = {
      host: options.host?.trim() || this.host,
      port: options.port ?? this.port,
      token: options.token ?? this.token,
      params: options.params ?? this.params,
    };
    const changed = next.host !== this.host || next.port !== this.port || next.token !== this.token ||
      JSON.stringify(next.params) !== JSON.stringify(this.params);
    Object.assign(this, next);
    if (changed && this.started) {
      this.dropSocket();
      this.open();
    }
  }

  /** Starts connecting (idempotent). Reconnects automatically until stop(). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.open();
  }

  stop(): void {
    this.started = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.dropSocket();
  }

  /** Sends a message; returns false (and drops it) when the bridge is not connected. */
  send(message: BridgeMessage): boolean {
    if (!this.isOpen) return false;
    this.ws!.send(JSON.stringify(message));
    return true;
  }

  /** Resolves once the connection is open (starting it if needed), or rejects after the timeout. */
  waitForOpen(timeoutMs = 5000): Promise<void> {
    this.start();
    if (this.isOpen) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new Error('Bridge not connected'));
      }, timeoutMs);
      const unsubscribe = this.onOpen(() => {
        clearTimeout(timer);
        unsubscribe();
        resolve();
      }, { immediate: false });
    });
  }

  /**
   * Sends a request and resolves with the first message accepted by `match`.
   * `match` may throw to reject (e.g. on an error reply).
   */
  async request<T extends BridgeMessage = BridgeMessage>(
    message: BridgeMessage,
    match: (reply: BridgeMessage) => boolean,
    timeoutMs = 5000,
  ): Promise<T> {
    await this.waitForOpen(timeoutMs);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new Error(`No reply from bridge for "${message.type}"`));
      }, timeoutMs);
      const unsubscribe = this.subscribe(reply => {
        try {
          if (!match(reply)) return;
          clearTimeout(timer);
          unsubscribe();
          resolve(reply as T);
        } catch (error) {
          clearTimeout(timer);
          unsubscribe();
          reject(error);
        }
      });
      if (!this.send(message)) {
        clearTimeout(timer);
        unsubscribe();
        reject(new Error('Bridge not connected'));
      }
    });
  }

  subscribe(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  /** Called on every (re)connect; also immediately when already open (unless immediate: false). */
  onOpen(listener: () => void, { immediate = true } = {}): () => void {
    this.openListeners.add(listener);
    if (immediate && this.isOpen) listener();
    return () => this.openListeners.delete(listener);
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.isOpen);
    return () => this.statusListeners.delete(listener);
  }

  private open(): void {
    if (!this.started || this.ws) return;
    let socket: WebSocket;
    try {
      socket = this.createSocket(this.url);
    } catch (error) {
      console.error('🌉 Could not create bridge connection:', error);
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.onopen = () => {
      this.reconnectDelay = RECONNECT_MIN_MS;
      this.statusListeners.forEach(l => l(true));
      this.openListeners.forEach(l => l());
    };
    socket.onmessage = event => {
      let message: BridgeMessage;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message || typeof message.type !== 'string') return;
      this.messageListeners.forEach(listener => {
        try {
          listener(message);
        } catch (error) {
          console.error('🌉 Bridge message handler failed:', error);
        }
      });
    };
    socket.onclose = () => {
      if (this.ws !== socket) return; // replaced by configure()
      this.ws = null;
      this.statusListeners.forEach(l => l(false));
      this.scheduleReconnect();
    };
    socket.onerror = () => {
      // onclose follows and handles the reconnect
    };
  }

  private dropSocket(): void {
    const socket = this.ws;
    this.ws = null;
    if (!socket) return;
    const wasOpen = socket.readyState === WebSocket.OPEN;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close();
    if (wasOpen) this.statusListeners.forEach(l => l(false));
  }

  private scheduleReconnect(): void {
    if (!this.started || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(RECONNECT_MAX_MS, this.reconnectDelay * 2);
  }
}

export const bridgeClient = new BridgeClient();
