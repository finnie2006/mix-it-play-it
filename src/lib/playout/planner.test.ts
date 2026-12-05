import { describe, expect, it } from 'vitest';
import { Row, TrackMeta, buildRows, fullWeek, setHours } from './catalog';
import {
  DayFormat, FormatLine, HourFormat, Marks, PlanInput, PlannerSettings, RuleId, RuleMode, UseIndex, breaksRule, chooseTrack, countMatches, cycleMark,
  blocksOf, dateKey, dayFormatOf, dayPlanFrom, dayStart, defaultSettings, emptyPlanner, itemsFrom, matches, planDaySteps, planHour, plannerFrom, shortOf, shuffleLines,
  BreakMode, PlanBreak, usesOfBlock, withBreaks,
} from './planner';
import type { PlaylistItem } from './model';

const HOUR = 3600_000;
// A Wednesday
const START = new Date(2026, 11, 2, 14, 0, 0).getTime();

const entry = (path: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  path, title: path, artist: `artist of ${path}`, album: '', genre: '', year: null, duration: 240, mtimeMs: 0, size: 0, ...extra,
});
const row = (path: string, meta?: TrackMeta, extra: Partial<LibraryEntry> = {}, artistSeparation?: number): Row => ({
  ...buildRows([entry(path, extra)], { tracks: meta ? { [path]: meta } : {}, artists: {} }, {})[0], artistSeparation,
});
const kind = (id: string): TrackMeta => ({ labels: { kind: [id] } });
const many = (prefix: string, count: number, meta?: TrackMeta, extra: Partial<LibraryEntry> = {}) => Array.from({ length: count }, (_, i) => row(`${prefix}${i}`, meta, extra));
const want = (id: string): Marks => ({ kind: { [id]: 'yes' } });
const line = (id: string, marks: Marks = {}, extra: Partial<FormatLine> = {}): FormatLine => ({ id, type: 'criteria', marks, ...extra } as FormatLine);
const format = (lines: FormatLine[], extra: Partial<HourFormat> = {}): HourFormat => ({ id: 'f', name: 'F', lines, reserve: 0, ...extra });
const settings = (modes: Partial<Record<RuleId, RuleMode>> = {}): PlannerSettings => {
  const base = defaultSettings();
  return { ...base, rules: base.rules.map(rule => ({ ...rule, mode: modes[rule.id] ?? rule.mode })) };
};
/** The same numbers every time. */
const seeded = (seed = 1) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const plan = (input: Partial<PlanInput> & Pick<PlanInput, 'format' | 'rows'>) =>
  planHour({ start: START, until: START + HOUR, uses: [], settings: settings(), lengthOf: item => item.duration, random: seeded(), ...input });
const choose = (rows: Row[], marks: Marks, uses: UseIndex, own = settings()) => chooseTrack(rows, marks, START, uses, own, seeded());

describe('stored formats', () => {
  it('reads back what was stored and leaves out what is malformed', () => {
    const data = plannerFrom({
      formats: [
        { id: 'a', name: ' Nacht ', reserve: 90, lines: [
          { id: '1', type: 'criteria', marks: { kind: { hit: 'yes', tip: 'maybe' }, bogus: { x: 'yes' } }, shuffle: 2, link: true },
          { id: '1', type: 'criteria' }, { id: '2', type: 'bogus' }, { id: '3', type: 'track', path: '/a b.mp3 ', title: 'A', duration: 90, shuffle: 9 },
          { id: '4', type: 'stream', url: 'https://x/', title: 'S', duration: 60 },
        ] },
        { id: 'a', name: 'same id' }, { id: 'b' }, null,
      ],
      settings: { rules: [{ id: 'season', mode: 'off' }, { id: 'bogus', mode: 'hard' }], titleMinutes: 30 },
    });
    expect(data.formats).toEqual([{ id: 'a', name: 'Nacht', reserve: 90, lines: [
      { id: '1', type: 'criteria', marks: { kind: { hit: 'yes' } }, shuffle: 2, link: true },
      { id: '3', type: 'track', path: '/a b.mp3 ', title: 'A', duration: 90 },
      { id: '4', type: 'stream', url: 'https://x/', title: 'S', duration: 60 },
    ] }]);
    expect(data.settings.rules[0]).toEqual({ id: 'season', mode: 'off' });
    expect(data.settings.rules).toHaveLength(6);
    expect(data.settings).toMatchObject({ titleMinutes: 30, artistMinutes: 60 });
    expect(plannerFrom(JSON.parse(JSON.stringify(data)))).toEqual(data);
    expect(plannerFrom(null)).toEqual(emptyPlanner());
  });
});

