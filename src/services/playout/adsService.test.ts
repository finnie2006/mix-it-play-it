import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fullWeek } from '@/lib/playout/catalog';
import type { AdBlock, AdsDay, Campaign } from '@/lib/playout/ads';
import { AdsService } from './adsService';

// A Wednesday
const DATE = '2026-12-02';
const MORNING = new Date(2026, 11, 2, 6).getTime();
const block: AdBlock = { id: 'b', name: 'Half', offset: 29 * 60, mode: 'slide', hours: fullWeek(), maxItems: 6, maxSeconds: 0, jingles: {} };
const campaign = (id: string, extra: Partial<Campaign> = {}): Campaign => ({
  id, name: id, advertiserId: 'a', voices: [], position: 'none', placement: 'spread',
  from: DATE, until: '2026-12-03', skip: [], total: 6, hours: fullWeek(), blocks: [], spots: [{ path: `/${id}.mp3`, title: id, duration: 30 }], ...extra,
});
const ads = { load: vi.fn(), save: vi.fn(), days: vi.fn(), loadDay: vi.fn(), saveDay: vi.fn(), deleteDay: vi.fn() };
/** What is on disk. */
let stored: Record<string, unknown> = {};
const settle = () => new Promise(resolve => setTimeout(resolve, 400));
const ready = async (data: object = { blocks: [block], advertisers: [{ id: 'a', name: 'Bakker', sectors: [] }], campaigns: [campaign('c')] }) => {
  ads.load.mockResolvedValue(data);
  const service = new AdsService();
  await service.load();
  return service;
};
const spotsOf = (id: string) => Object.values(stored).flatMap(day => (day as AdsDay).blocks.flatMap(b => b.items)).filter(i => i.campaignId === id);

beforeEach(() => {
  vi.resetAllMocks();
  stored = {};
  ads.save.mockResolvedValue(true);
  ads.days.mockImplementation(async () => Object.keys(stored).sort());
  ads.loadDay.mockImplementation(async (date: string) => stored[date] ?? null);
  ads.saveDay.mockImplementation(async (date: string, day: unknown) => { stored[date] = JSON.parse(JSON.stringify(day)); return true; });
  ads.deleteDay.mockImplementation(async (date: string) => { delete stored[date]; });
  vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { ads } });
});

describe('AdsService', () => {
  it('saves what is edited, once', async () => {
    const service = await ready();
    service.saveCampaign(campaign('d'));
    service.saveCampaign(campaign('d', { name: 'Kerst' }));
    await settle();
    expect(ads.save).toHaveBeenCalledTimes(1);
    expect(ads.save.mock.lastCall![0].campaigns.map((c: Campaign) => c.name)).toEqual(['c', 'Kerst']);
  });

  it('never saves over data it could not read', async () => {
    ads.load.mockRejectedValue(new Error('no access'));
    const service = new AdsService();
    await service.load();
    service.saveCampaign(campaign('d'));
    await settle();
    expect(ads.save).not.toHaveBeenCalled();
    expect(service.getState()).toMatchObject({ ready: false, error: 'no access' });
    expect(await service.backup()).toBeNull();
    await expect(service.plan()).rejects.toThrow('no access');
  });

  it('keeps an advertiser that still has campaigns, and frees campaigns of a removed block', async () => {
    const service = await ready({ blocks: [block, { ...block, id: 'b2' }], advertisers: [{ id: 'a', name: 'A' }], campaigns: [campaign('c', { blocks: ['b'] })] });
    expect(service.removeAdvertiser('a')).toBe(false);
    service.removeBlock('b');
    expect(service.getState().ads.campaigns[0].blocks).toEqual([]);
    await settle();
  });

  it('plans and saves only the days that changed', async () => {
    const service = await ready();
    const reports = await service.plan(undefined, MORNING);
    expect(reports).toMatchObject([{ campaignId: 'c', wanted: 6, planned: 6 }]);
    expect(Object.keys(stored)).toEqual([DATE, '2026-12-03']);
    expect(service.getState()).toMatchObject({ planning: false, reports });
    ads.saveDay.mockClear();
    // The same again: only what came after the moment is planned again
    await service.plan(['c'], MORNING);
    expect(spotsOf('c')).toHaveLength(6);
  });

  it('counts what was planned before, also on earlier days', async () => {
    const service = await ready();
    await service.plan(undefined, MORNING);
    const before = spotsOf('c').length;
    // The next day: the first day stays and counts
    await service.plan(['c'], new Date(2026, 11, 3, 0, 0).getTime());
    expect(spotsOf('c')).toHaveLength(before);
  });

  it('takes a removed campaign out of what is still to come, also what was put in by hand', async () => {
    const service = await ready();
    await service.plan(undefined, MORNING);
    const day = (await service.loadDay('2026-12-03'))!;
    day.blocks[0].items.push({ campaignId: 'c', spot: 0, manual: true });
    await service.saveDay(day);
    await service.removeCampaign('c', new Date(2026, 11, 2, 23, 59).getTime());
    // What came before that moment stays
    expect(spotsOf('c').length).toBeGreaterThan(0);
    expect((stored['2026-12-03'] as AdsDay | undefined)?.blocks ?? []).toEqual([]);
    expect(service.getState().ads.campaigns).toEqual([]);
    await settle();
    expect(ads.save.mock.lastCall![0].campaigns).toEqual([]);
  });

  it('removes a day without commercials', async () => {
    const service = await ready();
    stored[DATE] = { version: 1, date: DATE, blocks: [] };
    await service.saveDay({ version: 1, date: DATE, blocks: [] });
    expect(stored[DATE]).toBeUndefined();
  });

  it('backs up the data and the schedule from today, and puts it back', async () => {
    const service = await ready();
    await service.plan(undefined, MORNING);
    stored['2026-11-01'] = { version: 1, date: '2026-11-01', blocks: [{ blockId: 'b', hour: 1, items: [{ campaignId: 'old', spot: 0 }] }] };
    const backup = (await service.backup(MORNING))!;
    expect(backup.ads.campaigns.map(c => c.id)).toEqual(['c']);
    expect(backup.days.map(day => day.date)).toEqual([DATE, '2026-12-03']);

    stored = {};
    const other = await ready({});
    await other.restore(JSON.parse(JSON.stringify(backup)));
    expect(ads.save.mock.lastCall![0].campaigns.map((c: Campaign) => c.id)).toEqual(['c']);
    expect(Object.keys(stored)).toEqual([DATE, '2026-12-03']);
    // Nothing overwrites it before the window reloads
    ads.save.mockClear();
    other.saveCampaign(campaign('x'));
    await settle();
    expect(ads.save).not.toHaveBeenCalled();
  });
});
