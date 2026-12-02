import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WizardState,
  applyWizard,
  describeChanges,
  getBackupDates,
  loadInitialWizardState,
  restoreBackup,
  shouldAutoOpenWizard,
  validateWizard,
} from './setupWizardService';
import { SettingsService } from './settingsService';
import { getAppMode, setAppMode } from './appModeService';
import { playoutService } from './playout/playoutService';
import { DECK_IDS, defaultPlayoutSettings } from '@/lib/playout/model';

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
  // The playout keeps its settings in memory between tests
  playoutService.setDeckCount(2);
  for (const id of DECK_IDS) playoutService.updateDeckSettings(id, { faderStart: defaultPlayoutSettings().decks[id].faderStart });
  setAppMode('studio');
  localStorage.clear();
});

describe('loadInitialWizardState', () => {
  it('offers the built-in playout on a new installation', () => {
    expect(loadInitialWizardState().software).toBe('playout');
  });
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

describe('built-in playout', () => {
  const player = (channel: number, name: string) => ({ channel, name, isStereo: true, startCommand: '', stopCommand: '' });
  const playoutState = (): WizardState => ({
    ...baseState(), software: 'playout', players: [player(9, 'PLAYER A'), player(11, 'PLAYER B')],
  });
  const links = () => playoutService.faderStartChannels();

  it('links the players to the faders and turns the other software off', () => {
    SettingsService.updateRadioSoftware({ type: 'mairlist', host: 'pc', port: 9300, enabled: true });
    SettingsService.updateFaderMappings([handMadeMapping]);
    applyWizard(playoutState());
    expect(links()).toEqual([{ id: 'A', channel: 9 }, { id: 'B', channel: 11 }]);
    expect(SettingsService.loadSettings().radioSoftware).toMatchObject({ type: 'mairlist', host: 'pc', enabled: false });
    expect(SettingsService.loadSettings().faderMappings.map(m => m.channel)).toEqual([14]);
    expect(describeChanges(playoutState()).newMappingCount).toBe(0);
  });

  it('keeps Custom HTTP on next to the playout', () => {
    SettingsService.updateRadioSoftware({ type: 'http', host: '', port: 0, enabled: true, urlTemplate: 'http://ha/{command}' });
    applyWizard(playoutState());
    expect(SettingsService.loadSettings().radioSoftware).toMatchObject({ type: 'http', enabled: true });
    expect(loadInitialWizardState().software).toBe('playout');
  });

  it('starts again from the linked players, also when only B is linked', () => {
    playoutService.updateDeckSettings('B', { faderStart: { enabled: true, channel: 3 } });
    const state = loadInitialWizardState();
    expect(state.software).toBe('playout');
    expect(state.players).toMatchObject([{ channel: 3, deck: 'B' }]);
    applyWizard(state);
    expect(links()).toEqual([{ id: 'B', channel: 3 }]);
  });

  it('switches on player C for a third player and refuses a fourth', () => {
    const state = playoutState();
    state.players.push(player(13, 'PLAYER C'));
    applyWizard(state);
    expect(links()).toContainEqual({ id: 'C', channel: 13 });
    state.players.push(player(15, 'PLAYER 4'));
    expect(validateWizard(state)).toContain('The built-in playout has at most 3 players.');
  });

  it('keeps a link that follows the channel name, until the channel changes', () => {
    playoutService.updateDeckSettings('A', { faderStart: { enabled: true, channel: 9, followChannelName: true, channelName: 'PC' } });
    applyWizard(playoutState());
    expect(playoutService.getSettings().decks.A.faderStart.followChannelName).toBe(true);
    const moved = playoutState();
    moved.players[0].channel = 13;
    applyWizard(moved);
    expect(playoutService.getSettings().decks.A.faderStart).toMatchObject({ channel: 13, followChannelName: false });
  });

  it('releases the channels when other software takes them over', () => {
    applyWizard(playoutState());
    applyWizard(baseState()); // mAirList on channel 9
    expect(links()).toEqual([{ id: 'B', channel: 11 }]);
  });

  it('is undone with the backup', () => {
    const state = playoutState();
    state.players.push(player(13, 'PLAYER C'));
    applyWizard(state);
    restoreBackup();
    expect(links()).toEqual([]);
    expect(playoutService.getSettings().deckCount).toBe(2);
  });
});

describe('outputs and music folders', () => {
  const output = { deviceId: '', channelOffset: 0, pipewire: { sink: 'xr18', offset: 8, label: 'XR18 · USB 9–10' } };
  const state = (): WizardState => ({
    ...baseState(), software: 'playout', libraryFolders: ['/music'],
    players: [{ channel: 9, name: 'PLAYER A', isStereo: true, startCommand: '', stopCommand: '', output }],
  });

  it('sets them, and the backup brings back what was there', () => {
    applyWizard(state());
    expect(playoutService.getSettings().decks.A.output).toEqual(output);
    expect(playoutService.getSettings().libraryFolders).toEqual(['/music']);
    restoreBackup();
    expect(playoutService.getSettings().decks.A.output.pipewire).toBeUndefined();
    expect(playoutService.getSettings().libraryFolders).toEqual([]);
  });
});

describe('backups', () => {
  it('keeps the last five, and reads the single one older versions kept', () => {
    localStorage.setItem('setup-wizard-backup', JSON.stringify({ date: 'old', values: {} }));
    expect(getBackupDates()).toEqual(['old']);
    for (let i = 0; i < 6; i++) applyWizard(baseState());
    expect(getBackupDates()).toHaveLength(5);
    expect(getBackupDates()).not.toContain('old');
  });

  it('restores the one that is asked for', () => {
    applyWizard({ ...baseState(), mainLabel: 'FIRST' });
    const backups = JSON.parse(localStorage.getItem('setup-wizard-backup')!);
    localStorage.setItem('setup-wizard-backup', JSON.stringify([{ ...backups[0], date: 'b2', values: {} }, { ...backups[0], date: 'b1' }]));
    restoreBackup('b1');
    expect(localStorage.getItem('xair-controller-settings')).toBe(backups[0].values['xair-controller-settings']);
    expect(() => restoreBackup('none')).toThrow();
  });
});

describe('playout only', () => {
  const state = (): WizardState => {
    const initial = loadInitialWizardState();
    return {
      ...initial,
      mode: 'playout',
      deckCount: 3,
      deckOutputs: { ...initial.deckOutputs, C: { deviceId: 'card', channelOffset: 0 } },
      cartOutput: { deviceId: 'card', channelOffset: 0 },
      libraryFolders: ['/music'],
    };
  };

  it('sets outputs and folders, and leaves everything about the mixer alone', () => {
    applyWizard({ ...baseState(), software: 'playout', players: [{ channel: 9, name: 'PLAYER A', isStereo: true, startCommand: '', stopCommand: '' }] });
    const before = ['xair-controller-settings', 'channel-names', 'advancedSettings'].map(key => localStorage.getItem(key));
    applyWizard(state());
    expect(getAppMode()).toBe('playout');
    expect(['xair-controller-settings', 'channel-names', 'advancedSettings'].map(key => localStorage.getItem(key))).toEqual(before);
    const settings = playoutService.getSettings();
    expect(settings.deckCount).toBe(3);
    expect(settings.decks.C.output.deviceId).toBe('card');
    expect(settings.cartwall.output.deviceId).toBe('card');
    expect(settings.libraryFolders).toEqual(['/music']);
    // Fader start does nothing meanwhile, but is kept
    expect(playoutService.getSnapshot().decks.A.faderChannel).toBeNull();
    expect(playoutService.faderStartChannels()).toEqual([{ id: 'A', channel: 9 }]);
    // …and the wizard offers it again when going back
    expect(loadInitialWizardState().players).toMatchObject([{ channel: 9, deck: 'A' }]);
    restoreBackup();
    expect(getAppMode()).toBe('studio');
    expect(playoutService.getSnapshot().decks.A.faderChannel).toBe(9);
    expect(playoutService.getSettings().cartwall.output.deviceId).toBe('');
  });

  it('goes back to the studio with the wizard', () => {
    applyWizard(state());
    applyWizard({ ...baseState(), mode: 'studio' });
    expect(getAppMode()).toBe('studio');
  });

  it('ignores problems that only matter with a mixer', () => {
    expect(validateWizard({ ...state(), autoConnect: true, mixerIP: 'x', software: 'http' })).toEqual([]);
  });
});

describe('shouldAutoOpenWizard', () => {
  it('only opens by itself on a fresh install', () => {
    expect(shouldAutoOpenWizard()).toBe(true);
    SettingsService.updateFaderMappings([]);
    expect(shouldAutoOpenWizard()).toBe(false);
  });
});