describe('criteria', () => {
  const both = row('x', { labels: { kind: ['hit'], genre: ['rock', 'lovesong'] } });
  it('are OR within a column, AND between columns, and unwanted wins', () => {
    expect(matches(both, { kind: { tip: 'yes', hit: 'yes' } })).toBe(true);
    expect(matches(both, { kind: { hit: 'yes' }, genre: { pop: 'yes' } })).toBe(false);
    expect(matches(both, { genre: { rock: 'yes', lovesong: 'no' } })).toBe(false);
    expect(matches(both, { language: { en: 'no' } })).toBe(true);
    expect(matches(both, { language: { en: 'yes' } })).toBe(false);
  });
  it('allow alternatives only when asked', () => {
    const marks: Marks = { kind: { golden: 'yes', hit: 'alt' } };
    expect(matches(both, marks)).toBe(false);
    expect(matches(both, marks, true)).toBe(true);
  });
  it('count only what may be planned and has a length', () => {
    expect(countMatches([both, row('y', { ...kind('hit'), planner: false }), row('z', kind('hit'), { duration: null })], want('hit'))).toBe(1);
  });
  it('go round: wanted, alternative, unwanted, nothing', () => {
    let marks: Marks = {};
    const seen = Array.from({ length: 4 }, () => (marks = cycleMark(marks, 'kind', 'hit')).kind?.hit);
    expect(seen).toEqual(['yes', 'alt', 'no', undefined]);
    expect(marks).toEqual({});
  });
});

describe('rules', () => {
  const used = (at: number, path = 'a', more = {}) => new UseIndex([{ at, path, ...more }]);
  it('keep a track apart, before and after', () => {
    const track = row('a', { separation: 5 });
    expect(breaksRule('separation', track, START, used(START - 4 * HOUR), settings())).toBe(true);
    expect(breaksRule('separation', track, START, used(START + 4 * HOUR), settings())).toBe(true);
    expect(breaksRule('separation', track, START, used(START - 5 * HOUR), settings())).toBe(false);
    expect(breaksRule('separation', row('a'), START, used(START - 1), settings())).toBe(false);
  });
  it('keep a title apart, also in another version, unless its own separation is shorter', () => {
    const uses = new UseIndex([{ at: START - 3 * HOUR, path: 'other', title: 'The Song!' }]);
    expect(breaksRule('title', row('a', undefined, { title: 'Song' }), START, uses, settings())).toBe(true);
    expect(breaksRule('title', row('a', { separation: 2 }, { title: 'Song' }), START, uses, settings())).toBe(false);
  });
  it("keep an artist apart by its own separation, else by the general one; a track's shorter one counts", () => {
    const uses = new UseIndex([{ at: START - 2 * HOUR, artist: 'Queen' }]);
    const queen = (meta?: TrackMeta, own?: number) => row('a', meta, { artist: 'Queen' }, own);
    expect(breaksRule('artist', queen(), START, uses, settings())).toBe(false);
    expect(breaksRule('artist', queen(undefined, 3), START, uses, settings())).toBe(true);
    expect(breaksRule('artist', queen({ separation: 0 }, 3), START, uses, settings())).toBe(false);
  });
  it('avoid the hour of yesterday and the day before', () => {
    const track = row('a', { separation: 5 });
    expect(breaksRule('yesterday', track, START, used(START - 24 * HOUR + 30 * 60_000), settings())).toBe(true);
    expect(breaksRule('yesterday', track, START, used(START - 48 * HOUR), settings())).toBe(true);
    expect(breaksRule('yesterday', track, START, used(START - 22 * HOUR), settings())).toBe(false);
    expect(breaksRule('yesterday', row('a', { separation: 0 }), START, used(START - 24 * HOUR), settings())).toBe(false);
  });
  it('follow the week hours and the season, past New Year too', () => {
    const uses = new UseIndex();
    expect(breaksRule('week', row('a', { week: setHours(fullWeek(), [[2, 14]], false) }), START, uses, settings())).toBe(true);
    expect(breaksRule('week', row('a', { week: setHours(fullWeek(), [[1, 14]], false) }), START, uses, settings())).toBe(false);
    expect(breaksRule('season', row('a', { season: { from: '12-01', to: '01-06' } }), START, uses, settings())).toBe(false);
    expect(breaksRule('season', row('a', { season: { from: '06-01', to: '08-31' } }), START, uses, settings())).toBe(true);
  });
});

