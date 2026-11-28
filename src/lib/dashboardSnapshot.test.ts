import { beforeEach, describe, expect, it, vi } from 'vitest';

const mappings: Array<{ channel: number; description: string; threshold: number; isStereo: boolean }> = [];

vi.mock('@/services/faderMappingService', () => ({
  faderMappingService: {
    getAllMappings: () => mappings,
    getMappingForChannel: (channel: number) => mappings.find(m => m.channel === channel),
    getMappingChannelByName: (mapping: { channel: number }) => mapping.channel,
    getFaderState: (channel: number) => (channel === 1 ? { value: 80, muted: false } : undefined),
    getSpeakerMuteStatus: () => ({ enabled: false, isMuted: false, triggerChannels: [] }),
  },
}));
vi.mock('@/services/sceneService', () => ({ sceneService: { getCurrentSceneId: () => null, getScenes: () => [] } }));
vi.mock('@/services/silenceDetectionService', () => ({
  silenceDetectionService: { getConfig: () => ({ enabled: false }), getAlarmState: () => ({ isActive: false }) },
}));
vi.mock('@/services/colorSchemeService', () => ({ colorSchemeService: { getCurrentScheme: () => ({ id: 'default' }) } }));
vi.mock('@/services/settingsService', () => ({
  SettingsService: { loadSettings: () => ({ speakerMute: { threshold: 10 } }), getChannelName: () => '' },
}));
vi.mock('@/lib/utils', () => ({ getTimeSettings: () => ({ use24Hour: true }) }));
vi.mock('@/services/playout/playoutService', () => ({ playoutService: { dashboardPlayers: () => [], inUse: () => false } }));
vi.mock('@/services/serverPlayoutSync', () => ({ serverPlayoutSync: { followed: () => null } }));

const { buildDashboardSnapshot } = await import('./dashboardSnapshot');

const build = (players: Array<{ id: string; channel: number; threshold: number }>) =>
  buildDashboardSnapshot({ mixerConnected: true, micChannels: [], showStereoMappings: false, players });

beforeEach(() => { mappings.length = 0; });

describe('buildDashboardSnapshot', () => {
  it('shows the playout players first, on their fader-start channel', () => {
    mappings.push({ channel: 9, description: 'MIC', threshold: 10, isStereo: false });
    const { channels, hasMappings } = build([{ id: 'A', channel: 1, threshold: 5 }, { id: 'B', channel: 3, threshold: 5 }]);
    expect(hasMappings).toBe(true);
    expect(channels.map(c => [c.label, c.index])).toEqual([['PLAYER A', 0], ['PLAYER B', 2], ['MIC', 8]]);
    expect(channels[0].status).toBe('open');
    expect(channels[1].status).toBe('unknown');
  });

  it('shows a mapping on a player channel only once, as the player', () => {
    mappings.push({ channel: 1, description: 'mAirList A', threshold: 10, isStereo: true });
    const { channels } = build([{ id: 'A', channel: 1, threshold: 5 }]);
    expect(channels.map(c => c.label)).toEqual(['PLAYER A']);
  });

  it('without the playout in use the mapped channels stay as they were', () => {
    const { channels, hasMappings } = build([]);
    expect(hasMappings).toBe(false);
    expect(channels.map(c => c.label)).toEqual(['CH 1', 'CH 2', 'CH 3', 'CH 4']);
  });

  it('shows at most six channels', () => {
    for (let channel = 9; channel <= 12; channel++) mappings.push({ channel, description: `M${channel}`, threshold: 10, isStereo: false });
    const { channels } = build([{ id: 'A', channel: 1, threshold: 5 }, { id: 'B', channel: 3, threshold: 5 }, { id: 'C', channel: 5, threshold: 5 }]);
    expect(channels).toHaveLength(6);
  });
});
