import { BridgeClient, bridgeClient } from './bridgeClient';
import { CompanionConfig, SettingsService } from './settingsService';
import { silenceDetectionService } from './silenceDetectionService';

export interface IntegrationState {
  onAir: boolean;
  speakerMuted: boolean;
  silenceAlarm: boolean;
}

/**
 * Reports the app's live state (mic on air, speakers muted, silence alarm) to the
 * bridge, which serves it on /api/status and pushes it into Companion variables.
 * The fader and mute logic runs in the app, so the bridge only knows what we tell it.
 */
export class IntegrationStateService {
  private state: IntegrationState = { onAir: false, speakerMuted: false, silenceAlarm: false };

  constructor(private readonly bridge: BridgeClient = bridgeClient) {
    // The bridge forgets everything when it restarts, so resend on every (re)connect
    this.bridge.onOpen(() => {
      this.sendCompanionConfig();
      this.sendState();
    });
  }

  /** Merges a partial update; only sends when something actually changed. */
  update(partial: Partial<IntegrationState>): void {
    const next = { ...this.state, ...partial };
    if (next.onAir === this.state.onAir
      && next.speakerMuted === this.state.speakerMuted
      && next.silenceAlarm === this.state.silenceAlarm) {
      return;
    }
    this.state = next;
    this.sendState();
  }

  getState(): IntegrationState {
    return { ...this.state };
  }

  sendCompanionConfig(config: CompanionConfig | undefined = SettingsService.loadSettings().companion): void {
    this.bridge.send({ type: 'companion_config', config: config ?? { enabled: false } });
  }

  private sendState(): void {
    this.bridge.send({ type: 'app_state', state: this.state });
  }
}

export const integrationStateService = new IntegrationStateService();

silenceDetectionService.onAlarmChange(alarm => integrationStateService.update({ silenceAlarm: alarm.isActive }));