describe('choosing', () => {
  it('takes what was not on air for the longest time', () => {
    const uses = new UseIndex([{ at: START - 90 * HOUR, path: 'a' }, { at: START - 99 * HOUR, path: 'b' }]);
    expect(choose([row('a'), row('b')], {}, uses)!.row.entry.path).toBe('b');
    expect(choose([row('a'), row('b'), row('never')], {}, uses)!.row.entry.path).toBe('never');
  });
  it('rather takes an alternative than break a rule', () => {
    const rows = [row('gold', { ...kind('golden'), separation: 10 }), row('old', kind('oldie'))];
    const marks: Marks = { kind: { golden: 'yes', oldie: 'alt' } };
    expect(choose(rows, marks, new UseIndex())).toMatchObject({ row: rows[0], alternative: false, relaxed: [] });
    expect(choose(rows, marks, new UseIndex([{ at: START - HOUR, path: 'gold' }]))).toMatchObject({ row: rows[1], alternative: true, relaxed: [] });
  });
  it('lets the least important soft rule go first, and says so', () => {
    const rows = [row('x', { separation: 10 }, { title: 'X' }), row('y', undefined, { title: 'Y' })];
    const uses = new UseIndex([{ at: START - HOUR, path: 'x' }, { at: START - HOUR, title: 'Y' }]);
    expect(choose(rows, {}, uses)).toMatchObject({ row: rows[1], relaxed: ['title'] });
  });
  it('never breaks a hard rule', () => {
    const uses = new UseIndex([{ at: START - HOUR, path: 'x' }]);
    expect(choose([row('x', { separation: 10 })], {}, uses, settings({ separation: 'hard' }))).toBeNull();
    expect(choose([row('x', { separation: 10 })], {}, uses, settings({ separation: 'off' }))).toMatchObject({ relaxed: [] });
    expect(choose([row('x', { planner: false })], {}, uses)).toBeNull();
  });
});

