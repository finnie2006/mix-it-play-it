import { FaderMapping, SettingsService, SpeakerMuteConfig } from './settingsService';
import { channelNamingService, type ChannelName } from './channelNamingService';
import { t } from '@/i18n/i18n';
import { APP_MODE_KEY, getAppMode, reloadAppMode, setAppMode, type AppMode } from './appModeService';
import { bridgeClient } from './bridgeClient';
import { playoutService } from './playout/playoutService';
import { DECK_IDS, sameOutput, type DeckCount, type DeckId, type FaderStartLink, type OutputAssignment } from '@/lib/playout/model';

// 'playout' is the app's own playout: players start by fader start instead of fader mappings.
// 'http' keeps the Custom HTTP settings from the Radio Software tab (the wizard does not edit them)
export type WizardSoftware = 'playout' | 'mairlist' | 'radiodj' | 'http' | 'none';
export type MappingMode = 'merge' | 'replace';

export interface WizardMic {
  channel: number;
  name: string;
}

export interface WizardPlayer {
  channel: number;
  name: string;
  isStereo: boolean;
  startCommand: string;
  stopCommand: string;
  /** Built-in playout: the player (A, B, C) this already is. */
  deck?: DeckId;
  /** Built-in playout: where it plays. Not set: as it is. */
  output?: OutputAssignment;
}

export interface WizardState {
  /** The whole studio, or only the playout: then just the players' outputs and the music folders are set up. */
  mode: AppMode;
  /** Only the playout: the number of players and where everything plays. */
  deckCount: DeckCount;
  deckOutputs: Record<DeckId, OutputAssignment>;
  cartOutput: OutputAssignment;
  software: WizardSoftware;
  host: string;
  port: number;
  username: string;
  password: string;
  mics: WizardMic[];
  speakerMuteType: SpeakerMuteConfig['muteType'];
  speakerMuteBus: number;
  speakerMuteGroup: number;
  players: WizardPlayer[];
  /** Built-in playout: the music folders. */
  libraryFolders: string[];
  mappingMode: MappingMode;
  busMeterEnabled: boolean;
  busMeterBus: number;
  busMeterLabel: string;
  mainLabel: string;
  mixerIP: string;
  autoConnect: boolean;
  writeNamesToMixer: boolean;
}

export const CHANNEL_COUNT = 16;
const MAX_NAME_LENGTH = 12; // X-Air channel names are limited to 12 characters

const FADE_UP_THRESHOLD = 10;
const FADE_DOWN_THRESHOLD = 5;

const SETTINGS_KEY = 'xair-controller-settings';
const CHANNEL_NAMES_KEY = 'channel-names';
const ADVANCED_KEY = 'advancedSettings';
const BACKUP_KEY = 'setup-wizard-backup';
const MAX_BACKUPS = 5;
const DONE_KEY = 'setup-wizard-done';
const BACKED_UP_KEYS = [SETTINGS_KEY, CHANNEL_NAMES_KEY, ADVANCED_KEY, APP_MODE_KEY];

export const DEFAULT_PORTS: Record<Exclude<WizardSoftware, 'playout' | 'none' | 'http'>, number> = {
  mairlist: 9300,
  radiodj: 8090,
};

export const defaultPlayerCommands = (software: WizardSoftware, playerNumber: number) => {
  switch (software) {
    case 'mairlist':
      return { start: `PLAYER 1-${playerNumber} START`, stop: `PLAYER 1-${playerNumber} STOP` };
    case 'radiodj':
      return { start: 'PlayPlaylist', stop: 'StopPlayer' };
    default:
      return { start: '', stop: '' };
  }
};

/** Built-in playout: which player each wizard player is. Players beyond A–C get none. */
export const playoutDecks = (players: WizardPlayer[]): Array<DeckId | undefined> => {
  const free = DECK_IDS.filter(id => !players.some(p => p.deck === id));
  return players.map(p => p.deck ?? free.shift());
};

/** Players start and stop by commands to other software (fader mappings). */
export const sendsCommands = (software: WizardSoftware) => software !== 'none' && software !== 'playout';

export const clampName = (name: string) => name.slice(0, MAX_NAME_LENGTH);

/** Channels a player occupies on the mixer (stereo uses the next channel too). */
const channelsOf = (channel: number, isStereo: boolean) => (isStereo ? [channel, channel + 1] : [channel]);

