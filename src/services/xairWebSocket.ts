import { IntegratedOSCBridge } from './integratedBridge';
import { localBridgePort } from '@/lib/bridgePort';

export interface XAirMessage {
  type: 'osc' | 'status' | 'subscribe' | 'mixer_status';
  address?: string;
  args?: Array<string | number | boolean | { value: string | number | boolean }>;
  connected?: boolean;
  mixerIP?: string;
  mixerPort?: number;
  timestamp?: number;
  message?: string;
}

export interface FaderData {
  channel: number;
  value: number;
  timestamp: number;
}

export interface MuteData {
  channel: number;
  muted: boolean;
  timestamp: number;
}

export interface OSCBridgeConfig {
  bridgeHost: string;
  bridgePort: number;
  mixerIP: string;
  mixerPort: number;
}

export class XAirWebSocket {
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 2000;
  private isConnecting = false;
  private subscribers: Set<(data: FaderData) => void> = new Set();
  private muteSubscribers: Set<(data: MuteData) => void> = new Set();
  private channelNameSubscribers: Set<(channel: number, name: string) => void> = new Set();
  private statusSubscribers: Set<(connected: boolean) => void> = new Set();
  private mixerStatusSubscribers: Set<(validated: boolean, message: string) => void> = new Set();
  private maxChannels: number;
  private integratedBridge: IntegratedOSCBridge | null = null;
  private isConnectedState = false;
  private bridgeConfig: { host: string; port: number } = { host: 'localhost', port: localBridgePort() };
  private lastFaderLog: Record<number, number> = {};

  constructor(
    private ip: string,
    private port: number = 10024,
    private model: 'X-Air 16' | 'X-Air 18' = 'X-Air 18'
  ) {
    this.maxChannels = model === 'X-Air 16' ? 12 : 16;
    console.log(`🎛️ Initializing ${model} mixer connection to ${ip}:${port}`);
  }

  setBridgeConfig(config: OSCBridgeConfig) {
    this.bridgeConfig = { host: config.bridgeHost, port: config.bridgePort };

    // If we have an active bridge and the mixer IP changed, update it
    if (this.integratedBridge && this.ip !== config.mixerIP) {
      console.log(`🔄 Mixer IP changed from ${this.ip} to ${config.mixerIP}`);
      this.ip = config.mixerIP;
      this.port = config.mixerPort;
      this.integratedBridge.updateMixerIP(this.ip);
    }

    console.log(`🌉 OSC Bridge configured: ${config.bridgeHost}:${config.bridgePort} -> ${config.mixerIP}:${config.mixerPort}`);
  }

  async connect(): Promise<boolean> {
    if (this.isConnecting) {
      console.log('⏳ Connection already in progress, waiting...');
      return Promise.resolve(false);
    }

    if (this.isConnectedState && this.integratedBridge?.isActive()) {
      console.log('✅ Already connected to mixer');
      return Promise.resolve(true);
    }

    this.isConnecting = true;

    return new Promise((resolve) => {
      (async () => {
        try {
          console.log('🔧 Starting OSC bridge connection...');
          
          // Clean up existing bridge if it exists
          if (this.integratedBridge) {
            console.log('🧹 Cleaning up existing bridge before reconnecting...');
            this.integratedBridge.stop();
            this.integratedBridge = null;
          }
          
          this.integratedBridge = new IntegratedOSCBridge(
            this.ip,
            this.port,
            this.bridgeConfig.host,
            this.bridgeConfig.port
          );

          // Set up message handler
          this.integratedBridge.onMessage((message) => {
            this.handleBridgeMessage(message);
          });

          // Set up mixer status handler
          this.integratedBridge.onMixerStatus((validated, message) => {
            console.log(`🎛️ Mixer validation status: ${validated ? 'Valid' : 'Invalid'} - ${message}`);
            this.notifyMixerStatusSubscribers(validated, message);
          });

          const bridgeStarted = await this.integratedBridge.start();

          if (bridgeStarted) {
            console.log('✅ OSC bridge connected successfully');
            this.isConnecting = false;
            this.isConnectedState = true;
            this.reconnectAttempts = 0;
            this.notifyStatusSubscribers(true);
            this.subscribeFaderUpdates();
            resolve(true);
          } else {
            throw new Error('Failed to connect to OSC bridge server');
          }

        } catch (error) {
          console.error('❌ Failed to connect to OSC bridge:', error);
          console.error(`Make sure the bridge server is running on ws://localhost:${localBridgePort()}`);
          this.isConnecting = false;
          this.isConnectedState = false;
          this.notifyStatusSubscribers(false);
          resolve(false);
        }
      })();
    });
  }

