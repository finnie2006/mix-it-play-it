import { mkdtemp, readdir, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { hasBackupOf, KEEP_BACKUPS, saveBackupOf } from '../../electron/backupFiles.js';
import { createBackup, restoreBackup } from './backupService';
import { PlayoutService, playoutService } from './playout/playoutService';
import { SettingsService } from './settingsService';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

vi.stubGlobal('window', { addEventListener: () => {} });

describe('backup', () => {
  it('refuses a file that is not a backup, and changes nothing', async () => {
    SettingsService.saveSettings(SettingsService.loadSettings());
    const before = localStorage.getItem('xair-controller-settings');
    for (const json of ['[]', '{"a":1}', '{"backupVersion":"2.1"}', 'nonsense']) {
      await expect(restoreBackup(json)).rejects.toThrow();
    }
    expect(localStorage.getItem('xair-controller-settings')).toBe(before);
  });

  it('reads the oldest format (only the core settings)', async () => {
    const settings = SettingsService.loadSettings();
    settings.mainLR = { label: 'OLD' };
    await restoreBackup(JSON.stringify(settings));
    expect(SettingsService.loadSettings().mainLR?.label).toBe('OLD');
  });

  it('leaves the playout working when the saved playlists cannot be put back', async () => {
    vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { playlists: { all: async () => [], save: async () => { throw new Error('disk full'); } } } });
    const json = JSON.stringify({ ...(await createBackup()), playlists: [{ name: 'x', items: [] }] });
    await expect(restoreBackup(json)).rejects.toThrow('disk full');
    playoutService.setFadeOutSeconds(7);
    expect(new PlayoutService().getSettings().fadeOutSeconds).toBe(7);
    vi.stubGlobal('window', { addEventListener: () => {} });
  });

  // Last: the playout no longer saves after a restore (the window reloads)
  it('brings back the playout, and nothing overwrites it before the reload', async () => {
    playoutService.addToPlaylist([{ id: 'one', title: 'One', path: '/m/one.mp3' }]);
    playoutService.setCues({ id: 'one', title: 'One', path: '/m/one.mp3' }, { cueIn: 2 }, 100);
    localStorage.setItem('ui-language', 'nl');
    const json = JSON.stringify(await createBackup());
    playoutService.clearPlaylist();
    localStorage.clear();

    await restoreBackup(json);
    playoutService.addToPlaylist([{ id: 'late', title: 'Late', path: '/m/late.mp3' }]);
    const after = new PlayoutService();
    expect(after.getSettings().playlist.map(p => p.id)).toEqual(['one']);
    expect(after.getCues({ id: 'one', path: '/m/one.mp3' }).cueIn).toBe(2);
    expect(localStorage.getItem('ui-language')).toBe('nl');
  });
});

describe('daily backup files', () => {
  it('keeps one per day, and the last ones', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mipi-backup-'));
    try {
      const day = (n: number) => new Date(2026, 0, n, 12);
      expect(await hasBackupOf(dir, day(1))).toBe(false);
      for (let n = 1; n <= KEEP_BACKUPS + 2; n++) await saveBackupOf(dir, day(n), `{"n":${n}}`);
      expect(await hasBackupOf(dir, day(KEEP_BACKUPS + 2))).toBe(true);
      const names = (await readdir(dir)).sort();
      expect(names).toHaveLength(KEEP_BACKUPS);
      expect(names[0]).toBe('backup-2026-01-03.json');
      expect(await readFile(join(dir, names[0]), 'utf8')).toBe('{"n":3}');
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