/** Pre-fills the wizard from what is already configured, so re-running it starts from the current setup. */
export const loadInitialWizardState = (): WizardState => {
  const settings = SettingsService.loadSettings();
  const advanced = readJson<Record<string, unknown>>(ADVANCED_KEY) ?? {};
  const hasRadio = settings.radioSoftware.enabled;
  // Custom HTTP can run next to the playout (an on-air light), so it does not rule it out
  const linkedDecks = playoutService.faderStartChannels();
  const usesPlayout = linkedDecks.length > 0 && (!hasRadio || settings.radioSoftware.type === 'http');
  const software: WizardSoftware = usesPlayout ? 'playout' : hasRadio ? settings.radioSoftware.type : 'playout';
  const names = new Map((readJson<ChannelName[]>(CHANNEL_NAMES_KEY) ?? []).map(n => [n.channel, n.name]));

  const mics: WizardMic[] = settings.speakerMute.enabled
    ? settings.speakerMute.triggerChannels.map(ch => ({ channel: ch, name: names.get(ch) ?? `MIC ${ch}` }))
    : [];

  const micChannels = new Set(mics.map(m => m.channel));
  const seenChannels = new Set<number>();
  const mappedPlayers: WizardPlayer[] = settings.faderMappings
    .filter(m => m.enabled && !micChannels.has(m.channel))
    .filter(m => !seenChannels.has(m.channel) && !!seenChannels.add(m.channel)) // one player per channel
    .map(m => ({
      channel: m.channel,
      name: names.get(m.channel) ?? m.description,
      isStereo: m.isStereo,
      startCommand: m.command,
      stopCommand: m.fadeDownCommand ?? '',
    }));

  const takenChannels = new Set([...micChannels, ...linkedDecks.map(d => d.channel)]);
  const deckPlayers: WizardPlayer[] = linkedDecks.map(({ id, channel }) => ({
    channel,
    name: names.get(channel) ?? `PLAYER ${id}`,
    isStereo: channel < CHANNEL_COUNT && !takenChannels.has(channel + 1),
    startCommand: '',
    stopCommand: '',
    deck: id,
    output: playoutService.getSettings().decks[id].output,
  }));

  const playout = playoutService.getSettings();
  return {
    mode: getAppMode(),
    deckCount: playout.deckCount,
    deckOutputs: { A: playout.decks.A.output, B: playout.decks.B.output, C: playout.decks.C.output },
    cartOutput: playout.cartwall.output,
    software,
    host: settings.radioSoftware.host || 'localhost',
    port: settings.radioSoftware.port || (settings.radioSoftware.type === 'http' ? 0 : DEFAULT_PORTS[settings.radioSoftware.type]),
    username: settings.radioSoftware.username ?? '',
    password: settings.radioSoftware.password ?? '',
    mics,
    speakerMuteType: settings.speakerMute.muteType,
    speakerMuteBus: settings.speakerMute.busNumber ?? 1,
    speakerMuteGroup: settings.speakerMute.muteGroupNumber ?? 1,
    players: usesPlayout ? deckPlayers : mappedPlayers,
    libraryFolders: playoutService.getSettings().libraryFolders,
    mappingMode: 'merge',
    busMeterEnabled: settings.busMeter?.enabled ?? false,
    busMeterBus: settings.busMeter?.busNumber ?? 1,
    busMeterLabel: settings.busMeter?.label ?? 'CRM',
    mainLabel: settings.mainLR?.label ?? 'PGM',
    mixerIP: typeof advanced.autoConnectIP === 'string' ? advanced.autoConnectIP : '',
    autoConnect: advanced.autoConnectEnabled === true,
    writeNamesToMixer: false,
  };
};

