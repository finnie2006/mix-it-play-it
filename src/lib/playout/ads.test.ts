import { describe, expect, it } from 'vitest';
import { fullWeek, setHours } from './catalog';
import {
  AdBlock, AdSchedule, AdsData, AdsDay, Advertiser, Campaign, ScheduledSpot, adsDayFrom, adsFrom, availability, blockTime, breakItems, breakSeconds,
  campaignOn, campaignSlots, dailyCounts, defaultAdSettings, defaultPlanOrder, freshBreak, orderBlock, planBreaks, planCampaigns, spreadCount,
} from './ads';

// A Wednesday
const DATE = '2026-12-02';
const MIDNIGHT = new Date(2026, 11, 2).getTime();
const HOUR = 3600_000;

const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const audio = (path: string, duration = 30) => ({ path, title: path, duration });
const block = (id: string, offset: number, extra: Partial<AdBlock> = {}): AdBlock => ({
  id, name: id, offset, mode: 'slide', hours: fullWeek(), maxItems: 6, maxSeconds: 0, jingles: {}, ...extra,
});
const advertiser = (id: string, sectors: string[] = []): Advertiser => ({ id, name: id, sectors });
const campaign = (id: string, extra: Partial<Campaign> = {}): Campaign => ({
  id, name: id, advertiserId: id, voices: [], position: 'none', placement: 'spread',
  from: DATE, until: DATE, skip: [], total: 10, hours: fullWeek(), blocks: [], spots: [audio(`${id}.mp3`)], ...extra,
});
const data = (blocks: AdBlock[], campaigns: Campaign[], advertisers?: Advertiser[], settings = defaultAdSettings()): AdsData => ({
  version: 1, blocks, campaigns, settings, advertisers: advertisers ?? campaigns.map(c => advertiser(c.advertiserId)),
});
const plan = (input: AdsData, days = new Map<string, AdsDay>(), after = -Infinity, ids = input.campaigns.map(c => c.id)) => {
  const result = planCampaigns({ data: input, days, campaignIds: ids, after, random: seeded() });
  return { ...result, days };
};
const countOf = (days: Map<string, AdsDay>, campaignId: string) =>
  [...days.values()].flatMap(day => day.blocks.flatMap(b => b.items)).filter(item => item.campaignId === campaignId).length;
const hoursOf = (days: Map<string, AdsDay>, date: string, campaignId: string) =>
  (days.get(date)?.blocks ?? []).filter(b => b.items.some(i => i.campaignId === campaignId)).map(b => b.hour);

