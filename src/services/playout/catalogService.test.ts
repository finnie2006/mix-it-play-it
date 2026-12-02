import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogService } from './catalogService';

const entry = (path: string): LibraryEntry => ({ path, title: path, artist: 'Queen', album: '', genre: '', year: null, duration: 60, mtimeMs: 0, size: 10 });
const api = { load: vi.fn(), save: vi.fn(), playStats: vi.fn(), history: vi.fn(), exportCsv: vi.fn() };
const checkFiles = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  api.load.mockResolvedValue(null);
  api.save.mockResolvedValue(true);
  api.playStats.mockResolvedValue({});
  vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { catalog: api, playout: { checkFiles } } });
});
const saved = async () => {
  await vi.waitFor(() => expect(api.save).toHaveBeenCalled());
  return api.save.mock.lastCall![0];
};

describe('CatalogService', () => {
  it('saves changes with the file they belong to', async () => {
    const service = new CatalogService();
    await service.load();
    service.changeTracks([entry('/a.mp3')], { labels: { kind: { hit: true } } });
    service.setArtistSeparation('The Queen', 4);
    expect(await saved()).toMatchObject({ tracks: { '/a.mp3': { labels: { kind: ['hit'] }, file: { size: 10, duration: 60 } } }, artists: { queen: { separation: 4 } } });
  });

  it('never saves over a catalog it could not read', async () => {
    api.load.mockRejectedValue(new Error('no access'));
    const service = new CatalogService();
    await service.load();
    service.changeTracks([entry('/a.mp3')], { separation: 1 });
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(api.save).not.toHaveBeenCalled();
    expect(service.getState()).toMatchObject({ ready: false, error: 'no access' });
    expect(await service.backup()).toBeNull();
  });

  it('moves data along with a moved file, but leaves files on a missing drive alone', async () => {
    const file = { size: 10, duration: 60 };
    api.load.mockResolvedValue({ tracks: { '/old/a.mp3': { separation: 1, file }, '/outside/b.mp3': { separation: 2, file } } });
    checkFiles.mockResolvedValue(['/old/a.mp3']);
    const service = new CatalogService();
    await service.followMovedFiles([entry('/new/a.mp3'), entry('/new/b.mp3')]);
    expect(Object.keys(service.getState().catalog.tracks).sort()).toEqual(['/new/a.mp3', '/outside/b.mp3']);
    await saved();
  });

  it('counts what goes on air on top of the log', async () => {
    api.playStats.mockResolvedValue({ '/a.mp3': { last: 100, count: 3 } });
    const service = new CatalogService();
    await service.load();
    await vi.waitFor(() => expect(service.getState().stats['/a.mp3']).toBeTruthy());
    service.notePlayed('/a.mp3', 200);
    expect(service.getState().stats['/a.mp3']).toEqual({ last: 200, count: 4 });
  });

  it('puts a backup back and saves nothing after that', async () => {
    const service = new CatalogService();
    await service.load();
    await service.restore({ tracks: { '/a.mp3': { separation: 7 } } });
    expect(api.save.mock.lastCall![0].tracks).toEqual({ '/a.mp3': { separation: 7 } });
    service.changeTracks([entry('/b.mp3')], { separation: 1 });
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(api.save).toHaveBeenCalledTimes(1);
  });
});
