import { BridgeClient, BridgeMessage, bridgeClient } from './bridgeClient';

/** Whether other computers may connect to this computer's bridge (WebSocket and /api). */
export interface BridgeAccessConfig {
  allowRemote: boolean;
  token: string;
}

/** What the bridge reports back about its actual network state. */
export interface BridgeAccessStatus {
  allowRemote: boolean;
  hasToken: boolean;
  host: string;
  port: number;
  /** Set by BRIDGE_HOST/BRIDGE_TOKEN or bridge-settings.json; the app setting is ignored. */
  pinned: boolean;
  addresses: string[];
  error?: string;
}

export const MIN_TOKEN_LENGTH = 16;

// Kept out of the main app settings on purpose: those are cloud-synced and exported in
// backups, and the token is a secret for this computer only.
const STORAGE_KEY = 'bridge-network-access';
const DEFAULT_CONFIG: BridgeAccessConfig = { allowRemote: false, token: '' };

export function generateBridgeToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** Returns an error message, or null when the config can be applied. */
export function validateBridgeAccess(config: BridgeAccessConfig): string | null {
  if (!config.allowRemote) return null;
  const token = config.token.trim();
  if (token.length < MIN_TOKEN_LENGTH) return `The token must be at least ${MIN_TOKEN_LENGTH} characters.`;
  if (!/^[\x21-\x7e]+$/.test(token)) return 'The token may only contain letters, digits and symbols (no spaces).';
  return null;
}

export class BridgeAccessService {
  private status: BridgeAccessStatus | null = null;
  private listeners = new Set<(status: BridgeAccessStatus) => void>();

  constructor(private readonly bridge: BridgeClient = bridgeClient) {
    this.bridge.subscribe(message => this.handleMessage(message));
    // The bridge starts local-only, so re-apply the setting on every (re)connect
    this.bridge.onOpen(() => this.send(this.load()));
  }

  load(): BridgeAccessConfig {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) return { ...DEFAULT_CONFIG, ...JSON.parse(stored) };
    } catch (error) {
      console.error('Failed to load bridge network access:', error);
    }
    return { ...DEFAULT_CONFIG };
  }

  /** Stores and applies the setting. Throws when it is invalid. */
  save(config: BridgeAccessConfig): void {
    const error = validateBridgeAccess(config);
    if (error) throw new Error(error);
    const clean = { allowRemote: config.allowRemote, token: config.token.trim() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    this.send(clean);
  }

  getStatus(): BridgeAccessStatus | null {
    return this.status;
  }

  onStatus(listener: (status: BridgeAccessStatus) => void): () => void {
    this.listeners.add(listener);
    if (this.status) listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private send(config: BridgeAccessConfig): void {
    // An invalid stored value (e.g. edited by hand) must never open the bridge
    const safe = validateBridgeAccess(config) ? DEFAULT_CONFIG : config;
    this.bridge.send({ type: 'bridge_access', config: safe });
  }

  private handleMessage(message: BridgeMessage): void {
    if (message.type !== 'bridge_access_status') return;
    this.status = {
      allowRemote: !!message.allowRemote,
      hasToken: !!message.hasToken,
      host: String(message.host ?? ''),
      port: Number(message.port) || 8080,
      pinned: !!message.pinned,
      addresses: Array.isArray(message.addresses) ? message.addresses.map(String) : [],
      error: message.error ? String(message.error) : undefined,
    };
    this.listeners.forEach(listener => listener(this.status!));
  }
}

export const bridgeAccessService = new BridgeAccessService();
