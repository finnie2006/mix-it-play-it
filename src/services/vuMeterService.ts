import { BridgeClient, BridgeMessage, bridgeClient } from './bridgeClient';

export interface VUMeterData {
  channels: number[];
  buses: number[]; // 6 bus meters from /meters/1
  timestamp: number;
}

export interface FirmwareVersionData {
  version: string;
  timestamp: number;
}

export interface FaderMapping {
  channel: number;
  description: string;
  enabled: boolean;
  isStereo?: boolean;
  threshold?: number;
  command?: string;
}

export class VUMeterService {
  private subscribers: Set<(data: VUMeterData) => void> = new Set();
  private mappingSubscribers: Set<(mappings: FaderMapping[]) => void> = new Set();
  private firmwareVersion: string | null = null;
  private firmwareSubscribers: Set<(fw: FirmwareVersionData) => void> = new Set();
  private cleanup: Array<() => void> = [];

  constructor(private readonly bridge: BridgeClient = bridgeClient) {}

  /** Subscribes to meters on the shared bridge connection (re-subscribes after reconnects). */
  async connect(): Promise<boolean> {
    if (this.cleanup.length === 0) {
      this.cleanup.push(
        this.bridge.subscribe(message => this.handleMessage(message)),
        this.bridge.onOpen(() => {
          this.bridge.send({ type: 'subscribe_meters' });
          this.bridge.send({ type: 'get_fader_mappings' });
        }),
      );
    }
    try {
      await this.bridge.waitForOpen();
      return true;
    } catch {
      return false;
    }
  }

  private handleMessage(message: BridgeMessage) {
    if (message.type === 'vu_meters' && message.data) {
      this.notifySubscribers(message.data);
    } else if (message.type === 'fader_mappings' && message.mappings) {
      this.notifyMappingSubscribers(message.mappings);
    } else if (message.type === 'firmware_version' && message.version) {
      this.firmwareVersion = message.version;
      this.notifyFirmwareSubscribers({
        version: message.version,
        timestamp: message.timestamp || Date.now()
      });
    }
  }

  onMeterUpdate(callback: (data: VUMeterData) => void) {
    this.subscribers.add(callback);
    // Return cleanup function
    return () => this.subscribers.delete(callback);
  }

  private notifySubscribers(data: VUMeterData) {
    this.subscribers.forEach(callback => callback(data));
  }

  onMappingUpdate(callback: (mappings: FaderMapping[]) => void) {
    this.mappingSubscribers.add(callback);
    // Return cleanup function
    return () => this.mappingSubscribers.delete(callback);
  }

  private notifyMappingSubscribers(mappings: FaderMapping[]) {
    this.mappingSubscribers.forEach(callback => callback(mappings));
  }

  onFirmwareVersion(callback: (fw: FirmwareVersionData) => void) {
    this.firmwareSubscribers.add(callback);
    // If already available, call immediately
    if (this.firmwareVersion) {
      callback({ version: this.firmwareVersion, timestamp: Date.now() });
    }
    return () => this.firmwareSubscribers.delete(callback);
  }

  private notifyFirmwareSubscribers(fw: FirmwareVersionData) {
    this.firmwareSubscribers.forEach(cb => cb(fw));
  }

  disconnect() {
    this.cleanup.forEach(fn => fn());
    this.cleanup = [];
    this.subscribers.clear();
    this.mappingSubscribers.clear();
  }


  isConnected(): boolean {
    return this.bridge.isOpen;
  }

  getFirmwareVersion(): string | null {
    return this.firmwareVersion;
  }
}

export const vuMeterService = new VUMeterService();
