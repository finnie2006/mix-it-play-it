export interface ChannelName {
  channel: number;
  name: string;
  color?: number; // Optional color coding (0-15 OSC values)
}

import { bridgeClient } from './bridgeClient';

const STORAGE_KEY = 'channel-names';

export class ChannelNamingService {
  private channelNames: Map<number, ChannelName> = new Map();
  private listeners: Array<(names: Map<number, ChannelName>) => void> = [];

  constructor() {
    this.loadChannelNames();
  }

  private loadChannelNames(): void {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const data: ChannelName[] = JSON.parse(stored);
        this.channelNames = new Map(data.map(ch => [ch.channel, ch]));
        console.log(`🏷️ Loaded ${data.length} channel names`);
      }
    } catch (error) {
      console.error('Failed to load channel names:', error);
    }
  }

  private saveChannelNames(): void {
    try {
      const data = Array.from(this.channelNames.values());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      this.notifyListeners();
    } catch (error) {
      console.error('Failed to save channel names:', error);
    }
  }

  public setChannelName(channel: number, name: string, color?: number): void {
    this.channelNames.set(channel, { channel, name, color });
    this.saveChannelNames();
    
    // Send to mixer via WebSocket
    this.sendToMixer(channel, name);
    
    // Send color to mixer if specified
    if (color !== undefined) {
      this.sendColorToMixer(channel, color);
    }
    
    console.log(`🏷️ Set channel ${channel} name: "${name}"${color !== undefined ? ` with color ${color}` : ''}`);
  }

  public getChannelName(channel: number): string {
    return this.channelNames.get(channel)?.name || `Ch ${channel}`;
  }

  public getChannelColor(channel: number): number | undefined {
    return this.channelNames.get(channel)?.color;
  }

  public getAllChannelNames(): Map<number, ChannelName> {
    return new Map(this.channelNames);
  }

  public clearChannelName(channel: number): void {
    this.channelNames.delete(channel);
    this.saveChannelNames();
    
    // Reset to default on mixer
    this.sendToMixer(channel, `Ch ${channel}`);
    
    console.log(`🏷️ Cleared channel ${channel} name`);
  }

  public clearAllChannelNames(): void {
    this.channelNames.clear();
    this.saveChannelNames();
    console.log('🏷️ Cleared all channel names');
  }

  /** Starts listening for name replies from the mixer on the shared bridge connection. */
  public connectToMixer(): () => void {
    bridgeClient.start();
    // Deliberately no push here: connecting must never silently overwrite the names
    // on the mixer. Names are pulled from the mixer instead (syncFromMixer), and only
    // written when the user edits, clears or imports them.
    return bridgeClient.subscribe(message => this.handleMixerResponse(message));
  }

  /** Re-reads names from storage after another part of the app (e.g. the setup wizard) changed them. */
  public reloadFromStorage(): void {
    this.channelNames.clear();
    this.loadChannelNames();
    this.notifyListeners();
  }

  private sendToMixer(channel: number, name: string): void {
    // X-Air OSC command to set channel name
    // Format: /ch/XX/config/name "name"
    const paddedChannel = String(channel).padStart(2, '0');
    const command = {
      type: 'set-channel-name',
      channel: channel,
      name: name,
      oscCommand: `/ch/${paddedChannel}/config/name`,
      value: name,
    };

    if (bridgeClient.send(command)) {
      console.log(`🏷️ Sent channel ${channel} name to mixer: "${name}"`);
    } else {
      console.warn('🏷️ Cannot reach the mixer: bridge not connected');
    }
  }

  private sendColorToMixer(channel: number, color: number): void {
    // X-Air OSC command to set channel color
    // Format: /ch/XX/config/color with integer value 0-15
    const paddedChannel = String(channel).padStart(2, '0');
    const command = {
      type: 'osc',
      address: `/ch/${paddedChannel}/config/color`,
      args: [{ type: 'i', value: color }],
    };

    if (bridgeClient.send(command)) {
      console.log(`🎨 Sent channel ${channel} color to mixer: ${color}`);
    } else {
      console.warn('🏷️ Cannot reach the mixer: bridge not connected');
    }
  }

  private syncAllToMixer(): void {
    this.channelNames.forEach((channelName) => {
      this.sendToMixer(channelName.channel, channelName.name);
    });

    console.log(`🏷️ Synced ${this.channelNames.size} channel names to mixer`);
  }

  public async syncFromMixer(): Promise<void> {
    // Request channel names from mixer
    const command = {
      type: 'get-channel-names',
      oscCommand: 'get-all-channel-names',
    };

    if (bridgeClient.send(command)) {
      console.log('🏷️ Requested channel names from mixer');
    } else {
      console.warn('🏷️ Cannot reach the mixer: bridge not connected');
    }
  }

  public handleMixerResponse(data: { type: string; channel?: number; name?: string; channels?: Array<{ channel: number; name: string }> }): void {
    if (data.type === 'channel-name' && data.channel && data.name !== undefined) {
      // Update local storage with mixer's channel name
      const existingColor = this.channelNames.get(data.channel)?.color;
      this.channelNames.set(data.channel, {
        channel: data.channel,
        name: data.name,
        color: existingColor, // Preserve color
      });
      this.saveChannelNames();
      console.log(`🏷️ Received channel ${data.channel} name from mixer: "${data.name}"`);
    } else if (data.type === 'all-channel-names') {
      // Bulk update from mixer
      const channels = data.channels ?? [];
      channels.forEach((ch: { channel: number; name: string }) => {
        const existingColor = this.channelNames.get(ch.channel)?.color;
        this.channelNames.set(ch.channel, {
          channel: ch.channel,
          name: ch.name,
          color: existingColor,
        });
      });
      this.saveChannelNames();
      console.log(`🏷️ Received ${channels.length} channel names from mixer`);
    }
  }

  public onChange(callback: (names: Map<number, ChannelName>) => void): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter(cb => cb !== callback);
    };
  }

  private notifyListeners(): void {
    this.listeners.forEach(callback => callback(this.getAllChannelNames()));
  }

  // Bulk operations
  public importChannelNames(names: ChannelName[]): void {
    names.forEach(ch => {
      this.channelNames.set(ch.channel, ch);
    });
    this.saveChannelNames();
    this.syncAllToMixer();
    console.log(`🏷️ Imported ${names.length} channel names`);
  }

  public exportChannelNames(): ChannelName[] {
    return Array.from(this.channelNames.values());
  }
}

export const channelNamingService = new ChannelNamingService();
