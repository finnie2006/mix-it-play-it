import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaylistItem } from '@/lib/playout/model';
import type { HourFormat } from '@/lib/playout/planner';
import { CatalogService } from './catalogService';
import { PlannerService } from './plannerService';

const START = new Date(2026, 11, 2, 14).getTime();
const HOUR = 3600_000;
const entry = (path: string): LibraryEntry => ({ path, title: path, artist: path, album: '', genre: '', year: null, duration: 300, mtimeMs: 0, size: 10 });
const catalog = { load: vi.fn(), save: vi.fn(), playStats: vi.fn(), history: vi.fn(), exportCsv: vi.fn() };
const planner = { load: vi.fn(), save: vi.fn(), recent: vi.fn(), days: vi.fn(), loadDay: vi.fn(), saveDay: vi.fn(), deleteDay: vi.fn() };
/** What is on disk. */
let stored: Record<string, unknown> = {};
const format: HourFormat = { id: 'f', name: 'F', lines: [{ id: 'l', type: 'criteria', marks: {} }], reserve: 0 };
const request = (more = {}) => ({
  format, start: START, until: START + 200_000, entries: [entry('/a.mp3'), entry('/b.mp3')], playlist: [] as PlaylistItem[], decks: [], cuesOf: () => ({}), now: START - HOUR, ...more,
});
const service = () => new PlannerService(new CatalogService());
const settle = () => new Promise(resolve => setTimeout(resolve, 400));

beforeEach(() => {
  vi.resetAllMocks();
  catalog.load.mockResolvedValue(null);
  catalog.playStats.mockResolvedValue({});
  planner.load.mockResolvedValue(null);
  planner.save.mockResolvedValue(true);
  planner.recent.mockResolvedValue([]);
  stored = {};
  planner.days.mockImplementation(async () => Object.keys(stored).sort());
  planner.loadDay.mockImplementation(async (date: string) => stored[date] ?? null);
  planner.saveDay.mockImplementation(async (date: string, plan: unknown) => { stored[date] = JSON.parse(JSON.stringify(plan)); return true; });
  planner.deleteDay.mockImplementation(async (date: string) => { delete stored[date]; });
  vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { catalog, planner } });
});

describe('PlannerService', () => {
  it('saves formats and settings', async () => {
    const own = service();
    await own.load();
    own.saveFormat(format);
    own.saveFormat({ ...format, name: 'G' });
    await settle();
    expect(planner.save).toHaveBeenCalledTimes(1);
    expect(planner.save.mock.lastCall![0].formats).toMatchObject([{ id: 'f', name: 'G' }]);
    own.removeFormat('f');
    await settle();
    expect(planner.save.mock.lastCall![0].formats).toEqual([]);
  });

  it('never saves over formats it could not read', async () => {
    planner.load.mockRejectedValue(new Error('no access'));
    const own = service();
    await own.load();
    own.saveFormat(format);
    await settle();
    expect(planner.save).not.toHaveBeenCalled();
    expect(own.getState()).toMatchObject({ ready: false, error: 'no access' });
    expect(await own.backup()).toBeNull();
  });

  it('keeps away from what was on air lately and what is in the playlist', async () => {
    planner.recent.mockResolvedValue([{ at: START - HOUR, path: '/a.mp3', artist: 'x', title: '/a.mp3' }]);
    expect((await service().plan(request())).items.map(item => item.item.path)).toEqual(['/b.mp3']);
    planner.recent.mockResolvedValue([]);
    const playlist = [{ id: 'p', title: '/b.mp3', path: '/b.mp3', duration: 300 }];
    expect((await service().plan(request({ playlist }))).items.map(item => item.item.path)).toEqual(['/a.mp3']);
  });

  it('does not plan without the music database', async () => {
    catalog.load.mockRejectedValue(new Error('no access'));
    await expect(service().plan(request())).rejects.toThrow('no access');
  });

  it('puts a backup back and saves nothing after that', async () => {
    const own = service();
    await own.load();
    await own.restore({ formats: [format] });
    own.saveFormat({ ...format, id: 'other' });
    await settle();
    expect(planner.save).toHaveBeenCalledTimes(1);
    expect(planner.save.mock.lastCall![0].formats).toMatchObject([{ id: 'f' }]);
  });

  const entries = Array.from({ length: 40 }, (_, i) => entry(`/t${i}.mp3`));
  const day = { id: 'd', name: 'D', entries: [{ id: 'e', time: '23:00', mode: 'hard' as const, formatId: 'f' }] };
  const ready = async () => {
    const own = service();
    await own.load();
    own.saveFormat(format);
    return own;
  };

  it('plans a day, saves it, and keeps the next day away from it', async () => {
    const own = await ready();
    const first = await own.planDay({ ...request({ entries }), date: '2026-12-02', day });
    expect(own.getState().dates).toEqual(['2026-12-02']);
    expect((await own.loadDay('2026-12-02'))!.blocks[0].items).toHaveLength(12);
    const second = await own.planDay({ ...request({ entries }), date: '2026-12-03', day });
    const paths = (plan: typeof first) => plan.blocks.flatMap(block => block.items.map(({ item }) => item.path));
    expect(paths(second).filter(path => paths(first).includes(path))).toEqual([]);
    await own.deleteDay('2026-12-02');
    expect(own.getState().dates).toEqual(['2026-12-03']);
    expect(await own.loadDay('2026-12-02')).toBeNull();
  });

  it('can plan the same day again, as if it was not planned', async () => {
    const own = await ready();
    const few = entries.slice(0, 12);
    await own.planDay({ ...request({ entries: few }), date: '2026-12-02', day });
    const again = await own.planDay({ ...request({ entries: few }), date: '2026-12-02', day });
    expect(again.blocks[0].items.every(({ choice }) => !choice!.relaxed.includes('title'))).toBe(true);
  });

  it('never replaces a planned day by an empty one', async () => {
    const own = await ready();
    await own.planDay({ ...request({ entries }), date: '2026-12-02', day });
    await expect(own.planDay({ ...request({ entries: [] }), date: '2026-12-02', day })).rejects.toThrow('Nothing could be planned');
    expect((await own.loadDay('2026-12-02'))!.blocks[0].items).toHaveLength(12);
  });

  it('forgets a deleted day format on its weekdays', async () => {
    const own = await ready();
    own.saveDayFormat(day);
    own.setWeekday(2, 'd');
    expect(own.getState().planner.weekdays[2]).toBe('d');
    own.removeDayFormat('d');
    expect(own.getState().planner).toMatchObject({ days: [], weekdays: Array(7).fill(null) });
  });
});