describe('stored commercials', () => {
  it('reads back what was stored and leaves out what is malformed', () => {
    const stored = adsFrom({
      blocks: [
        { id: 'b1', name: ' Na het nieuws ', offset: 60, mode: 'soft', maxItems: 8, maxSeconds: 180, jingles: { start: { path: '/j/start.mp3', title: 'Start', duration: 4 } } },
        { id: 'b6', offset: 3600, mode: 'fill' },
        { id: 'b2', offset: 3600, mode: 'slide' },
        { id: 'b1', offset: 10 },
        { name: 'no id' },
      ],
      advertisers: [{ id: 'a', name: 'Bakker', sectors: ['Brood', 'Gebak', 'Taart'] }, { id: 'x' }],
      campaigns: [
        { id: 'c', name: 'Kerst', advertiserId: 'a', from: '2026-12-01', until: '2026-12-31', total: 100, placement: 'daily', position: 'last',
          blocks: ['b1', 'gone'], skip: ['2026-12-25', '2027-01-05', 'nonsense'], voices: ['Jan', 'Piet', 'Kees'], fromHour: 7, untilHour: 18,
          spots: [{ path: '/ads/kerst.mp3', title: 'Kerst', duration: 25, reminder: { path: '/ads/kort.mp3', duration: 5 } }, { title: 'no path' }] },
        { id: 'late', name: 'Wrong way', from: '2026-12-31', until: '2026-12-01' },
        { id: 'long', name: 'Two years', from: '2026-01-01', until: '2027-12-31' },
      ],
      settings: { maxPerHour: 12, sectorConflicts: true },
    });
    expect(stored.blocks.map(b => [b.id, b.name, b.offset, b.mode])).toEqual([
      ['b1', 'Na het nieuws', 60, 'soft'], ['b6', 'b6', 3600, 'fill'], ['b2', 'b2', 3599, 'slide'],
    ]);
    expect(stored.blocks[0]).toMatchObject({ maxItems: 8, maxSeconds: 180, jingles: { start: { path: '/j/start.mp3', duration: 4 } } });
    expect(stored.advertisers).toEqual([{ id: 'a', name: 'Bakker', sectors: ['Brood', 'Gebak'] }]);
    expect(stored.campaigns.map(c => c.id)).toEqual(['c', 'long']);
    const [kerst, long] = stored.campaigns;
    expect(kerst).toMatchObject({
      placement: 'daily', position: 'last', blocks: ['b1'], skip: ['2026-12-25'], voices: ['Jan', 'Piet'], fromHour: 7, untilHour: 18, total: 100,
    });
    expect(kerst.spots).toEqual([{ path: '/ads/kerst.mp3', title: 'Kerst', duration: 25, reminder: { path: '/ads/kort.mp3', title: '/ads/kort.mp3', duration: 5 } }]);
    // A year at most: 366 days
    expect(long.until).toBe('2027-01-01');
    expect(stored.settings).toEqual({ maxPerHour: 12, sectorConflicts: true, voiceConflicts: false });
    expect(adsFrom(null)).toEqual({ version: 1, blocks: [], advertisers: [], campaigns: [], settings: defaultAdSettings() });
  });

  it('reads a stored day, also with campaigns that are gone', () => {
    const day = adsDayFrom({ date: DATE, blocks: [
      { blockId: 'b2', hour: 9, items: [{ campaignId: 'gone', spot: 3, manual: true }, { spot: 1 }] },
      { blockId: 'b1', hour: 7, items: [{ campaignId: 'c' }] },
      { blockId: 'b1', hour: 7, items: [{ campaignId: 'twice' }] },
      { blockId: 'b1', hour: 25, items: [{ campaignId: 'c' }] },
      { blockId: 'b3', hour: 8, items: [] },
    ] });
    expect(day).toEqual({ version: 1, date: DATE, blocks: [
      { blockId: 'b1', hour: 7, items: [{ campaignId: 'c', spot: 0 }] },
      { blockId: 'b2', hour: 9, items: [{ campaignId: 'gone', spot: 3, manual: true }] },
    ] });
    expect(adsDayFrom({ date: '2026-02-30', blocks: [] })).toBeNull();
  });
});

describe('times', () => {
  it('puts a block on its minute of the hour, a fill block where it ends', () => {
    expect(blockTime(block('b', 29 * 60), DATE, 9)).toBe(MIDNIGHT + 9 * HOUR + 29 * 60_000);
    expect(blockTime(block('b', 3600, { mode: 'fill' }), DATE, 9)).toBe(MIDNIGHT + 10 * HOUR);
  });

  it('keeps to the campaign: its dates, skipped days, first and last hour and hours of the week', () => {
    const c = campaign('c', {
      from: '2026-12-01', until: '2026-12-06', fromHour: 12, untilHour: 15, skip: ['2026-12-03'],
      hours: setHours(fullWeek(), [[2, 20]], false),
    });
    expect(campaignOn(c, '2026-11-30', 13)).toBe(false);
    expect(campaignOn(c, '2026-12-01', 11)).toBe(false);
    expect(campaignOn(c, '2026-12-01', 12)).toBe(true);
    expect(campaignOn(c, DATE, 20)).toBe(false);
    expect(campaignOn(c, DATE, 21)).toBe(true);
    expect(campaignOn(c, '2026-12-03', 13)).toBe(false);
    expect(campaignOn(c, '2026-12-06', 14)).toBe(true);
    expect(campaignOn(c, '2026-12-06', 15)).toBe(false);
  });

  it('lists the blocks a campaign may be in, in order of time and after a moment', () => {
    const blocks = [block('b30', 29 * 60), block('b0', 60, { hours: setHours(Array(7).fill(0), [[2, 7], [2, 8]], true) })];
    const c = campaign('c', { fromHour: 7, untilHour: 9 });
    expect(campaignSlots(c, blocks).map(s => `${s.hour}:${s.blockId}`)).toEqual(['7:b0', '7:b30', '8:b0', '8:b30']);
    expect(campaignSlots({ ...c, blocks: ['b30'] }, blocks).map(s => `${s.hour}:${s.blockId}`)).toEqual(['7:b30', '8:b30']);
    expect(campaignSlots(c, blocks, MIDNIGHT + 8 * HOUR).map(s => `${s.hour}:${s.blockId}`)).toEqual(['8:b0', '8:b30']);
    expect(availability(c, blocks)).toEqual({ blocks: 4, days: 1 });
  });

  it('spreads a number evenly', () => {
    expect(spreadCount(100, 12).reduce((a, b) => a + b)).toBe(100);
    expect(new Set(spreadCount(100, 12))).toEqual(new Set([8, 9]));
    expect(spreadCount(3, 6)).toEqual([0, 1, 0, 1, 0, 1]);
    expect(spreadCount(5, 0)).toEqual([]);
    const counts = dailyCounts(campaign('c', { from: '2026-12-01', until: '2026-12-10', skip: ['2026-12-05'], total: 20 }));
    expect(counts.size).toBe(9);
    expect([...counts.values()].reduce((a, b) => a + b)).toBe(20);
  });
});

