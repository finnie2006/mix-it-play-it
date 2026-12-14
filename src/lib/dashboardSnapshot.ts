/**
 * Everything the broadcasting dashboard shows apart from the live meter levels, as
 * plain data. The app builds it from its own settings and fader states; the browser
 * dashboard (served by the bridge at /dashboard) receives it over the bridge, because
 * it has none of those settings itself.
 */
import { ChannelStatus, channelStatus } from '@/lib/broadcastStatus';
import { getTimeSettings } from '@/lib/utils';
import type { NowPlayingView } from '@/lib/playout/nowPlaying';
import { faderMappingService } from '@/services/faderMappingService';
import { playoutService } from '@/services/playout/playoutService';
import { serverPlayoutSync } from '@/services/serverPlayoutSync';
import { sceneService } from '@/services/sceneService';
import { silenceDetectionService } from '@/services/silenceDetectionService';
import { BusMeterConfig, SettingsService } from '@/services/settingsService';
import { colorSchemeService } from '@/services/colorSchemeService';
import { appearanceService, type Accent } from '@/services/appearanceService';
import { presenterNotesService } from '@/services/presenterNotesService';
import { BoardOptions, loadBoard } from '@/lib/boardOptions';
import { currentNotes } from '@/lib/presenterNotes';
import { getLanguage, t } from '@/i18n/i18n';

export const MIC_CHANNELS_KEY = 'vuMeter_micChannels';
export const SHOW_STEREO_KEY = 'vuMeter_showStereoFaderMappings';
/** At most this many mapped channels are shown (one 2×2 card). */
const MAX_MAPPED_CHANNELS = 4;
/** With the playout players added the card grows to 3×2. */
export const MAX_DASHBOARD_CHANNELS = 6;

/** A playout player on the dashboard: the mixer channel its fader start is linked to. */
export interface DashboardPlayer {
  id: string;
  channel: number;
  threshold: number;
}

export interface DashboardChannel {
  /** Index into the meter array (channel number - 1). */
  index: number;
  label: string;
  isStereo: boolean;
  labelR?: string;
  status?: ChannelStatus;
}

export interface DashboardMic {
  channel: number;
  label: string;
  status: ChannelStatus;
}

/** What the dashboard shows when the app is only a playout: its own meters instead of the mixer's. */
export interface DashboardPlayout {
  players: Array<{ id: string; label: string; playing: boolean }>;
  cartwall: { playing: boolean };
  /** The microphone's name; null without one. */
  mic: string | null;
}

export interface DashboardSnapshot {
  mixerConnected: boolean;
  hasMappings: boolean;
  channels: DashboardChannel[];
  mics: DashboardMic[];
  mainLabel: string;
  bus: BusMeterConfig;
  onAir: { openMics: string[]; configured: boolean; speakersMuted?: boolean };
  scene: string | null;
  silence: { enabled: boolean; active: boolean };
  /** Engineer details for the status bar tooltip (meter details are added live). */
  technical: Array<[string, string]>;
  use24Hour: boolean;
  colorScheme: string;
  /** The studio app's accent colour; older apps send none. */
  accent?: Accent;
  /** What the dashboard shows besides the meters; older apps send none (all as before). */
  board?: BoardOptions;
  /** The presenter notes of now, when the dashboard shows them. */
  notes?: { pinned: string; hour: string } | null;
  nowPlaying: NowPlayingView | null;
  /** The language the studio app shows; the browser dashboard follows it. */
  language?: string;
  /** Set in playout-only mode: the dashboard then shows the playout's meters (sent apart, see playoutMeterPublisher). */
  playout?: DashboardPlayout;
}

/** Values the dashboard component keeps in its own state; read from storage when omitted. */
export interface DashboardInputs {
  mixerConnected: boolean;
  micChannels?: number[];
  showStereoMappings?: boolean;
  nowPlaying?: NowPlayingView | null;
  /** Playout players to show among the mapped channels; read from the playout when omitted. */
  players?: DashboardPlayer[];
  /** Playout-only mode: what the dashboard shows instead of the mixer. */
  playout?: DashboardPlayout;
}

export function loadMicChannels(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(MIC_CHANNELS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((c): c is number => Number.isInteger(c)) : [];
  } catch {
    return [];
  }
}

export function loadShowStereoMappings(): boolean {
  try {
    return JSON.parse(localStorage.getItem(SHOW_STEREO_KEY) ?? 'false') === true;
  } catch {
    return false;
  }
}

/** Label of a meter: the fader mapping's description, else the X-Air position. */
function meterLabel(index: number): string {
  const mapping = faderMappingService.getMappingForChannel(index + 1);
  if (mapping) return mapping.description || `CH ${index + 1}`;
  if (index < 16) return `CH ${index + 1}`;
  if (index === 36) return 'MAIN L';
  if (index === 37) return 'MAIN R';
  if (index < 18) return `AUX ${index - 15}`;
  if (index < 20) return `FX ${index - 17}`;
  return `OUT ${index - 19}`;
}