  private handleBridgeMessage(message: XAirMessage) {
    if (message.type === 'status') {
      // Only log status changes, not regular status updates
      return;
    }

    if (message.type === 'osc' && message.address) {
      // Handle channel name updates
      if (message.address.includes('/config/name')) {
        const channelMatch = message.address.match(/\/ch\/(\d+)\/config\/name$/);
        if (channelMatch && message.args && message.args.length > 0) {
          const channel = parseInt(channelMatch[1]);
          let name = message.args[0];

          // Handle different argument formats
          if (typeof name === 'object' && name.value !== undefined) {
            name = name.value;
          }

          if (typeof name === 'string' && name.trim()) {
            // Simply remove everything after underscore (_)
            let cleanName = name.trim();
            
            if (cleanName.includes('_')) {
              cleanName = cleanName.split('_')[0].trim();
            }
            
            if (cleanName) {
              this.notifyChannelNameSubscribers(channel, cleanName);
            }
          }
        }
      }

      // Handle fader updates - improved parsing
      if (message.address.includes('/mix/fader')) {
        const channelMatch = message.address.match(/\/ch\/(\d+)\/mix\/fader$/);
        if (channelMatch && message.args && message.args.length > 0) {
          const channel = parseInt(channelMatch[1]);

          // Get the raw fader value (0.0 to 1.0)
          let rawValue = message.args[0];

          // Handle different argument formats
          if (typeof rawValue === 'object' && rawValue.value !== undefined) {
            rawValue = rawValue.value;
          }

          // Ensure we have a valid number
          if (typeof rawValue !== 'number' || isNaN(rawValue)) {
            console.warn(`Invalid fader value for channel ${channel}:`, rawValue);
            return;
          }

          // Convert 0-1 to 0-100 and ensure it's within bounds
          const value = Math.max(0, Math.min(100, rawValue * 100));

          const faderData: FaderData = {
            channel,
            value,
            timestamp: message.timestamp || Date.now()
          };

          // Only log significant fader changes (reduce console spam)
          const lastValue = this.lastFaderLog[channel] || 0;
          const significantChange = Math.abs(value - lastValue) >= 5; // Log every 5% change

          if (significantChange) {
            console.log(`🎚️ Fader ${channel}: ${value.toFixed(1)}%`);
            this.lastFaderLog[channel] = value;
          }

          this.notifySubscribers(faderData);
        }
      }

      // Handle mute updates
      if (message.address.includes('/mix/on')) {
        const channelMatch = message.address.match(/\/ch\/(\d+)\/mix\/on$/);
        if (channelMatch && message.args && message.args.length > 0) {
          const channel = parseInt(channelMatch[1]);

          // Get the mute value (1 = unmuted, 0 = muted)
          let rawValue = message.args[0];

          // Handle different argument formats
          if (typeof rawValue === 'object' && rawValue.value !== undefined) {
            rawValue = rawValue.value;
          }

          // Ensure we have a valid number/boolean
          if (typeof rawValue !== 'number' && typeof rawValue !== 'boolean') {
            console.warn(`Invalid mute value for channel ${channel}:`, rawValue);
            return;
          }

          // Convert to boolean (1 = unmuted/false, 0 = muted/true)
          const muted = rawValue === 0 || rawValue === false;

          const muteData: MuteData = {
            channel,
            muted,
            timestamp: message.timestamp || Date.now()
          };

          console.log(`🔇 Channel ${channel}: ${muted ? 'MUTED' : 'UNMUTED'}`);
          this.notifyMuteSubscribers(muteData);
        }
      }
    }
  }

