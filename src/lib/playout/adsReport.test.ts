import { describe, expect, it } from 'vitest';
import { fullWeek } from './catalog';
import type { AdsData, Campaign } from './ads';
import { airedOf, airedWhole, plannedSpots, proofSummary, reportCsvRows, reportHtml } from './adsReport';

const campaign: Campaign = {
  id: 'c', name: 'Kerst', advertiserId: 'a', voices: [], position: 'none', placement: 'spread', from: '2026-12-01', until: '2026-12-31', skip: [], total: 10,
  hours: fullWeek(), blocks: [], spots: [{ path: '/k1.mp3', title: 'Brood', duration: 25, reminder: { path: '/r.mp3', title: 'R', duration: 5 } }, { path: '/k2.mp3', title: 'Taart', duration: 20 }],
};
const data: AdsData = {
  version: 1, campaigns: [campaign], advertisers: [], settings: { maxPerHour: 30, sectorConflicts: false, voiceConflicts: false },
  blocks: [{ id: 'b', name: 'Half', offset: 29 * 60, mode: 'slide', hours: fullWeek(), maxItems: 6, maxSeconds: 0, jingles: {} }],
};
const aired = (extra: Partial<AiredAd>): AiredAd => ({
  at: 0, played: 25, length: 25, title: 'Brood', advertiser: 'Bakker', path: '/k1.mp3', ended: 'end', campaignId: 'c', campaign: 'Kerst', block: 'Half', kind: 'spot', ...extra,
});

describe('reports', () => {
  it('lists what is planned for a campaign, in order of time', () => {
    const spots = plannedSpots(campaign, [
      { version: 1, date: '2026-12-03', blocks: [{ blockId: 'b', hour: 9, items: [{ campaignId: 'c', spot: 1 }] }] },
      { version: 1, date: '2026-12-02', blocks: [{ blockId: 'b', hour: 14, items: [{ campaignId: 'x', spot: 0 }, { campaignId: 'c', spot: 0 }] }] },
    ], data);
    expect(spots.map(s => [s.date, s.block, s.title, s.seconds])).toEqual([['2026-12-02', 'Half', 'Brood', 30], ['2026-12-03', 'Half', 'Taart', 20]]);
    expect(spots[0].at).toBe(new Date(2026, 11, 2, 14, 29).getTime());
  });

  it('counts what was on air whole, per campaign, without jingles', () => {
    expect(airedWhole(aired({ ended: 'stop', played: 10 }))).toBe(false);
    expect(airedWhole(aired({ ended: 'stop', played: 25 }))).toBe(true);
    expect(airedWhole(aired({ ended: 'handover', played: 20 }))).toBe(true);
    const lines = [aired({}), aired({ ended: 'stop', played: 10 }), aired({ kind: 'jingle', campaignId: '', campaign: '' }), aired({ campaignId: 'd', campaign: 'Actie' })];
    expect(proofSummary(lines)).toEqual([
      { campaignId: 'd', campaign: 'Actie', aired: 1, whole: 1, seconds: 25 },
      { campaignId: 'c', campaign: 'Kerst', aired: 2, whole: 1, seconds: 35 },
    ]);
    expect(airedOf(lines, { campaign })).toHaveLength(2);
    expect(airedOf(lines, { advertiser: 'Bakker' })).toHaveLength(3);
  });

  it('makes a CSV file and a page, with what is in it escaped', () => {
    const table = { title: 'Uitzendbewijs <Kerst>', lines: ['Bakker & Zn'], columns: ['Datum', 'Seconden'], rows: [['2026-12-02', 25]] };
    expect(reportCsvRows(table)).toEqual([['Uitzendbewijs <Kerst>'], ['Bakker & Zn'], [], ['Datum', 'Seconden'], ['2026-12-02', 25]]);
    const html = reportHtml(table, 'nl');
    expect(html).toContain('<h1>Uitzendbewijs &lt;Kerst&gt;</h1>');
    expect(html).toContain('<p>Bakker &amp; Zn</p>');
    expect(html).toContain('<td class="n">25</td>');
    expect(html).toContain('<th class="n">Seconden</th>');
  });
});
