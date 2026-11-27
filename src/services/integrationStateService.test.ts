import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IntegrationStateService } from './integrationStateService';
import { FaderMappingService } from './faderMappingService';
import { SettingsService } from './settingsService';
import { createFakeBridge } from '@/test/fakeBridge';

const appStates = (sent: { type: string; state?: unknown }[]) =>
  sent.filter(m => m.type === 'app_state').map(m => m.state);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('integration state reporting', () => {
  it('sends Companion config and state on connect, then only real changes', () => {
    const bridge = createFakeBridge({ open: false });
    const service = new IntegrationStateService(bridge);

    bridge.setOpen(true);
    expect(bridge.sent.map(m => m.type)).toEqual(['companion_config', 'app_state']);

    service.update({ onAir: true });
    service.update({ onAir: true });
    service.update({ silenceAlarm: true });
    expect(appStates(bridge.sent).slice(1)).toEqual([
      { onAir: true, speakerMuted: false, silenceAlarm: false },
      { onAir: true, speakerMuted: false, silenceAlarm: true },
    ]);
  });

  it('reports a mic as on air from the speaker mute logic, even in indicator-only mode', () => {
    const settings = SettingsService.loadSettings();
    SettingsService.saveSettings({
      ...settings,
      speakerMute: { ...settings.speakerMute, enabled: true, triggerChannels: [1], threshold: 10, muteType: 'none' },
    });
    const bridge = createFakeBridge();
    const state = new IntegrationStateService(createFakeBridge());
    const faders = new FaderMappingService(bridge, state);

    faders.processFaderUpdate(1, 50);
    expect(state.getState()).toEqual({ onAir: true, speakerMuted: true, silenceAlarm: false });

    faders.processMuteUpdate(1, true);
    expect(state.getState()).toMatchObject({ onAir: false, speakerMuted: false });
  });
});
