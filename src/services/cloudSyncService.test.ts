import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudSyncService, SyncConfig, generateApiKey } from './cloudSyncService';

const KEY = '0123456789abcdef0123456789abcdef';

function clientService() {
  localStorage.setItem('cloud-sync-settings', JSON.stringify({
    enabled: true, mode: 'client', syncUrl: 'http://studio2:8081', apiKey: KEY, autoSync: false,
  }));
  return new CloudSyncService();
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('cloud sync upload', () => {
  it('sends the real app settings and never the end-user password', async () => {
    localStorage.setItem('xair-controller-settings', JSON.stringify({ faderMappings: [{ channel: 9 }] }));
    localStorage.setItem('color-scheme', 'ocean');
    localStorage.setItem('advancedSettings', JSON.stringify({
      autoConnectIP: '10.0.0.2', passwordProtectionEnabled: true, passwordHash: 'h', passwordSalt: 's', password: 'old',
    }));
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await clientService().syncToCloud();

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body) as SyncConfig;
    expect(body.data.appSettings).toEqual({ faderMappings: [{ channel: 9 }] });
    expect(body.data.colorScheme).toBe('ocean');
    expect(body.data.advancedSettings).toEqual({ autoConnectIP: '10.0.0.2' });
  });
});

describe('cloud sync download', () => {
  const remote: SyncConfig = {
    id: 'studio2', name: 'Studio 2', lastModified: 1,
    data: {
      appSettings: { faderMappings: [{ channel: 3 }] },
      advancedSettings: { autoConnectIP: '10.0.0.9', passwordProtectionEnabled: false },
    },
  };

  it('replaces settings but keeps this computer\'s password, with a backup', async () => {
    localStorage.setItem('xair-controller-settings', JSON.stringify({ faderMappings: [{ channel: 9 }] }));
    localStorage.setItem('advancedSettings', JSON.stringify({ passwordProtectionEnabled: true, passwordHash: 'h', passwordSalt: 's' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => remote }));
    const service = clientService();

    expect(await service.syncFromCloud('studio2')).toBe(true);
    expect(JSON.parse(localStorage.getItem('xair-controller-settings')!)).toEqual({ faderMappings: [{ channel: 3 }] });
    expect(JSON.parse(localStorage.getItem('advancedSettings')!)).toEqual({
      autoConnectIP: '10.0.0.9', passwordProtectionEnabled: true, passwordHash: 'h', passwordSalt: 's',
    });
    expect(service.getBackupInfo()?.sourceName).toBe('Studio 2');

    service.restoreBackup();
    expect(JSON.parse(localStorage.getItem('xair-controller-settings')!)).toEqual({ faderMappings: [{ channel: 9 }] });
  });

  it('changes nothing when the server answers with garbage', async () => {
    localStorage.setItem('xair-controller-settings', '{"faderMappings":[]}');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hello: 'world' }) }));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await clientService().syncFromCloud()).toBe(false);
    expect(localStorage.getItem('xair-controller-settings')).toBe('{"faderMappings":[]}');
  });
});

describe('API key', () => {
  it('generates 32 random hex characters', () => {
    const a = generateApiKey();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(generateApiKey()).not.toBe(a);
  });

  it('refuses to enable sync with a short key', async () => {
    const service = new CloudSyncService();
    await expect(service.saveSettings({ ...service.getSettings(), enabled: true, apiKey: 'short' })).rejects.toThrow('at least 16');
  });
});
