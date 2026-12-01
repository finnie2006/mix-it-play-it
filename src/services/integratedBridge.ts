
import { XAirMessage } from './xairWebSocket';
import { BridgeClient, bridgeClient } from './bridgeClient';
import { localBridgePort } from '@/lib/bridgePort';

export interface BridgeConfig {
  mixerIP: string;
  mixerPort: number;
  bridgePort: number;
}

/**
 * Mixer-facing view of the shared bridge connection: keeps the bridge pointed at
 * the configured mixer and forwards its messages to XAirWebSocket.
 */
export class IntegratedOSCBridge {
  private messageHandlers: Set<(message: XAirMessage) => void> = new Set();
  private statusHandlers: Set<(validated: boolean, message: string) => void> = new Set();
  private mixerValidated = false;
  private cleanup: Array<() => void> = [];

  constructor(
    private mixerIP: string,
    private mixerPort: number,
    bridgeHost: string = 'localhost',
    bridgePort: number = localBridgePort(),
    private readonly bridge: BridgeClient = bridgeClient
  ) {
    this.bridge.configure({ host: bridgeHost, port: bridgePort });
  }

  async start(): Promise<boolean> {
    this.stop();
    this.cleanup.push(
      this.bridge.subscribe(message => this.handleMessage(message as XAirMessage)),
      // The bridge needs the mixer IP again after it restarts
      this.bridge.onOpen(() => this.updateMixerIP(this.mixerIP)),
      this.bridge.onStatus(open => {
        if (!open && this.mixerValidated) {
          this.mixerValidated = false;
          this.notifyStatusHandlers(false, 'Bridge connection lost');
        }
      }),
    );
    try {
      await this.bridge.waitForOpen();
      console.log('✅ Connected to OSC bridge');
      return true;
    } catch {
      console.error('❌ OSC bridge connection timeout');
      return false;
    }
  }

  private handleMessage(message: XAirMessage) {
    if (message.type === 'mixer_status') {
      this.mixerValidated = message.connected || false;
      this.notifyStatusHandlers(this.mixerValidated, message.message || 'Unknown status');
    }
    this.notifyMessageHandlers(message);
  }

  updateMixerIP(newMixerIP: string): void {
    this.mixerIP = newMixerIP;
    if (newMixerIP && this.bridge.send({ type: 'update_mixer_ip', mixerIP: newMixerIP })) {
      console.log(`🔄 Updating bridge server mixer IP to: ${newMixerIP}`);
    }
  }

  /** Stops listening. The shared connection itself stays open for the other services. */
  stop() {
    this.cleanup.forEach(fn => fn());
    this.cleanup = [];
    this.mixerValidated = false;
  }

  subscribe(address: string) {
    if (!this.bridge.send({ type: 'subscribe', address })) {
      console.warn('⚠️ Cannot subscribe, bridge not connected');
    }
  }

  sendOSCMessage(address: string, args: Array<string | number | boolean> = []) {
    const sent = this.bridge.send({ type: 'osc', address, args });
    if (!sent) console.warn('⚠️ Cannot send OSC message, bridge not connected');
    return sent;
  }

  validateMixer() {
    if (!this.bridge.send({ type: 'validate_mixer' })) {
      console.warn('⚠️ Cannot validate mixer, bridge not connected');
    }
  }

  onMessage(callback: (message: XAirMessage) => void) {
    this.messageHandlers.add(callback);
    return () => this.messageHandlers.delete(callback);
  }

  onMixerStatus(callback: (validated: boolean, message: string) => void) {
    this.statusHandlers.add(callback);
    return () => this.statusHandlers.delete(callback);
  }

  private notifyMessageHandlers(message: XAirMessage) {
    this.messageHandlers.forEach(callback => callback(message));
  }

  private notifyStatusHandlers(validated: boolean, message: string) {
    this.statusHandlers.forEach(callback => callback(validated, message));
  }

  public isActive(): boolean {
    return this.bridge.isOpen;
  }

  public isMixerValidated(): boolean {
    return this.mixerValidated;
  }
}