describe('planning an hour', () => {
  it('fills the hour, going round from the restart line', () => {
    const result = plan({
      format: format([line('o', want('jingle')), line('h', want('hit'), { restart: true }), line('p', want('tip'))]),
      rows: [...many('j', 3, kind('jingle'), { duration: 10 }), ...many('h', 20, kind('hit')), ...many('t', 20, kind('tip'))],
    });
    expect(result.items.map(item => item.lineId).slice(0, 5)).toEqual(['o', 'h', 'p', 'h', 'p']);
    expect(result.items.filter(item => item.lineId === 'o')).toHaveLength(1);
    expect(result.end).toBeGreaterThanOrEqual(result.target);
    expect(result.items.at(-1)!.at).toBeLessThan(result.target);
    expect(new Set(result.items.map(item => item.item.path)).size).toBe(result.items.length);
    expect(result.items[1].at).toBe(START + 10_000);
    expect(result.items.every(item => !item.choice!.relaxed.length)).toBe(true);
  });
  it('stops early for what is kept free', () => {
    const rows = many('h', 40);
    expect(plan({ format: format([line('a')], { reserve: 600 }), rows }).items).toHaveLength(13);
    expect(plan({ format: format([line('a')]), rows }).items).toHaveLength(15);
  });
  it('ends with the fill lines, up to the end of the hour', () => {
    const result = plan({
      format: format([line('m', want('hit')), line('x', want('ad'), { fill: true }), line('y', want('jingle'), { fill: true })]),
      rows: [...many('h', 30, kind('hit'), { duration: 300 }), row('ad', kind('ad'), { duration: 60 }), row('j', kind('jingle'), { duration: 30 })],
    });
    expect(result.items.slice(-2).map(item => [item.item.path, item.item.fill])).toEqual([['ad', true], ['j', true]]);
    expect(result.items.filter(item => item.lineId === 'm')).toHaveLength(12);
    expect(result.items.filter(item => item.item.fill)).toHaveLength(2);
  });
  it('skips lines nothing fits and reports them once', () => {
    const result = plan({ format: format([line('a', want('hit')), line('b', want('tip'))]), rows: many('h', 20, kind('hit')) });
    expect(result.skipped).toMatchObject([{ lineId: 'b', lineNumber: 2, reason: 'none' }]);
    expect(result.items).toHaveLength(15);
    expect(plan({ format: format([line('b', want('tip'))]), rows: [] })).toMatchObject({ items: [], skipped: [{ lineId: 'b' }] });
    expect(plan({ format: format([]), rows: [] }).items).toEqual([]);
  });
  it('keeps to the length it is told for a fixed track, and to its hours', () => {
    const news: FormatLine = { id: 'n', type: 'track', path: 'news', title: 'News', duration: 90 };
    const rows = [row('news', undefined, { duration: 200 }), ...many('h', 30)];
    expect(plan({ format: format([news, line('a')]), rows }).items[1].at).toBe(START + 90_000);
    const off = [row('news', { week: setHours(fullWeek(), [[2, 14]], false) }), ...many('h', 30)];
    const without = plan({ format: format([news, line('a')]), rows: off });
    expect(without.items.some(item => item.item.path === 'news')).toBe(false);
    expect(without.skipped).toEqual([]);
    expect(plan({ format: format([{ ...news, duration: undefined, path: 'gone' }]), rows }).skipped).toMatchObject([{ reason: 'missing' }]);
  });
  it('plans streams, links and a fixed start', () => {
    const result = plan({
      format: format([{ id: 's', type: 'stream', url: 'https://radio/x', title: 'Relay', duration: 1800 }, line('a', {}, { link: true })]),
      rows: many('h', 20), fixed: 'soft',
    });
    expect(result.items[0].item).toMatchObject({ kind: 'stream', streamUrl: 'https://radio/x', duration: 1800, fixedTime: '14:00:00', fixedMode: 'soft' });
    expect(result.items[1].item).toMatchObject({ linkNext: true });
    expect(result.items[1].item.fixedTime).toBeUndefined();
  });
  it('keeps away from what is already in the playlist', () => {
    const rows = [row('a', { separation: 3 }), row('b', { separation: 3 })];
    const result = plan({ format: format([line('x')]), rows, until: START + 200_000, uses: [{ at: START + 2 * HOUR, path: 'a' }] });
    expect(result.items.map(item => item.item.path)).toEqual(['b']);
  });
});

describe('shuffle', () => {
  it('only moves lines of a group among their own places; restart stays', () => {
    const lines = [line('1'), line('a', {}, { shuffle: 1, restart: true }), line('2'), line('b', {}, { shuffle: 1 }), line('c', {}, { shuffle: 1 }), line('3')];
    const orders = new Set<string>();
    for (let seed = 1; seed < 30; seed++) {
      const result = shuffleLines(lines, seeded(seed * 7919));
      expect([0, 2, 5].map(i => result[i].id)).toEqual(['1', '2', '3']);
      expect([1, 3, 4].map(i => result[i].id).sort()).toEqual(['a', 'b', 'c']);
      expect(result.map(l => !!l.restart)).toEqual([false, true, false, false, false, false]);
      orders.add(result.map(l => l.id).join(''));
    }
    expect(orders.size).toBeGreaterThan(2);
  });
});