  private subscribeFaderUpdates() {
    if (!this.integratedBridge?.isActive()) return;

    console.log(`🎚️ Subscribing to ${this.maxChannels} fader channels and mute states`);

    // Subscribe to channel faders and mute states
    for (let i = 1; i <= this.maxChannels; i++) {
      const channel = i.toString().padStart(2, '0');
      const faderAddress = `/ch/${channel}/mix/fader`;
      const muteAddress = `/ch/${channel}/mix/on`;
      this.integratedBridge.subscribe(faderAddress);
      this.integratedBridge.subscribe(muteAddress);
    }
  }

  /** Ask the mixer again where every fader and mute switch is (answers come as normal updates). */
  requestFaderStates() {
    this.subscribeFaderUpdates();
  }

  sendCommand(address: string, args: Array<string | number | boolean> = []) {
    if (this.integratedBridge?.isActive()) {
      return this.integratedBridge.sendOSCMessage(address, args);
    }

    console.warn('⚠️ Bridge not connected, cannot send command');
    return false;
  }

  validateMixer() {
    if (this.integratedBridge?.isActive()) {
      this.integratedBridge.validateMixer();
    }
  }

  onFaderUpdate(callback: (data: FaderData) => void) {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  onMuteUpdate(callback: (data: MuteData) => void) {
    this.muteSubscribers.add(callback);
    return () => this.muteSubscribers.delete(callback);
  }

  onStatusChange(callback: (connected: boolean) => void) {
    this.statusSubscribers.add(callback);
    return () => this.statusSubscribers.delete(callback);
  }

  onMixerStatus(callback: (validated: boolean, message: string) => void) {
    this.mixerStatusSubscribers.add(callback);
    return () => this.mixerStatusSubscribers.delete(callback);
  }

  private notifySubscribers(data: FaderData) {
    this.subscribers.forEach(callback => callback(data));
  }

  private notifyMuteSubscribers(data: MuteData) {
    this.muteSubscribers.forEach(callback => callback(data));
  }

  private notifyChannelNameSubscribers(channel: number, name: string) {
    this.channelNameSubscribers.forEach(callback => callback(channel, name));
  }

  private notifyStatusSubscribers(connected: boolean) {
    this.statusSubscribers.forEach(callback => callback(connected));
  }

  private notifyMixerStatusSubscribers(validated: boolean, message: string) {
    this.mixerStatusSubscribers.forEach(callback => callback(validated, message));
  }

  disconnect() {
    console.log('🔌 Disconnecting from mixer and cleaning up...');

    // Reset connecting state
    this.isConnecting = false;

    // Stop and clean up the integrated bridge
    if (this.integratedBridge) {
      this.integratedBridge.stop();
      this.integratedBridge = null;
    }

    // Reset connection state
    this.isConnectedState = false;
    this.reconnectAttempts = 0;

    // Reset fader log state
    this.lastFaderLog = {};

    // Notify all status subscribers that we're disconnected
    this.notifyStatusSubscribers(false);
    
    // Reset mixer validation status
    this.notifyMixerStatusSubscribers(false, 'Disconnected');

    console.log('✅ Mixer disconnect completed');
  }

  isConnected(): boolean {
    return this.isConnectedState && (this.integratedBridge?.isActive() || false);
  }

  isMixerValidated(): boolean {
    return this.integratedBridge?.isMixerValidated() || false;
  }

  // NEW: Request channel names from mixer
  async requestChannelNames(): Promise<void> {
    if (!this.integratedBridge?.isActive()) {
      return;
    }

    // Subscribe to channel name updates and request current values
    for (let channel = 1; channel <= this.maxChannels; channel++) {
      const paddedChannel = channel.toString().padStart(2, '0');
      const nameAddress = `/ch/${paddedChannel}/config/name`;
      
      try {
        this.integratedBridge.subscribe(nameAddress);
        this.integratedBridge.sendOSCMessage(nameAddress, []);
      } catch (error) {
        console.warn(`Failed to setup channel name for channel ${channel}:`, error);
      }
    }
  }

  // NEW: Subscribe to channel name updates
  onChannelNameUpdate(callback: (channel: number, name: string) => void): () => void {
    this.channelNameSubscribers.add(callback);
    return () => this.channelNameSubscribers.delete(callback);
  }
}