const isIPv4 = (value: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split('.').every(part => Number(part) <= 255);

/** A mixer that answered on the network. */
export interface FoundMixer {
  ip: string;
  name: string;
  model: string;
  firmware: string;
}

/** Searches the network for X-Air mixers (takes about two seconds). */
export const findMixers = async (): Promise<FoundMixer[]> => {
  const reply = await bridgeClient.request({ type: 'find_mixers' }, message => message.type === 'mixers_found');
  if (reply.error) throw new Error(reply.error);
  return (Array.isArray(reply.mixers) ? reply.mixers as FoundMixer[] : []).filter(mixer => isIPv4(mixer?.ip ?? ''));
};

/** Returns human-readable problems; the wizard cannot be applied while any exist. */
export const validateWizard = (state: WizardState): string[] => {
  const errors: string[] = [];
  // Only the playout: nothing that can be wrong
  if (state.mode === 'playout') return errors;
  const used = new Map<number, string>();

  const claim = (channel: number, owner: string) => {
    if (channel < 1 || channel > CHANNEL_COUNT) {
      errors.push(t('wizard.error.channel', { owner, channel, max: CHANNEL_COUNT }));
      return;
    }
    const existing = used.get(channel);
    if (existing) errors.push(t('wizard.error.channelTwice', { channel, first: existing, second: owner }));
    else used.set(channel, owner);
  };

  state.mics.forEach((mic, i) => claim(mic.channel, mic.name || t('wizard.micN', { id: i + 1 })));
  state.players.forEach((p, i) => channelsOf(p.channel, p.isStereo).forEach(ch => claim(ch, p.name || t('wizard.playerN', { id: i + 1 }))));

  if (state.software === 'http' && !SettingsService.loadSettings().radioSoftware.urlTemplate?.trim()) {
    errors.push(t('wizard.error.noTemplate'));
  }
  if (state.software === 'mairlist' || state.software === 'radiodj') {
    if (!state.host.trim()) errors.push(t('wizard.error.host'));
    if (!Number.isInteger(state.port) || state.port < 1 || state.port > 65535) errors.push(t('wizard.error.port'));
  }
  if (state.software === 'playout' && state.players.length > DECK_IDS.length) {
    errors.push(t('wizard.error.maxPlayers', { max: DECK_IDS.length }));
  }
  if (sendsCommands(state.software)) {
    state.players.forEach((p, i) => {
      if (!p.startCommand.trim()) errors.push(t('wizard.error.startCommand', { name: p.name || t('wizard.playerN', { id: i + 1 }) }));
    });
  }

  if (state.autoConnect && !isIPv4(state.mixerIP.trim())) {
    errors.push(t('wizard.error.ip'));
  }

  return errors;
};

/** A summary of what will change, shown on the review step before anything is written. */
export const describeChanges = (state: WizardState) => {
  const settings = SettingsService.loadSettings();
  const wizardChannels = new Set(state.players.map(p => p.channel));
  const existing = settings.faderMappings;
  const removed = state.mappingMode === 'replace'
    ? existing
    : existing.filter(m => wizardChannels.has(m.channel));
  return {
    existingMappingCount: existing.length,
    removedMappings: removed,
    keptMappingCount: existing.length - removed.length,
    newMappingCount: sendsCommands(state.software) ? state.players.length : 0,
  };
};

/**
 * Built-in playout: links each wizard player's fader start and switches the others off.
 * Other software: releases the wizard's channels, so one fader does not start two players.
 */
const applyFaderStarts = (state: WizardState) => {
  if (state.software !== 'playout') {
    const channels = new Set(state.players.map(p => p.channel));
    for (const { id, channel } of playoutService.faderStartChannels()) {
      if (channels.has(channel)) playoutService.updateDeckSettings(id, { faderStart: { enabled: false } });
    }
    return;
  }
  const current = new Map(playoutService.faderStartChannels().map(d => [d.id, d.channel]));
  const decks = playoutDecks(state.players);
  if (decks.includes('C')) playoutService.setDeckCount(3);
  for (const id of DECK_IDS) {
    const player = state.players[decks.indexOf(id)];
    // A link that follows the channel's name keeps doing so while its channel stays the same
    const faderStart: Partial<FaderStartLink> = !player
      ? { enabled: false }
      : current.get(id) === player.channel
      ? { channel: player.channel }
      : { enabled: true, channel: player.channel, followChannelName: false };
    playoutService.updateDeckSettings(id, { faderStart, ...(player?.output ? { output: player.output } : {}) });
  }
  void playoutService.setLibraryFolders(state.libraryFolders);
};

const buildMappings = (state: WizardState, existing: FaderMapping[]): FaderMapping[] => {
  const wizardChannels = new Set(state.players.map(p => p.channel));
  const kept = state.mappingMode === 'replace' ? [] : existing.filter(m => !wizardChannels.has(m.channel));
  if (!sendsCommands(state.software)) return kept;

  const created = state.players.map((p, i): FaderMapping => ({
    id: `fader-wizard-${Date.now()}-${i}`,
    channel: p.channel,
    isStereo: p.isStereo,
    followChannelName: false,
    threshold: FADE_UP_THRESHOLD,
    command: p.startCommand.trim(),
    fadeDownThreshold: p.stopCommand.trim() ? FADE_DOWN_THRESHOLD : undefined,
    fadeDownCommand: p.stopCommand.trim() || undefined,
    enabled: true,
    description: p.name || `Player ${i + 1}`,
    listenToMute: false,
  }));
  return [...kept, ...created];
};

/** When each backup was made (newest first): one for every time the wizard was applied. */
export const getBackupDates = () => readBackups().map(b => b.date);

/** True when the app has never been configured and the wizard has never been completed or dismissed. */
export const shouldAutoOpenWizard = () => {
  try {
    return localStorage.getItem(DONE_KEY) === null && localStorage.getItem(SETTINGS_KEY) === null;
  } catch {
    return false;
  }
};

export const markWizardDone = () => {
  try {
    localStorage.setItem(DONE_KEY, new Date().toISOString());
  } catch {
    // Not fatal: the wizard would just offer itself again next launch.
  }
};

/** Only the playout: the outputs, the music folders and the mode. The mixer's settings stay as they are. */
const applyPlayoutOnly = (state: WizardState) => {
  const { decks, carts, deckIds } = playoutService.getSnapshot();
  const current = playoutService.getSettings();
  // Before anything is written: what plays keeps its output
  for (const id of deckIds) {
    const changed = !sameOutput(state.deckOutputs[id], current.decks[id].output) || (id === 'C' && state.deckCount === 2);
    if (changed && decks[id].status === 'playing') throw new Error(t('wizard.error.playing', { id }));
  }
  const cartsChange = !sameOutput(state.cartOutput, current.cartwall.output);
  if (cartsChange && carts.some(cart => cart.playing)) throw new Error(t('wizard.error.cartPlaying'));

  writeBackup();
  playoutService.setDeckCount(state.deckCount);
  for (const id of DECK_IDS) playoutService.updateDeckSettings(id, { output: state.deckOutputs[id] });
  if (cartsChange) playoutService.updateCartwallSettings({ output: state.cartOutput });
  void playoutService.setLibraryFolders(state.libraryFolders);
  setAppMode('playout');
  markWizardDone();
};

/**
 * Writes the wizard result. A backup of every key it touches is stored first,
 * so the previous configuration can always be restored from the wizard.
 */
export const applyWizard = (state: WizardState) => {
  const errors = validateWizard(state);
  if (errors.length > 0) throw new Error(errors[0]);
  if (state.mode === 'playout') {
    applyPlayoutOnly(state);
    return;
  }
  // Before anything is written: a player cannot change its output while it plays
  if (state.software === 'playout') {
    const { decks } = playoutService.getSnapshot();
    playoutDecks(state.players).forEach((id, i) => {
      const output = state.players[i].output;
      if (id && output && decks[id].status === 'playing' && !sameOutput(output, playoutService.getSettings().decks[id].output)) {
        throw new Error(t('wizard.error.playing', { id }));
      }
    });
  }

  writeBackup();

  const settings = SettingsService.loadSettings();

  settings.radioSoftware = state.software === 'none'
    ? { ...settings.radioSoftware, enabled: false }
    : state.software === 'playout'
    ? { ...settings.radioSoftware, enabled: settings.radioSoftware.enabled && settings.radioSoftware.type === 'http' }
    : state.software === 'http'
    ? { ...settings.radioSoftware, type: 'http', enabled: true }
    : {
        type: state.software,
        host: state.host.trim(),
        port: state.port,
        username: state.username || undefined,
        password: state.password || undefined,
        enabled: true,
      };

  settings.faderMappings = buildMappings(state, settings.faderMappings);

  settings.speakerMute = {
    ...settings.speakerMute,
    enabled: state.mics.length > 0,
    triggerChannels: state.mics.map(m => m.channel),
    followChannelNames: false,
    triggerChannelNames: [],
    muteType: state.speakerMuteType,
    busNumber: state.speakerMuteBus,
    muteGroupNumber: state.speakerMuteGroup,
    threshold: FADE_UP_THRESHOLD,
  };

  settings.busMeter = {
    enabled: state.busMeterEnabled,
    busNumber: state.busMeterBus,
    label: state.busMeterLabel.trim() || 'CRM',
    isStereo: settings.busMeter?.isStereo ?? true,
  };
  settings.mainLR = { label: state.mainLabel.trim() || 'PGM' };

  SettingsService.saveSettings(settings);
  setAppMode('studio');
  applyFaderStarts(state);

  // Channel names: update only the channels the wizard configured, keep the rest.
  const names = new Map((readJson<ChannelName[]>(CHANNEL_NAMES_KEY) ?? []).map(n => [n.channel, n]));
  for (const { channel, name } of [...state.mics, ...state.players]) {
    if (!name.trim()) continue;
    names.set(channel, { ...names.get(channel), channel, name: clampName(name.trim()) });
  }
  localStorage.setItem(CHANNEL_NAMES_KEY, JSON.stringify(Array.from(names.values())));
  channelNamingService.reloadFromStorage();

  const advanced = readJson<Record<string, unknown>>(ADVANCED_KEY) ?? {};
  localStorage.setItem(ADVANCED_KEY, JSON.stringify({
    ...advanced,
    autoConnectEnabled: state.autoConnect,
    autoConnectIP: state.autoConnect ? state.mixerIP.trim() : (advanced.autoConnectIP ?? ''),
  }));

  markWizardDone();
};

/** Sends the wizard's channel names to the mixer. Only called when the user explicitly opted in. */
export const writeNamesToMixer = async (state: WizardState): Promise<number> => {
  const entries = [...state.mics, ...state.players].filter(e => e.name.trim());
  if (entries.length === 0) return 0;
  await bridgeClient.waitForOpen();
  for (const { channel, name } of entries) {
    if (!bridgeClient.send({ type: 'set-channel-name', channel, name: clampName(name.trim()) })) {
      throw new Error('Bridge connection lost');
    }
  }
  return entries.length;
};

/** Puts back exactly what was stored before a wizard run (the last one, or the one of this date). */
export const restoreBackup = (date?: string) => {
  const backups = readBackups();
  const backup = date ? backups.find(b => b.date === date) : backups[0];
  if (!backup) throw new Error('No backup available');
  // First: refuses while a player that would be switched off is playing
  if (backup.playout) {
    playoutService.setDeckCount(backup.playout.deckCount);
    for (const id of DECK_IDS) {
      playoutService.updateDeckSettings(id, {
        faderStart: backup.playout.faderStarts[id],
        ...(backup.playout.outputs ? { output: backup.playout.outputs[id] } : {}),
      });
    }
    if (backup.playout.cartOutput) playoutService.updateCartwallSettings({ output: backup.playout.cartOutput });
    if (backup.playout.libraryFolders) void playoutService.setLibraryFolders(backup.playout.libraryFolders);
  }
  for (const key of BACKED_UP_KEYS) {
    const value = backup.values[key];
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  reloadAppMode();
  channelNamingService.reloadFromStorage();
};

interface WizardBackup {
  date: string;
  values: Record<string, string | null>;
  /** Only what the wizard changes: the playlist may have moved on (missing in older backups). */
  playout?: {
    deckCount: DeckCount;
    faderStarts: Record<DeckId, FaderStartLink>;
    outputs?: Record<DeckId, OutputAssignment>;
    cartOutput?: OutputAssignment;
    libraryFolders?: string[];
  };
}

function writeBackup() {
  const { deckCount, decks, cartwall, libraryFolders } = playoutService.getSettings();
  const backup: WizardBackup = {
    date: new Date().toISOString(),
    values: Object.fromEntries(BACKED_UP_KEYS.map(key => [key, localStorage.getItem(key)])),
    playout: {
      deckCount,
      faderStarts: { A: decks.A.faderStart, B: decks.B.faderStart, C: decks.C.faderStart },
      outputs: { A: decks.A.output, B: decks.B.output, C: decks.C.output },
      cartOutput: cartwall.output,
      libraryFolders,
    },
  };
  localStorage.setItem(BACKUP_KEY, JSON.stringify([backup, ...readBackups()].slice(0, MAX_BACKUPS)));
}

function readBackups(): WizardBackup[] {
  const stored = readJson<WizardBackup | WizardBackup[]>(BACKUP_KEY);
  // Older versions kept just one
  return Array.isArray(stored) ? stored : stored ? [stored] : [];
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