describe('planning campaigns', () => {
  const hourly = [block('b', 29 * 60)];

  it('spreads a campaign evenly over the blocks it may be in', () => {
    const { reports, days } = plan(data(hourly, [campaign('c', { total: 6 })]));
    expect(reports[0]).toMatchObject({ wanted: 6, planned: 6 });
    expect(hoursOf(days, DATE, 'c')).toEqual([2, 6, 10, 14, 18, 22]);
  });

  it('plans the same number every day with placement daily', () => {
    const c = campaign('c', { placement: 'daily', from: DATE, until: '2026-12-04', total: 9, fromHour: 8, untilHour: 20 });
    const { days } = plan(data(hourly, [c]));
    expect([DATE, '2026-12-03', '2026-12-04'].map(date => hoursOf(days, date, 'c').length)).toEqual([3, 3, 3]);
    // The first day from 8 on, the last until 20
    expect(Math.min(...hoursOf(days, DATE, 'c'))).toBeGreaterThanOrEqual(8);
    expect(Math.max(...hoursOf(days, '2026-12-04', 'c'))).toBeLessThan(20);
  });

  it('keeps competitors and the same voice out of one block, unless allowed', () => {
    const one = [block('b', 29 * 60, { hours: setHours(Array(7).fill(0), [[2, 9]], true) })];
    const garages = [advertiser('vw', ['Auto']), advertiser('kia', ['auto']), advertiser('bakker', ['Brood'])];
    const campaigns = [campaign('vw', { total: 1 }), campaign('kia', { total: 1 }), campaign('bakker', { total: 1, voices: ['Jan'] }), campaign('bakker2', { advertiserId: 'x', total: 1, voices: ['jan'] })];
    const strict = plan(data(one, campaigns, [...garages, advertiser('x')]));
    expect(strict.reports.map(r => [r.campaignId, r.planned])).toEqual([['vw', 1], ['kia', 0], ['bakker', 1], ['bakker2', 0]]);
    expect(strict.reports[1].conflicts).toEqual({ sector: 1 });
    expect(strict.reports[3].conflicts).toEqual({ voice: 1 });
    const loose = plan(data(one, campaigns, [...garages, advertiser('x')], { ...defaultAdSettings(), sectorConflicts: true, voiceConflicts: true }));
    expect(loose.reports.map(r => r.planned)).toEqual([1, 1, 1, 1]);
  });

  it('keeps two campaigns of one advertiser apart', () => {
    const one = [block('b', 29 * 60, { hours: setHours(Array(7).fill(0), [[2, 9]], true) })];
    const { reports } = plan(data(one, [campaign('a', { total: 1 }), campaign('b', { advertiserId: 'a', total: 1 })], [advertiser('a')]));
    expect(reports.map(r => r.planned)).toEqual([1, 0]);
  });

  it('keeps to the most commercials per block, per hour and the longest block', () => {
    const two = [block('b0', 60, { maxItems: 2 }), block('b30', 29 * 60, { maxSeconds: 70, jingles: { start: audio('start', 5), end: audio('end', 5) } })];
    const campaigns = ['a', 'b', 'c', 'd'].map(id => campaign(id, { total: 24 }));
    const settings = { ...defaultAdSettings(), maxPerHour: 3 };
    const { days } = plan(data(two, campaigns, undefined, settings));
    const blocks = days.get(DATE)!.blocks;
    const all = new Map(campaigns.map(c => [c.id, c]));
    for (const b of blocks) {
      if (b.blockId === 'b0') expect(b.items.length).toBeLessThanOrEqual(2);
      else expect(breakSeconds(b, two[1], all)).toBeLessThanOrEqual(70);
    }
    for (let hour = 0; hour < 24; hour++) {
      expect(blocks.filter(b => b.hour === hour).reduce((sum, b) => sum + b.items.length, 0)).toBeLessThanOrEqual(3);
    }
  });

  it('only one first and one last per block', () => {
    const one = [block('b', 29 * 60, { hours: setHours(Array(7).fill(0), [[2, 9]], true) })];
    const { reports } = plan(data(one, [campaign('a', { total: 1, position: 'first' }), campaign('b', { total: 1, position: 'first' }), campaign('c', { total: 1, position: 'last' })]));
    expect(reports.map(r => r.planned)).toEqual([1, 0, 1]);
    expect(reports[1].conflicts).toEqual({ position: 1 });
  });

  it('plans filler campaigns last, in the emptiest blocks', () => {
    const blocks = [block('b', 29 * 60, { hours: setHours(Array(7).fill(0), [[2, 9], [2, 10], [2, 11]], true) })];
    const filler = campaign('promo', { placement: 'filler', total: 2 });
    const regular = ['a', 'b'].map(id => campaign(id, { total: 1, fromHour: 9, untilHour: 10 }));
    const { days, reports } = plan(data(blocks, [filler, ...regular]));
    expect(reports.map(r => r.campaignId)).toEqual(['a', 'b', 'promo']);
    expect(hoursOf(days, DATE, 'promo')).toEqual([10, 11]);
  });

  it('orders by end date by default, filler campaigns last', () => {
    const order = defaultPlanOrder([
      campaign('late', { until: '2026-12-20' }), campaign('promo', { placement: 'filler', until: '2026-12-03' }), campaign('soon', { until: '2026-12-05' }),
    ]);
    expect(order.map(c => c.id)).toEqual(['soon', 'late', 'promo']);
  });

  it('leaves manual campaigns alone and keeps commercials put there by hand', () => {
    const days = new Map<string, AdsDay>([[DATE, { version: 1, date: DATE, blocks: [{ blockId: 'b', hour: 3, items: [{ campaignId: 'c', spot: 0, manual: true }] }] }]]);
    const result = plan(data(hourly, [campaign('c', { total: 4 }), campaign('m', { placement: 'manual' })]), days);
    expect(countOf(result.days, 'c')).toBe(4);
    expect(hoursOf(result.days, DATE, 'c')).toContain(3);
    expect(countOf(result.days, 'm')).toBe(0);
  });

  it('plans again only after a moment, counting what has been', () => {
    const c = campaign('c', { total: 6 });
    const first = plan(data(hourly, [c]));
    const noon = MIDNIGHT + 12 * HOUR;
    const before = hoursOf(first.days, DATE, 'c').filter(hour => hour < 12);
    const again = plan(data(hourly, [{ ...c, total: 8 }]), first.days, noon);
    expect(hoursOf(again.days, DATE, 'c').filter(hour => hour < 12)).toEqual(before);
    expect(again.reports[0].wanted).toBe(8 - before.length);
    expect(countOf(again.days, 'c')).toBe(8);
    // Changed only today
    expect(again.changed).toEqual([DATE]);
  });

  it('takes a campaign out when it is planned with none', () => {
    const c = campaign('c', { total: 6 });
    const first = plan(data(hourly, [c]));
    const again = plan(data(hourly, [{ ...c, total: 0 }]), first.days);
    expect(countOf(again.days, 'c')).toBe(0);
    expect(again.days.get(DATE)!.blocks).toEqual([]);
  });

  it('takes the spots in turn', () => {
    const c = campaign('c', { total: 5, spots: [audio('one'), audio('two'), audio('one')] });
    const { days } = plan(data(hourly, [c]));
    const spots = days.get(DATE)!.blocks.flatMap(b => b.items).map(i => i.spot);
    expect(spots).toEqual([0, 1, 2, 0, 1]);
  });

  it('says why nothing could be planned', () => {
    const { reports } = plan(data(hourly, [campaign('none', { spots: [] }), campaign('closed', { hours: Array(7).fill(0) })]));
    expect(reports.map(r => r.problem)).toEqual(['spots', 'blocks']);
  });
});

