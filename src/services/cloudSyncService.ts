import type { RemotePlayoutState } from '@/lib/playout/remotePlayout';
import type { RemoteCommand, RemoteCommandResult } from '@/lib/playout/remoteCommands';

export interface SyncConfig {
  id: string;
  name: string;
  lastModified: number;
  data: {
    /** Fader mappings, radio software, speaker mute and monitoring (the app's main settings) */
    appSettings?: Record<string, unknown>;
    // Legacy fields from older versions; these keys were never written by the app
    faderMappings?: Record<string, unknown>;
    speakerMuteConfig?: Record<string, unknown>;
    busMeterConfig?: Record<string, unknown>;
    mainLRConfig?: Record<string, unknown>;
    silenceDetectionConfig?: Record<string, unknown>;
    colorScheme?: string;
    channelNames?: Record<number, string>;
    advancedSettings?: Record<string, unknown>;
  };
}

export interface CloudSyncSettings {
  enabled: boolean;
  mode: 'server' | 'client'; // Run as server or connect as client
  syncUrl: string; // URL to sync server (for client mode)
  serverPort: number; // Port for local server (for server mode)
  apiKey: string;
  autoSync: boolean; // Auto sync on changes
  syncInterval: number; // Minutes between syncs
  /** Server mode: clients may operate this computer's playout (off unless switched on). */
  allowRemoteControl: boolean;
}

/** A studio computer that recently talked to this sync server. */
export interface SyncClient {
  id: string;
  name: string;
  address: string;
  firstSeen: number;
  lastSeen: number;
}

export interface SyncServerStatus {
  running: boolean;
  port?: number;
  configCount?: number;
  /** Clients seen in the last few seconds. */
  clients?: SyncClient[];
  /** Why the server is not running (e.g. its port is in use). */
  error?: string;
}

/** What GET /api/playout answers: the server's playout (null until its app has published it). */
export interface ServerPlayoutResponse {
  serverName: string;
  serverTime: number;
  playout: RemotePlayoutState | null;
}

type CloudSyncElectronAPI = {
  startServer: (port: number, apiKey: string) => Promise<{ success: boolean; message: string }>;
  stopServer: () => Promise<{ success: boolean; message: string }>;
  getStatus: () => Promise<SyncServerStatus>;
  publishPlayout?: (state: RemotePlayoutState | null, serverName: string) => void;
  onCommand?: (callback: (id: number, command: unknown, client: { id: string; name: string; address: string }) => void) => () => void;
  commandResult?: (id: number, result: RemoteCommandResult & { status?: number }) => void;
};

/** The Electron side of Studio Sync; undefined in a plain browser. */
export const cloudSyncApi = (): CloudSyncElectronAPI | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as Window & { electronAPI?: { cloudSync?: CloudSyncElectronAPI } }).electronAPI?.cloudSync;

const STORAGE_KEY = 'cloud-sync-settings';
const SYNC_DATA_KEY = 'cloud-sync-data';
const BACKUP_KEY = 'cloud-sync-backup';
export const MIN_API_KEY_LENGTH = 16;

// Settings that stay on this computer: the end-user lock must not be copied to (or overwritten by) other studios.
const PRIVATE_ADVANCED_KEYS = ['password', 'passwordHash', 'passwordSalt', 'passwordProtectionEnabled'] as const;

// Every localStorage key a download can overwrite; backed up before applying.
const APP_SETTINGS_KEY = 'xair-controller-settings';
const SYNCED_STORAGE_KEYS = [
  APP_SETTINGS_KEY, 'fader-mappings', 'speaker-mute-config', 'bus-meter-config', 'main-lr-config',
  'silence-detection-config', 'color-scheme', 'channel-names', 'advancedSettings',
];

/** A random key for the sync server (hex, 32 characters). */
export const generateApiKey = (): string => {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};

const withoutPrivateSettings = (advanced: Record<string, unknown> | undefined) => {
  if (!advanced) return undefined;
  const copy = { ...advanced };
  for (const key of PRIVATE_ADVANCED_KEYS) delete copy[key];
  return copy;
};
const DEFAULT_SETTINGS: CloudSyncSettings = {
  enabled: false,
  mode: 'client',
  syncUrl: '',
  serverPort: 8081,
  apiKey: '',
  autoSync: false,
  syncInterval: 5,
  allowRemoteControl: false,
};

export class CloudSyncService {
  private settings: CloudSyncSettings;
  private syncInterval: ReturnType<typeof setTimeout> | null = null;
  private listeners: Array<(synced: boolean) => void> = [];
  private settingsListeners = new Set<(settings: CloudSyncSettings) => void>();
  /** Why the sync server did not start, until it does. */
  private serverError: string | null = null;

