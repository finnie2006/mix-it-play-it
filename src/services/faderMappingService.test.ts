import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FaderMappingService } from './faderMappingService';
import { AppSettings, FaderMapping, SettingsService } from './settingsService';
import { createFakeBridge } from '@/test/fakeBridge';

const mapping = (overrides: Partial<FaderMapping> = {}): FaderMapping => ({
  id: 'm1',
  channel: 9,
  isStereo: true,
  threshold: 10,
  command: 'PLAYER 1-1 START',
  fadeDownThreshold: 5,
  fadeDownCommand: 'PLAYER 1-1 STOP',
  enabled: true,
  description: 'Player 1',
  ...overrides,
});

function configure(overrides: Partial<AppSettings>) {
  const settings = SettingsService.loadSettings();
  SettingsService.saveSettings({
    ...settings,
    radioSoftware: { type: 'mairlist', host: 'localhost', port: 9300, enabled: true },
    ...overrides,
  });
}

const radioCommands = (sent: { type: string; command?: string }[]) =>
  sent.filter(m => m.type === 'radio_command').map(m => m.command);
const oscMessages = (sent: { type: string; address?: string; args?: { value: number }[] }[]) =>
  sent.filter(m => m.type === 'osc').map(m => `${m.address}=${m.args?.[0]?.value}`);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('fader start/stop commands', () => {
  it('fires the start command once when the fader crosses the threshold upwards', () => {
    configure({ faderMappings: [mapping()] });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(9, 0);
    service.processFaderUpdate(9, 9.9);
    expect(radioCommands(bridge.sent)).toEqual([]);

    service.processFaderUpdate(9, 10);
    service.processFaderUpdate(9, 50);
    service.processFaderUpdate(9, 80);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 START']);
  });

  it('fires the stop command when the fader drops below the fade-down threshold', () => {
    configure({ faderMappings: [mapping()] });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(9, 60);
    service.processFaderUpdate(9, 6);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 START']);
    service.processFaderUpdate(9, 4);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 START', 'PLAYER 1-1 STOP']);
  });

  it('ignores disabled mappings and other channels', () => {
    configure({ faderMappings: [mapping({ enabled: false }), mapping({ id: 'm2', channel: 11, command: 'B' })] });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(9, 0);
    service.processFaderUpdate(9, 80);
    expect(radioCommands(bridge.sent)).toEqual([]);
  });

  it('does not start a muted channel when listenToMute is on, and starts it on unmute', () => {
    configure({ faderMappings: [mapping({ listenToMute: true })] });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processMuteUpdate(9, true); // muting always sends the stop command
    service.processFaderUpdate(9, 0);
    service.processFaderUpdate(9, 70);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 STOP']);

    service.processMuteUpdate(9, false);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 STOP', 'PLAYER 1-1 START']);

    service.processMuteUpdate(9, true);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 STOP', 'PLAYER 1-1 START', 'PLAYER 1-1 STOP']);
  });

  it('follows a channel by name when it moved to another position', () => {
    configure({
      faderMappings: [mapping({ channel: 9, followChannelName: true, channelName: 'PLAYER 1' })],
      channelNames: { 13: 'PLAYER 1' },
    });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(9, 0);
    service.processFaderUpdate(9, 80);
    expect(radioCommands(bridge.sent)).toEqual([]);
    service.processFaderUpdate(13, 0);
    service.processFaderUpdate(13, 80);
    expect(radioCommands(bridge.sent)).toEqual(['PLAYER 1-1 START']);
  });
});

describe('speaker mute', () => {
  const speakerMute = (overrides: Partial<AppSettings['speakerMute']> = {}): AppSettings['speakerMute'] => ({
    enabled: true,
    triggerChannels: [1, 2],
    muteType: 'bus',
    busNumber: 3,
    muteGroupNumber: 1,
    threshold: 10,
    description: '',
    ...overrides,
  });

  it('mutes on the very first fader update of an open mic', () => {
    configure({ speakerMute: speakerMute() });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(1, 60); // only one value arrives, e.g. at startup
    expect(oscMessages(bridge.sent)).toEqual(['/bus/3/mix/on=0']);
  });

  it('mutes the bus while any mic is open and unmutes when all are closed', () => {
    configure({ speakerMute: speakerMute() });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(1, 50);
    service.processFaderUpdate(2, 50);
    service.processFaderUpdate(1, 0);
    expect(oscMessages(bridge.sent)).toEqual(['/bus/3/mix/on=0']);
    service.processFaderUpdate(2, 0);
    expect(oscMessages(bridge.sent)).toEqual(['/bus/3/mix/on=0', '/bus/3/mix/on=1']);
  });

  it('uses the mute group when configured', () => {
    configure({ speakerMute: speakerMute({ muteType: 'muteGroup', muteGroupNumber: 2 }) });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(1, 50);
    expect(oscMessages(bridge.sent)).toEqual(['/config/mute/2=1']);
  });

  it('only shows the indicator (no OSC) in "none" mode', () => {
    configure({ speakerMute: speakerMute({ muteType: 'none' }) });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(1, 50);
    expect(oscMessages(bridge.sent)).toEqual([]);
    expect(service.getSpeakerMuteStatus().isMuted).toBe(true);
  });

  it('does not count a muted mic as open', () => {
    configure({ speakerMute: speakerMute() });
    const bridge = createFakeBridge();
    const service = new FaderMappingService(bridge);

    service.processMuteUpdate(1, true);
    service.processFaderUpdate(1, 80);
    expect(oscMessages(bridge.sent)).toEqual([]);
  });

  it('retries the mute command when the bridge was down at the moment the mic opened', () => {
    configure({ speakerMute: speakerMute() });
    const bridge = createFakeBridge({ open: false });
    const service = new FaderMappingService(bridge);

    service.processFaderUpdate(1, 50); // command dropped: bridge offline
    expect(service.getSpeakerMuteStatus().isMuted).toBe(false);

    bridge.setOpen(true);
    service.processFaderUpdate(1, 51); // next update from the mixer
    expect(oscMessages(bridge.sent)).toEqual(['/bus/3/mix/on=0']);
    expect(service.getSpeakerMuteStatus().isMuted).toBe(true);
  });
});

describe('bridge connection', () => {
  it('sends the radio config again after every reconnect', () => {
    configure({});
    const bridge = createFakeBridge({ open: false });
    new FaderMappingService(bridge);

    bridge.setOpen(true);
    bridge.setOpen(false);
    bridge.setOpen(true);
    expect(bridge.sent.filter(m => m.type === 'radio_config')).toHaveLength(2);
  });
});