export function buildDashboardSnapshot(inputs: DashboardInputs): DashboardSnapshot {
  const settings = SettingsService.loadSettings();
  const micChannels = inputs.micChannels ?? loadMicChannels();
  const showStereo = inputs.showStereoMappings ?? loadShowStereoMappings();
  const micThreshold = settings.speakerMute.threshold ?? 10;
  const mappings = faderMappingService.getAllMappings();

  // Playout players first (while the playout is in use), on the channel their fader start uses
  // A sync client without a playout of its own shows the server's players
  const players = inputs.players
    ?? (playoutService.inUse() ? playoutService.dashboardPlayers() : serverPlayoutSync.followed()?.dashboardPlayers ?? []);
  const playerChannels: DashboardChannel[] = players.map(player => {
    const index = player.channel - 1;
    const label = `PLAYER ${player.id}`;
    const status = channelStatus(faderMappingService.getFaderState(player.channel), player.threshold);
    // Players are stereo: L/R like stereo mappings when those are shown that way
    return showStereo
      ? { index, label, labelR: label, isStereo: true, status }
      : { index, label, isStereo: false, status };
  });
  const playerIndexes = new Set(playerChannels.map(channel => channel.index));

  // Mapped channels; without mappings (and players) the first four inputs
  const mappedChannels: DashboardChannel[] = mappings.length === 0
    ? playerChannels.length > 0
      ? []
      : Array.from({ length: MAX_MAPPED_CHANNELS }, (_, index) => ({ index, label: meterLabel(index), isStereo: false }))
    : mappings
        // A mapping on a player's channel is that player: shown once
        .filter(mapping => !playerIndexes.has(mapping.channel - 1))
        .slice(0, MAX_MAPPED_CHANNELS)
        .map(mapping => {
          const status = channelStatus(faderMappingService.getFaderState(faderMappingService.getMappingChannelByName(mapping)), mapping.threshold);
          const index = mapping.channel - 1;
          return showStereo && mapping.isStereo
            ? { index, label: meterLabel(index), labelR: meterLabel(index + 1), isStereo: true, status }
            : { index, label: meterLabel(index), isStereo: false, status };
        });
  const channels = [...playerChannels, ...mappedChannels].slice(0, MAX_DASHBOARD_CHANNELS);

  const micName = (channel: number) => SettingsService.getChannelName(channel) || `Mic ${channel}`;
  const mics = micChannels.map(channel => ({
    channel,
    label: micName(channel),
    status: channelStatus(faderMappingService.getFaderState(channel), micThreshold),
  }));

  // On air: dashboard mics plus the speaker-mute trigger channels, open = fader up and unmuted
  const speakerMute = faderMappingService.getSpeakerMuteStatus();
  const onAirChannels = Array.from(new Set([...micChannels, ...speakerMute.triggerChannels])).sort((a, b) => a - b);
  const openMics = onAirChannels
    .filter(channel => channelStatus(faderMappingService.getFaderState(channel), micThreshold) === 'open')
    .map(micName);

  const board = loadBoard();
  const sceneId = sceneService.getCurrentSceneId();
  const sceneName = sceneId !== null ? sceneService.getScenes().find(scene => scene.id === sceneId)?.name : undefined;

  return {
    mixerConnected: inputs.mixerConnected,
    hasMappings: mappings.length > 0 || playerChannels.length > 0,
    channels,
    mics,
    mainLabel: settings.mainLR?.label || 'PGM',
    bus: settings.busMeter ?? { enabled: false, busNumber: 1, label: 'CRM', isStereo: true },
    onAir: {
      openMics,
      configured: onAirChannels.length > 0,
      speakersMuted: speakerMute.enabled ? speakerMute.isMuted : undefined,
    },
    scene: sceneId !== null ? `${sceneId + 1}${sceneName ? ` · ${sceneName}` : ''}` : null,
    silence: { enabled: silenceDetectionService.getConfig().enabled, active: silenceDetectionService.getAlarmState().isActive },
    technical: [
      [t('board.faderMappings'), String(mappings.length)],
      [t('board.micChannels'), micChannels.length > 0 ? micChannels.join(', ') : t('board.none')],
    ],
    use24Hour: getTimeSettings().use24Hour,
    colorScheme: colorSchemeService.getCurrentScheme().id,
    accent: appearanceService.get().accent,
    board,
    notes: board.notes ? currentNotes(presenterNotesService.get(), new Date()) : null,
    nowPlaying: inputs.nowPlaying ?? null,
    language: getLanguage(),
    ...(inputs.playout ? { playout: inputs.playout } : {}),
  };
}
