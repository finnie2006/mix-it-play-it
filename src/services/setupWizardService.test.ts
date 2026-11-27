import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WizardState,
  applyWizard,
  describeChanges,
  loadInitialWizardState,
  restoreBackup,
  shouldAutoOpenWizard,
  validateWizard,
} from './setupWizardService';
import { SettingsService } from './settingsService';

const baseState = (): WizardState => ({
  ...loadInitialWizardState(),
  software: 'mairlist',
  host: 'localhost',
  port: 9300,
  mics: [{ channel: 1, name: 'HOST' }, { channel: 2, name: 'GUEST' }],
  players: [{ channel: 9, name: 'PLAYER 1', isStereo: true, startCommand: 'PLAYER 1-1 START', stopCommand: 'PLAYER 1-1 STOP' }],
});

const handMadeMapping = {
  id: 'x', channel: 14, isStereo: false, threshold: 10, command: 'JINGLE', enabled: true, description: 'Jingles',
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('validateWizard', () => {
  it('accepts a normal studio', () => {
    expect(validateWizard(baseState())).toEqual([]);
  });

  it('catches channels used twice, including the right half of a stereo player', () => {
    const state = baseState();
    state.players[0].channel = 1;
    expect(validateWizard(state)).toContain('Channel 1 is used by both "HOST" and "PLAYER 1".');
    state.players[0].channel = 16; // stereo would need channel 17
    expect(validateWizard(state).some(e => e.includes('channel 17 does not exist'))).toBe(true);
  });

  it('requires a start command and a valid auto-connect IP', () => {
    const state = baseState();
    state.players[0].startCommand = ' ';
    state.autoConnect = true;
    state.mixerIP = 'mixer';
    const errors = validateWizard(state);
    expect(errors.some(e => e.includes('start command is empty'))).toBe(true);
    expect(errors.some(e => e.includes('mixer IP address is not valid'))).toBe(true);
  });
});

describe('applyWizard', () => {
  it('keeps the Custom HTTP settings when the wizard runs with Custom HTTP', () => {
    const http = { type: 'http' as const, host: '', port: 0, enabled: true, urlTemplate: 'http://ha/{command}', httpMethod: 'POST' as const, headers: 'X-Key: 1' };
    SettingsService.updateRadioSoftware(http);
    const state = loadInitialWizardState();
    expect(state.software).toBe('http');
    applyWizard({ ...state, players: baseState().players });
    expect(SettingsService.loadSettings().radioSoftware).toEqual(http);
  });

  it('refuses Custom HTTP before a URL template is set', () => {
    expect(validateWizard({ ...baseState(), software: 'http' })).toContain(
      'Custom HTTP has no URL template yet. Set it up in the Radio Software tab first.');
  });

  it('keeps mappings on other channels in merge mode', () => {
    SettingsService.updateFaderMappings([handMadeMapping]);
    applyWizard(baseState());
    const commands = SettingsService.loadSettings().faderMappings.map(m => `${m.channel}:${m.command}`);
    expect(commands).toEqual(['14:JINGLE', '9:PLAYER 1-1 START']);
  });

  it('removes everything else in replace mode, and says so up front', () => {
    SettingsService.updateFaderMappings([handMadeMapping]);
    const state = { ...baseState(), mappingMode: 'replace' as const };
    expect(describeChanges(state).removedMappings.map(m => m.description)).toEqual(['Jingles']);
    applyWizard(state);
    expect(SettingsService.loadSettings().faderMappings.map(m => m.channel)).toEqual([9]);
  });

  it('sets up speaker mute from the mics', () => {
    applyWizard({ ...baseState(), speakerMuteType: 'bus', speakerMuteBus: 4 });
    expect(SettingsService.loadSettings().speakerMute).toMatchObject({
      enabled: true, triggerChannels: [1, 2], muteType: 'bus', busNumber: 4,
    });
  });

  it('leaves the end-user password alone', () => {
    localStorage.setItem('advancedSettings', JSON.stringify({ passwordProtectionEnabled: true, passwordHash: 'h', passwordSalt: 's' }));
    applyWizard({ ...baseState(), autoConnect: true, mixerIP: '192.168.1.10' });
    expect(JSON.parse(localStorage.getItem('advancedSettings')!)).toMatchObject({
      passwordProtectionEnabled: true, passwordHash: 'h', passwordSalt: 's', autoConnectIP: '192.168.1.10',
    });
  });

  it('refuses invalid input and changes nothing', () => {
    SettingsService.updateFaderMappings([handMadeMapping]);
    const before = localStorage.getItem('xair-controller-settings');
    const state = baseState();
    state.players[0].channel = 2;
    expect(() => applyWizard(state)).toThrow();
    expect(localStorage.getItem('xair-controller-settings')).toBe(before);
  });

  it('can be undone exactly with the backup', () => {
    SettingsService.updateFaderMappings([handMadeMapping]);
    const before = {
      settings: localStorage.getItem('xair-controller-settings'),
      names: localStorage.getItem('channel-names'),
      advanced: localStorage.getItem('advancedSettings'),
    };
    applyWizard(baseState());
    restoreBackup();
    expect(localStorage.getItem('xair-controller-settings')).toBe(before.settings);
    expect(localStorage.getItem('channel-names')).toBe(before.names);
    expect(localStorage.getItem('advancedSettings')).toBe(before.advanced);
  });
});

describe('shouldAutoOpenWizard', () => {
  it('only opens by itself on a fresh install', () => {
    expect(shouldAutoOpenWizard()).toBe(true);
    SettingsService.updateFaderMappings([]);
    expect(shouldAutoOpenWizard()).toBe(false);
  });
});
