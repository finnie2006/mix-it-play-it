import { APP_MODE_KEY } from './appModeService';
import { SettingsService } from './settingsService';
import { playoutService } from './playout/playoutService';
import { catalogService } from './playout/catalogService';
import { plannerService } from './playout/plannerService';
import { adsService } from './playout/adsService';

/**
 * A backup of everything set up in the app: settings, scenes, and the playout with its
 * playlist, cartwall, outputs, mix points, music database, formats and commercials. Made by hand, and once a day by itself.
 */

const BACKUP_VERSION = '2.1';

/** Named fields of the backup file (as older versions wrote them) and where they are stored. */
const JSON_FIELDS = {
  silenceDetection: 'silence-detection-config',
  channelNames: 'channel-names',
  cloudSyncSettings: 'cloud-sync-settings',
  advancedSettings: 'advancedSettings',
  scenes: 'mixer-scenes',
} as const;

/** Further stored values, kept as they are. */
const PLAIN_KEYS = [
  APP_MODE_KEY, 'ui-language', 'timeSettings', 'playout-layout', 'playout-library-view',
  'vuMeter_micChannels', 'vuMeter_showStereoFaderMappings', 'channelProcessingSettings',
  'ui-appearance', 'dashboard-board', 'presenter-notes',
];

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};

export const createBackup = async () => ({
  coreSettings: SettingsService.loadSettings(),
  ...Object.fromEntries(Object.entries(JSON_FIELDS).map(([field, key]) => [field, readJson(key)])),
  colorScheme: localStorage.getItem('color-scheme'),
  storage: Object.fromEntries(PLAIN_KEYS.flatMap(key => {
    const value = localStorage.getItem(key);
    return value === null ? [] : [[key, value]];
  })),
  playout: await playoutService.backupData(),
  catalog: await catalogService.backup().catch(() => null),
  planner: await plannerService.backup().catch(() => null),
  ads: await adsService.backup().catch(() => null),
  playlists: await window.electronAPI?.playlists?.all().catch(() => []) ?? [],
  backupDate: new Date().toISOString(),
  backupVersion: BACKUP_VERSION,
});

/**
 * Puts a backup back (also one from an older version, which has no playout: that then stays
 * as it is). The window has to reload after this. Throws, with nothing changed, when the
 * file is not a backup.
 */
export const restoreBackup = async (json: string) => {
  const backup: unknown = JSON.parse(json);
  if (!isObject(backup)) throw new Error('This is not a settings backup');
  // Oldest format: only the core settings, without anything around them
  const core = backup.backupVersion ? backup.coreSettings : backup;
  if (!isObject(core) || !isObject(core.radioSoftware) || !Array.isArray(core.faderMappings)) {
    throw new Error('This is not a settings backup');
  }
  // First what can fail: the playout saves nothing any more once it is restored
  if (Array.isArray(backup.playlists)) {
    for (const list of backup.playlists as unknown[]) {
      if (isObject(list) && typeof list.name === 'string' && Array.isArray(list.items)) await window.electronAPI?.playlists?.save(list.name, list.items);
    }
  }
  if (isObject(backup.catalog)) await catalogService.restore(backup.catalog);
  if (isObject(backup.planner)) await plannerService.restore(backup.planner);
  if (isObject(backup.ads)) await adsService.restore(backup.ads);
  if (isObject(backup.playout)) await playoutService.restoreData(backup.playout);
  SettingsService.saveSettings(core as unknown as ReturnType<typeof SettingsService.loadSettings>);
  if (!backup.backupVersion) return;
  for (const [field, key] of Object.entries(JSON_FIELDS)) {
    if (backup[field]) localStorage.setItem(key, JSON.stringify(backup[field]));
  }
  if (typeof backup.colorScheme === 'string') localStorage.setItem('color-scheme', backup.colorScheme);
  if (isObject(backup.storage)) {
    for (const key of PLAIN_KEYS) {
      const value = backup.storage[key];
      if (typeof value === 'string') localStorage.setItem(key, value);
    }
  }
};

const FIRST_CHECK_MS = 60_000;
const CHECK_MS = 60 * 60 * 1000;

/** Saves today's backup when there is none yet. An app that was never set up has nothing to save. */
export const backupToday = async () => {
  const api = window.electronAPI?.backup;
  if (!api) return;
  if (localStorage.getItem('xair-controller-settings') === null && localStorage.getItem('playout-settings') === null) return;
  try {
    if (await api.hasToday()) return;
    await api.saveToday(JSON.stringify(await createBackup()));
  } catch (error) {
    console.error('Daily backup failed:', error);
  }
};

/** Keeps the daily backups going; returns a function that stops it. */
export const startDailyBackup = () => {
  const first = setTimeout(() => void backupToday(), FIRST_CHECK_MS);
  const timer = setInterval(() => void backupToday(), CHECK_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
};