describe('planning a day', () => {
  const DATE = '2026-12-02';
  const day = (...entries: Array<[string, 'slide' | 'soft' | 'hard', string?]>): DayFormat => ({
    id: 'd', name: 'D', entries: entries.map(([time, mode, formatId = 'f'], i) => ({ id: String(i), time, mode, formatId })),
  });
  const run = (own: DayFormat, rows: Row[], more: Partial<Parameters<typeof planDaySteps>[0]> = {}) => {
    const steps = planDaySteps({ date: DATE, day: own, formats: [format([line('a')])], rows, uses: [], settings: settings(), lengthOf: item => item.duration, now: 0, random: seeded(), ...more });
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  };

  it('reads day formats, and weekdays only with a format that exists', () => {
    const data = plannerFrom({ days: [{ id: 'd', name: 'D', entries: [{ time: '7:00', mode: 'soft', formatId: 'f' }, { time: '25:00' }] }], weekdays: ['d', 'gone', 3], play: true, autoPlan: 'yes' });
    expect(data.days[0].entries).toMatchObject([{ time: '07:00', mode: 'soft', formatId: 'f' }]);
    expect(data.weekdays).toEqual(['d', null, null, null, null, null, null]);
    expect([data.play, data.autoPlan]).toEqual([true, false]);
    expect(plannerFrom(JSON.parse(JSON.stringify(data)))).toEqual(data);
    // 30 November 2026 is a Monday
    expect(dayFormatOf(data, '2026-11-30')?.id).toBe('d');
    expect(dayFormatOf(data, '2026-12-01')).toBeNull();
  });

  it('knows dates', () => {
    expect(dateKey(START)).toBe(DATE);
    expect(dayStart(DATE, 1)! - dayStart(DATE)!).toBe(24 * HOUR);
    expect([dayStart('2026-02-30'), dayStart('nonsense'), dayStart('../../x')]).toEqual([null, null, null]);
  });

  it('cuts the day into blocks by time, the last one until midnight', () => {
    const blocks = blocksOf(day(['22:00', 'hard'], ['07:00', 'soft'], ['22:00', 'slide', 'g']), DATE);
    expect(blocks.map(block => [new Date(block.start).getHours(), block.mode, block.formatId])).toEqual([[7, 'soft', 'f'], [22, 'slide', 'g']]);
    expect([blocks[0].until, blocks[1].until]).toEqual([blocks[1].start, dayStart(DATE, 1)]);
  });

  it('fixes only the first item of a block with a fixed start, and lets a sliding one follow', () => {
    const plan = run(day(['20:00', 'hard'], ['21:00', 'slide'], ['22:00', 'soft']), many('t', 200));
    expect(plan.blocks.map(block => block.items[0].item.fixedTime)).toEqual(['20:00:00', undefined, '22:00:00']);
    expect(plan.blocks.flatMap(block => block.items.slice(1)).every(({ item }) => !item.fixedTime)).toBe(true);
    const first = plan.blocks[0].items.at(-1)!;
    expect(plan.blocks[1].items[0].at).toBe(first.at + first.length * 1000);
    expect(plan.blocks.map(shortOf)).toEqual([0, 0, 0]);
  });

  it('keeps tracks apart over the hours of the day', () => {
    const plan = run(day(['20:00', 'hard'], ['21:00', 'hard'], ['22:00', 'hard'], ['23:00', 'hard']), many('t', 100, { separation: 3 }));
    const paths = plan.blocks.flatMap(block => block.items.map(({ item }) => item.path));
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('leaves a block without a format empty, and says it is short', () => {
    const plan = run(day(['22:00', 'hard', 'gone'], ['23:00', 'hard']), many('t', 50));
    expect(plan.blocks[0].items).toEqual([]);
    expect(shortOf(plan.blocks[0])).toBe(3600);
    expect(plan.blocks[1].items.length).toBeGreaterThan(10);
  });

  it('plans only what is still to come, next to what stays', () => {
    const rows = many('t', 100, { separation: 5 });
    const own = day(['21:00', 'hard'], ['22:00', 'hard'], ['23:00', 'hard']);
    const before = run(own, rows);
    const after = run(own, rows, { keep: before.blocks, after: before.blocks[1].start, random: seeded(77) });
    expect(after.blocks.slice(0, 2)).toEqual(before.blocks.slice(0, 2));
    expect(after.blocks).toHaveLength(3);
    const kept = new Set(after.blocks.slice(0, 2).flatMap(block => block.items.map(({ item }) => item.path)));
    expect(after.blocks[2].items.some(({ item }) => kept.has(item.path))).toBe(false);
  });

  it('is read back from disk as it was, apart from ids', () => {
    const plan = run(day(['23:00', 'hard']), many('t', 50));
    const back = dayPlanFrom(JSON.parse(JSON.stringify(plan)))!;
    const bare = (value: typeof plan) => value.blocks[0].items.map(({ item, ...rest }) => [item.path, item.fixedTime, item.duration, rest.at, rest.length, rest.choice]);
    expect(bare(back)).toEqual(bare(plan));
    expect(dayPlanFrom({ ...plan, date: 'x' })).toBeNull();
    expect(dayPlanFrom({ ...plan, blocks: [{ start: 5, until: 1 }, null] })!.blocks).toEqual([]);
  });

  it('goes on halfway a block with what is due, without its passed start time', () => {
    const block = run(day(['23:00', 'hard']), many('t', 50)).blocks[0];
    expect(itemsFrom(block, block.start - 1)[0].fixedTime).toBe('23:00:00');
    const rest = itemsFrom(block, block.start + 10 * 60_000);
    expect(rest).toHaveLength(block.items.length - 2);
    expect(rest.some(item => item.fixedTime)).toBe(false);
    expect(itemsFrom(block, block.start + 60_000)[0]).toMatchObject({ path: block.items[0].item.path });
    expect(itemsFrom(block, block.start + 60_000)[0].fixedTime).toBeUndefined();
  });
});

describe('commercial blocks', () => {
  const MIN = 60_000;
  const spot = (path: string, duration = 30): PlaylistItem => ({ id: path, title: path, path, duration, ad: { kind: 'spot', block: 'B' } });
  const ad = (blockId: string, at: number, mode: BreakMode, items: PlaylistItem[] = [spot(`${blockId}-1`), spot(`${blockId}-2`)]): PlanBreak => ({
    ref: { date: '2026-12-02', blockId, hour: 14 }, name: blockId, mode, at, items,
  });
  // Tracks of 4 minutes: boundaries at :00, :04, :08 ... :28, :32
  const rows = many('t', 40);
  const paths = (items: Array<{ item: PlaylistItem }>) => items.map(({ item }) => item.path);

  it('puts a sliding block between the tracks nearest its time', () => {
    const result = plan({ format: format([line('a')]), rows, breaks: [ad('half', START + 29 * MIN, 'slide')] });
    const index = paths(result.items).indexOf('half-1');
    // :28 is nearer to :29 than :32
    expect(result.items[index].at).toBe(START + 28 * MIN);
    expect(paths(result.items).slice(index, index + 2)).toEqual(['half-1', 'half-2']);
    expect(result.items[index + 2].at).toBe(START + 29 * MIN);
    expect(result.breaks).toEqual([expect.objectContaining({ index, count: 2, mode: 'slide' })]);
    expect(result.items[index].item.fixedTime).toBeUndefined();
  });

  it('gives a block on its time that time', () => {
    const result = plan({ format: format([line('a')]), rows, breaks: [ad('half', START + 30 * MIN, 'soft')] });
    const first = result.items.find(({ item }) => item.path === 'half-1')!;
    expect(first.item).toMatchObject({ fixedTime: '14:30:00', fixedMode: 'soft' });
  });

  it('ends a fill block on its time, after the fill lines', () => {
    const result = plan({
      format: format([line('m', want('hit')), line('j', want('jingle'), { fill: true })]),
      // 10 x 354 s + 10 s + 2 x 25 s: exactly the hour
      rows: [...many('h', 30, kind('hit'), { duration: 354 }), row('jingle', kind('jingle'), { duration: 10 })],
      breaks: [ad('end', START + HOUR, 'fill', [spot('end-1', 25), spot('end-2', 25)])],
    });
    expect(paths(result.items).slice(-3)).toEqual(['jingle', 'end-1', 'end-2']);
    const last = result.items.at(-1)!;
    expect(last.at + last.length * 1000).toBe(START + HOUR);
    expect(result.items.slice(-2).every(({ item }) => item.fill)).toBe(true);
    expect(result.breaks[0]).toMatchObject({ end: true });
  });

  it('puts a block where the format has a line for it, and others on their time', () => {
    const result = plan({
      format: format([line('j', want('jingle')), { id: 'b', type: 'break', blockId: 'top' }, line('h', want('hit'))]),
      rows: [row('jingle', kind('jingle'), { duration: 10 }), ...many('h', 30, kind('hit'))],
      breaks: [ad('half', START + 30 * MIN, 'slide'), ad('top', START + 2 * MIN, 'slide')],
    });
    expect(paths(result.items).slice(0, 3)).toEqual(['jingle', 'top-1', 'top-2']);
    expect(paths(result.items)).toContain('half-1');
    // Only once, also when the format goes round
    expect(paths(result.items).filter(path => path === 'top-1')).toHaveLength(1);
  });

  it('leaves blocks of other hours alone, and a fill block on the hour to the hour before', () => {
    const result = plan({ format: format([line('a')]), rows, breaks: [ad('old', START, 'fill'), ad('next', START + HOUR, 'slide')] });
    expect(result.breaks).toEqual([]);
  });

  it('keeps the place of an empty block, and fills it when it goes in the playlist', () => {
    const result = plan({ format: format([line('a')]), rows, breaks: [ad('half', START + 29 * MIN, 'soft', [])] });
    expect(result.breaks).toEqual([expect.objectContaining({ count: 0 })]);
    const block = { start: START, until: START + HOUR, mode: 'hard' as const, formatId: 'f', formatName: 'F', items: result.items, skipped: [], breaks: result.breaks };
    const filled = withBreaks(block, () => [spot('late', 60)]);
    const index = paths(filled.items).indexOf('late');
    expect(filled.items[index]).toMatchObject({ at: START + 28 * MIN, length: 60 });
    expect(filled.items[index].item).toMatchObject({ fixedTime: '14:29:00', fixedMode: 'soft' });
    // What comes after moves a minute on
    expect(filled.items[index + 1].at).toBe(result.items[index].at + MIN);
    expect(filled.breaks).toEqual([expect.objectContaining({ index, count: 1 })]);
    // Taken out again
    const emptied = withBreaks(filled, () => []);
    expect(paths(emptied.items)).toEqual(paths(result.items));
    expect(emptied.items.map(i => i.at)).toEqual(result.items.map(i => i.at));
    // Unknown: stays as it was
    expect(withBreaks(filled, () => undefined).items).toEqual(filled.items);
  });

  it('does not count commercials for the rules, and is read back from disk', () => {
    const result = plan({ format: format([line('a')]), rows, breaks: [ad('half', START + 29 * MIN, 'slide')] });
    const block = { start: START, until: START + HOUR, mode: 'hard' as const, formatId: 'f', formatName: 'F', items: result.items, skipped: [], breaks: result.breaks };
    expect(usesOfBlock(block).map(use => use.path)).not.toContain('half-1');
    const back = dayPlanFrom(JSON.parse(JSON.stringify({ version: 1, date: '2026-12-02', dayName: 'D', plannedAt: 0, blocks: [block] })))!;
    expect(back.blocks[0].breaks).toEqual(result.breaks);
    expect(back.blocks[0].items.find(({ item }) => item.path === 'half-1')!.item.ad).toEqual({ kind: 'spot', block: 'B' });
    const broken = dayPlanFrom(JSON.parse(JSON.stringify({ version: 1, date: '2026-12-02', blocks: [{ ...block, breaks: [{ ...result.breaks[0], count: 999 }] }] })))!;
    expect(broken.blocks[0].breaks).toBeUndefined();
  });
});