  constructor() {
    this.settings = this.loadSettings();
    if (this.settings.enabled && this.settings.autoSync) {
      this.startAutoSync();
    }
  }

  private loadSettings(): CloudSyncSettings {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(stored) };
      }
    } catch (error) {
      console.error('Failed to load cloud sync settings:', error);
    }
    return DEFAULT_SETTINGS;
  }

  public async saveSettings(settings: CloudSyncSettings): Promise<void> {
    if (settings.enabled && settings.apiKey.length < MIN_API_KEY_LENGTH) {
      throw new Error(`The API key must be at least ${MIN_API_KEY_LENGTH} characters`);
    }
    this.settings = settings;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

    // Handle server mode
    if (settings.enabled && settings.mode === 'server') {
      await this.startServer(settings.serverPort);
    } else {
      await this.stopServer();
    }

    // Restart auto sync if settings changed
    if (settings.enabled && settings.autoSync && settings.mode === 'client') {
      this.startAutoSync();
    } else {
      this.stopAutoSync();
    }

    this.settingsListeners.forEach(listener => listener(this.getSettings()));
    console.log('☁️ Cloud sync settings saved');
  }

  /** Called with the new settings after every save. */
  public onSettingsChange(listener: (settings: CloudSyncSettings) => void): () => void {
    this.settingsListeners.add(listener);
    return () => this.settingsListeners.delete(listener);
  }

  /** Client mode with everything needed to reach a server. */
  public isClientReady(): boolean {
    const { enabled, mode, syncUrl, apiKey } = this.settings;
    return enabled && mode === 'client' && !!syncUrl.trim() && apiKey.length >= MIN_API_KEY_LENGTH;
  }

  /** Key plus who is asking: the server lists its clients by these. */
  private requestHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...extra,
      'Authorization': `Bearer ${this.settings.apiKey}`,
      'X-Device-Id': this.getDeviceId(),
      // Header values must be plain ASCII; the server decodes this
      'X-Device-Name': encodeURIComponent(this.getDeviceName()),
    };
  }

  private serverUrl(path: string): string {
    return `${this.settings.syncUrl.trim().replace(/\/+$/, '')}${path}`;
  }

  /** Asks the server to do something with its playout; resolves with what it answered. */
  public async sendPlayoutCommand(command: RemoteCommand): Promise<RemoteCommandResult> {
    if (!this.isClientReady()) return { ok: false, error: 'Studio Sync is not set up as a client' };
    try {
      const response = await fetch(this.serverUrl('/api/playout/command'), {
        method: 'POST',
        headers: this.requestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ command }),
      });
      if (response.status === 404) return { ok: false, error: 'The server runs an older version without remote control' };
      const body = await response.json().catch(() => null) as RemoteCommandResult | null;
      if (response.ok && body?.ok) return { ok: true };
      return { ok: false, error: body?.error || `Server answered ${response.status}` };
    } catch {
      return { ok: false, error: 'The server cannot be reached' };
    }
  }

  /** The server's playout right now; also tells the server this client is connected. */
  public async fetchServerPlayout(signal?: AbortSignal): Promise<ServerPlayoutResponse> {
    if (!this.isClientReady()) throw new Error('Studio Sync is not set up as a client');
    const response = await fetch(this.serverUrl('/api/playout'), {
      method: 'GET',
      headers: this.requestHeaders(),
      cache: 'no-store',
      signal,
    });
    if (response.status === 401) throw new Error('The server refused the API key');
    if (response.status === 404) throw new Error('The server runs an older version without playout sharing');
    if (!response.ok) throw new Error(`Server answered ${response.status} ${response.statusText}`);
    const body = await response.json() as ServerPlayoutResponse;
    if (!body || typeof body !== 'object' || typeof body.serverTime !== 'number') {
      throw new Error('Server returned an invalid answer');
    }
    return { serverName: typeof body.serverName === 'string' ? body.serverName : '', serverTime: body.serverTime, playout: body.playout ?? null };
  }

  private async startServer(port: number): Promise<void> {
    const api = cloudSyncApi();
    if (!api) {
      console.warn('☁️ Electron API not available - server mode requires desktop app');
      return;
    }

    try {
      const result = await api.startServer(port, this.settings.apiKey);
      // "Already running" is no error
      this.serverError = result.success || /already running/i.test(result.message) ? null : result.message;
      if (result.success) {
        console.log(`☁️ ${result.message}`);
      } else {
        console.error(`☁️ Failed to start server: ${result.message}`);
      }
    } catch (error) {
      this.serverError = error instanceof Error ? error.message : String(error);
      console.error('☁️ Error starting server:', error);
    }
  }

  private async stopServer(): Promise<void> {
    const api = cloudSyncApi();
    if (!api) {
      return;
    }

    try {
      const result = await api.stopServer();
      if (result.success) {
        console.log(`☁️ ${result.message}`);
      }
    } catch (error) {
      console.error('☁️ Error stopping server:', error);
    }
  }

  public async getServerStatus(): Promise<SyncServerStatus> {
    const api = cloudSyncApi();
    if (!api) {
      return { running: false };
    }

    try {
      const status = await api.getStatus();
      return status.running || !this.serverError ? status : { ...status, error: this.serverError };
    } catch (error) {
      console.error('☁️ Error getting server status:', error);
      return { running: false };
    }
  }

  public getSettings(): CloudSyncSettings {
    return { ...this.settings };
  }

  private startAutoSync(): void {
    this.stopAutoSync();
    
    if (!this.settings.enabled || !this.settings.autoSync) return;

    const intervalMs = this.settings.syncInterval * 60 * 1000;
    this.syncInterval = setInterval(() => {
      this.syncToCloud();
    }, intervalMs);

    console.log(`☁️ Auto sync started (every ${this.settings.syncInterval} minutes)`);
  }

  private stopAutoSync(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
      console.log('☁️ Auto sync stopped');
    }
  }

  public async syncToCloud(): Promise<boolean> {
    if (!this.settings.enabled) {
      console.warn('☁️ Cloud sync not enabled');
      return false;
    }

    if (this.settings.mode === 'server') {
      console.warn('☁️ Server mode does not upload - clients upload to this server');
      return false;
    }

    if (!this.settings.syncUrl) {
      console.warn('☁️ Cloud sync URL not configured');
      return false;
    }

    try {
      // Gather all config data
      const syncData: SyncConfig = {
        id: this.getDeviceId(),
        name: this.getDeviceName(),
        lastModified: Date.now(),
        data: this.gatherConfigData(),
      };

      // Upload to sync server
      const response = await fetch(`${this.settings.syncUrl}/api/configs`, {
        method: 'POST',
        headers: this.requestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(syncData),
      });

      if (!response.ok) {
        throw new Error(`Sync failed: ${response.statusText}`);
      }

      console.log('☁️ Synced to cloud successfully');
      this.notifyListeners(true);
      return true;
    } catch (error) {
      console.error('☁️ Failed to sync to cloud:', error);
      this.notifyListeners(false);
      return false;
    }
  }

  public async syncFromCloud(configId?: string): Promise<boolean> {
    if (!this.settings.enabled) {
      console.warn('☁️ Cloud sync not enabled');
      return false;
    }

    if (this.settings.mode === 'server') {
      console.warn('☁️ Server mode cannot download - it serves configs to clients');
      return false;
    }

    if (!this.settings.syncUrl) {
      console.warn('☁️ Cloud sync URL not configured');
      return false;
    }

    try {
      // Fetch from sync server
      const url = configId 
        ? `${this.settings.syncUrl}/api/configs/${configId}`
        : `${this.settings.syncUrl}/api/configs/latest`;
      
      const response = await fetch(url, {
        method: 'GET',
        headers: this.requestHeaders(),
      });

      if (!response.ok) {
        throw new Error(`Sync failed: ${response.statusText}`);
      }

      const syncData = await response.json() as SyncConfig;
      if (!syncData?.data || typeof syncData.data !== 'object') {
        throw new Error('Server returned an invalid configuration');
      }

      // Keep a copy of what is about to be replaced, then apply
      this.writeBackup(syncData.name);
      this.applyConfigData(syncData.data);
      
      console.log('☁️ Synced from cloud successfully');
      this.notifyListeners(true);
      return true;
    } catch (error) {
      console.error('☁️ Failed to sync from cloud:', error);
      this.notifyListeners(false);
      return false;
    }
  }

  public async listAvailableConfigs(): Promise<SyncConfig[]> {
    if (!this.settings.enabled) return [];

    if (this.settings.mode === 'server') {
      console.warn('☁️ Server mode does not list remote configs');
      return [];
    }

    if (!this.settings.syncUrl) {
      return [];
    }

    try {
      const response = await fetch(`${this.settings.syncUrl}/api/configs`, {
        method: 'GET',
        headers: this.requestHeaders(),
      });

      if (!response.ok) {
        throw new Error(`Failed to list configs: ${response.statusText}`);
      }

      const configs = await response.json();
      // Filter out our own device
      const deviceId = this.getDeviceId();
      return configs.filter((config: SyncConfig) => config.id !== deviceId);
    } catch (error) {
      console.error('☁️ Failed to list configs:', error);
      return [];
    }
  }

  private gatherConfigData(): SyncConfig['data'] {
    // Stored as a plain string (not JSON) by colorSchemeService
    const colorScheme = localStorage.getItem('color-scheme');
    const channelNames = this.loadFromLocalStorage('channel-names');
    
    return {
      appSettings: this.loadFromLocalStorage(APP_SETTINGS_KEY),
      faderMappings: this.loadFromLocalStorage('fader-mappings'),
      speakerMuteConfig: this.loadFromLocalStorage('speaker-mute-config'),
      busMeterConfig: this.loadFromLocalStorage('bus-meter-config'),
      mainLRConfig: this.loadFromLocalStorage('main-lr-config'),
      silenceDetectionConfig: this.loadFromLocalStorage('silence-detection-config'),
      colorScheme: typeof colorScheme === 'string' ? colorScheme : undefined,
      channelNames: channelNames as Record<number, string> | undefined,
      advancedSettings: withoutPrivateSettings(this.loadFromLocalStorage('advancedSettings')),
    };
  }

  private applyConfigData(data: SyncConfig['data']): void {
    if (data.appSettings && typeof data.appSettings === 'object') {
      localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(data.appSettings));
    }
    if (data.faderMappings) {
      localStorage.setItem('fader-mappings', JSON.stringify(data.faderMappings));
    }
    if (data.speakerMuteConfig) {
      localStorage.setItem('speaker-mute-config', JSON.stringify(data.speakerMuteConfig));
    }
    if (data.busMeterConfig) {
      localStorage.setItem('bus-meter-config', JSON.stringify(data.busMeterConfig));
    }
    if (data.mainLRConfig) {
      localStorage.setItem('main-lr-config', JSON.stringify(data.mainLRConfig));
    }
    if (data.silenceDetectionConfig) {
      localStorage.setItem('silence-detection-config', JSON.stringify(data.silenceDetectionConfig));
    }
    if (data.colorScheme) {
      localStorage.setItem('color-scheme', data.colorScheme);
    }
    if (data.channelNames) {
      localStorage.setItem('channel-names', JSON.stringify(data.channelNames));
    }
    if (data.advancedSettings) {
      // Keep this computer's own end-user lock, whatever the other computer had
      const local = this.loadFromLocalStorage('advancedSettings') ?? {};
      const merged: Record<string, unknown> = { ...withoutPrivateSettings(data.advancedSettings) };
      for (const key of PRIVATE_ADVANCED_KEYS) {
        if (key in local) merged[key] = local[key];
      }
      localStorage.setItem('advancedSettings', JSON.stringify(merged));
    }

    // Trigger page reload to apply changes
    console.log('☁️ Applied synced configuration');
  }

  private writeBackup(sourceName: string) {
    const values = Object.fromEntries(SYNCED_STORAGE_KEYS.map(key => [key, localStorage.getItem(key)]));
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ date: new Date().toISOString(), sourceName, values }));
  }

  /** Date and source of the configuration that the last download replaced, if any. */
  public getBackupInfo(): { date: string; sourceName: string } | null {
    try {
      const backup = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null');
      return backup ? { date: backup.date, sourceName: backup.sourceName } : null;
    } catch {
      return null;
    }
  }

  /** Puts back the settings from before the last download. */
  public restoreBackup(): void {
    const backup = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null') as { values: Record<string, string | null> } | null;
    if (!backup) throw new Error('No backup available');
    for (const key of SYNCED_STORAGE_KEYS) {
      const value = backup.values[key];
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }

  private loadFromLocalStorage(key?: string): Record<string, unknown> | undefined {
    try {
      const stored = localStorage.getItem(key || SYNC_DATA_KEY);
      return stored ? JSON.parse(stored) as Record<string, unknown> : (key ? undefined : {});
    } catch (_error) {
      return key ? undefined : {};
    }
  }

  private getDeviceId(): string {
    let deviceId = localStorage.getItem('device-id');
    if (!deviceId) {
      deviceId = `device-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      localStorage.setItem('device-id', deviceId);
    }
    return deviceId;
  }

  public getDeviceName(): string {
    return localStorage.getItem('device-name') || `Studio Computer ${this.getDeviceId().substr(-4)}`;
  }

  public setDeviceName(name: string): void {
    localStorage.setItem('device-name', name);
  }

  public onSync(callback: (synced: boolean) => void): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter(cb => cb !== callback);
    };
  }

  private notifyListeners(synced: boolean): void {
    this.listeners.forEach(callback => callback(synced));
  }
}

export const cloudSyncService = new CloudSyncService();