describe('a block on air', () => {
  const campaigns = new Map([
    ['first', campaign('first', { position: 'first' })],
    ['last', campaign('last', { position: 'last' })],
    ['end', campaign('end', { position: 'end' })],
    ['begin', campaign('begin', { position: 'begin' })],
    ['any', campaign('any')],
    ['remind', campaign('remind', { spots: [{ ...audio('main', 20), reminder: audio('short', 5) }] })],
  ]);
  const item = (campaignId: string): ScheduledSpot => ({ campaignId, spot: 0 });

  it('puts the commercials in order of their position', () => {
    const order = orderBlock(['last', 'any', 'end', 'first', 'begin'].map(item), campaigns, seeded());
    expect(order.map(i => i.campaignId)).toEqual(['first', 'begin', 'any', 'end', 'last']);
  });

  it('puts a campaign with a reminder towards the beginning', () => {
    for (let seed = 1; seed < 20; seed++) {
      const order = orderBlock(['end', 'remind', 'any'].map(item), campaigns, seeded(seed)).map(i => i.campaignId);
      expect(order.indexOf('remind')).toBeLessThan(order.indexOf('end'));
    }
  });

  it('plays jingles around and between the commercials, reminders last', () => {
    const definition = block('b', 0, { jingles: { start: audio('start', 3), between: audio('tick', 1), end: audio('end', 3) } });
    const scheduled = { blockId: 'b', hour: 9, items: ['remind', 'any', 'gone'].map(item) };
    const items = breakItems(scheduled, definition, campaigns);
    expect(items.map(i => `${i.kind}:${i.path}`)).toEqual([
      'jingle:start', 'spot:main', 'jingle:tick', 'spot:any.mp3', 'jingle:tick', 'reminder:short', 'jingle:end',
    ]);
    expect(items.find(i => i.kind === 'reminder')?.campaignId).toBe('remind');
    expect(breakSeconds(scheduled, definition, campaigns)).toBe(3 + 20 + 1 + 30 + 1 + 5 + 3);
  });

  it('is empty without commercials, also without jingles', () => {
    const definition = block('b', 0, { jingles: { start: audio('start', 3) } });
    expect(breakItems({ blockId: 'b', hour: 9, items: [item('gone')] }, definition, campaigns)).toEqual([]);
  });

  it('counts a reminder and the jingles in the length of a block', () => {
    const one = [block('b', 29 * 60, { maxSeconds: 60, hours: setHours(Array(7).fill(0), [[2, 9]], true), jingles: { start: audio('start', 5) } })];
    const c = campaign('remind', { total: 1, spots: [{ ...audio('main', 50), reminder: audio('short', 10) }] });
    const schedule = new AdSchedule(new Map(), data(one, [c]));
    expect(schedule.conflict(c, { date: DATE, blockId: 'b', hour: 9 })).toBe('length');
  });
});

describe('for the planner', () => {
  const morning = setHours(Array(7).fill(0), [[2, 7], [2, 8]], true);
  const blocks = [block('b', 29 * 60, { hours: morning, mode: 'soft', jingles: { start: audio('open', 3) } })];
  const c = campaign('c', { name: 'Kerst', advertiserId: 'bakker', spots: [{ ...audio('/ads/kerst.mp3', 25), title: 'Kerstbrood', reminder: audio('/ads/kort.mp3', 5) }] });
  const all = data(blocks, [c], [{ id: 'bakker', name: 'Bakkerij Jansen', sectors: [] }]);
  const day: AdsDay = { version: 1, date: DATE, blocks: [{ blockId: 'b', hour: 8, items: [{ campaignId: 'c', spot: 0 }] }] };

  it('gives every block of the date, the empty ones too, with its items tagged', () => {
    const breaks = planBreaks(DATE, day, all);
    expect(breaks.map(b => [b.ref.hour, b.mode, b.at, b.items.length])).toEqual([
      [7, 'soft', MIDNIGHT + 7 * HOUR + 29 * 60_000, 0],
      [8, 'soft', MIDNIGHT + 8 * HOUR + 29 * 60_000, 3],
    ]);
    expect(breaks[1].items.map(i => [i.path, i.artist, i.duration, i.ad])).toEqual([
      ['open', undefined, 3, { kind: 'jingle', block: 'b' }],
      ['/ads/kerst.mp3', 'Bakkerij Jansen', 25, { kind: 'spot', block: 'b', campaignId: 'c', campaign: 'Kerst', advertiser: 'Bakkerij Jansen' }],
      ['/ads/kort.mp3', 'Bakkerij Jansen', 5, { kind: 'reminder', block: 'b', campaignId: 'c', campaign: 'Kerst', advertiser: 'Bakkerij Jansen' }],
    ]);
    expect(new Set(breaks[1].items.map(i => i.id)).size).toBe(3);
  });

  it('refreshes a planned block, and keeps it when its block is gone', () => {
    const planned = { ref: { date: DATE, blockId: 'b', hour: 7 }, name: 'b', mode: 'soft' as const, at: 0, index: 0, count: 0 };
    expect(freshBreak(planned, day, all)).toEqual([]);
    expect(freshBreak({ ...planned, ref: { ...planned.ref, hour: 8 } }, day, all)).toHaveLength(3);
    expect(freshBreak(planned, day, { ...all, blocks: [] })).toBeUndefined();
  });
});
