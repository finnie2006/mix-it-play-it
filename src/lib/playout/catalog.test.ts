import { describe, expect, it } from 'vitest';
import {
  Catalog, FieldId, TrackMeta, UNKNOWN, applyChange, buildRows, catalogFrom, cleanMeta, decadeOf, defaultColumns, emptyCatalog, emptyFilter, filterFrom,
  filterRows, findMoved, fullWeek, groupRows, highlight, hourOn, isUnfiltered, labelsFromTags, nameKey, setHours, sortRows,
} from './catalog';

const columns = defaultColumns('nl');
const entry = (path: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  path, title: path, artist: '', album: '', genre: '', year: null, duration: null, mtimeMs: 0, size: 0, ...extra,
});
const rowsOf = (entries: LibraryEntry[], tracks: Record<string, TrackMeta> = {}, artists: Catalog['artists'] = {}, stats = {}) => buildRows(entries, { tracks, artists }, stats);
const paths = (rows: Array<{ entry: LibraryEntry }>) => rows.map(row => row.entry.path);

describe('stored data', () => {
  it('reads back what was stored and leaves out what is malformed', () => {
    const catalog = catalogFrom({
      tracks: {
        a: { labels: { kind: ['hit'], language: ['nl', 'en'], bogus: ['x'] }, separation: 12.4, week: fullWeek(), season: { from: '12-01', to: '02-29' } },
        b: { labels: { kind: [] }, separation: -1, season: { from: '13-01', to: '01-01' }, names: { title: '  ' } },
        c: 'nonsense',
      },
      artists: { queen: { separation: 2 }, x: {} },
      presets: [{ id: 'p', name: 'P', filter: { show: 'bogus', labels: { kind: ['hit', 3] } } }, { name: 'no id' }],
    }, 'nl');
    expect(catalog.tracks).toEqual({ a: { labels: { kind: ['hit'], language: ['nl'] }, separation: 12, season: { from: '12-01', to: '02-29' } } });
    expect(catalog.artists).toEqual({ queen: { separation: 2 } });
    expect(catalog.presets).toHaveLength(1);
    expect(catalog.presets[0].filter).toMatchObject({ show: 'all', labels: { kind: ['hit'] } });
    expect(catalogFrom(JSON.parse(JSON.stringify(catalog)), 'nl')).toEqual(catalog);
    expect(catalogFrom(null, 'en')).toEqual(emptyCatalog('en'));
  });

  it('keeps own labels and does not bring back removed ones', () => {
    const stored = catalogFrom({ columns: [{ id: 'kind', name: 'Type', labels: [{ id: 'mine', name: 'Mijn', color: 'nope' }, { id: 'mine', name: 'twice' }] }] }, 'nl');
    expect(stored.columns[0]).toEqual({ id: 'kind', name: 'Type', labels: [{ id: 'mine', name: 'Mijn' }] });
    expect(stored.columns).toHaveLength(8);
  });

  it('drops a track that says nothing any more, also its file data', () => {
    expect(cleanMeta({ file: { size: 1, duration: 2 } })).toBeNull();
  });
});

describe('filterRows', () => {
  const rows = rowsOf(
    [entry('a', { year: 1984 }), entry('b', { year: 2020 }), entry('c'), entry('d')],
    {
      a: { labels: { kind: ['hit'], genre: ['pop', 'rock'] }, separation: 10 },
      b: { labels: { kind: ['oldie'], genre: ['pop'] }, planner: false },
      c: { labels: { genre: ['rock'], kind: ['deleted-label'] } },
    },
    {},
    { a: { last: 1_000_000, count: 2 } },
  );
  const find = (change: object, now?: number) => paths(filterRows(rows, { ...emptyFilter(), ...change }, columns, now).rows);

  it('takes labels in a column as alternatives, and columns together', () => {
    expect(find({ labels: { kind: ['hit', 'oldie'] } })).toEqual(['a', 'b']);
    expect(find({ labels: { kind: ['hit', 'oldie'], genre: ['rock'] } })).toEqual(['a']);
  });
  it('finds tracks without a label, and counts a deleted label as none', () => {
    expect(find({ labels: { kind: [UNKNOWN] } })).toEqual(['c', 'd']);
  });
  it('counts per label with the other columns applied, not its own', () => {
    const { counts } = filterRows(rows, { ...emptyFilter(), labels: { kind: ['hit'] } }, columns);
    expect(Object.fromEntries(counts.kind)).toEqual({ hit: 1, oldie: 1, [UNKNOWN]: 2 });
    expect(Object.fromEntries(counts.genre)).toEqual({ pop: 1, rock: 1 });
  });
  it('filters on planner, separation, year, air and search words (labels too)', () => {
    expect(find({ planner: 'no' })).toEqual(['b']);
    expect(find({ separation: { op: 'gte', a: 5, b: 0 } })).toEqual(['a']);
    expect(find({ separation: { op: 'none', a: 0, b: 0 } })).toEqual(['b', 'c', 'd']);
    expect(find({ year: { from: 1980, to: 1990 } })).toEqual(['a']);
    const played = { ...emptyFilter().played, days: 1 };
    expect(find({ played: { ...played, mode: 'never' } })).toEqual(['b', 'c', 'd']);
    expect(find({ played: { ...played, mode: 'since' } }, 1_000_500)).toEqual(['a']);
    expect(find({ played: { ...played, mode: 'notSince' } }, 1_000_000 + 2 * 86_400_000)).toEqual(['a', 'b', 'c', 'd']);
    expect(find({ query: 'golden' })).toEqual([]);
    expect(find({ query: 'hit' })).toEqual(['a']);
  });
  it('finds double tracks despite case, accents and an article', () => {
    const twice = rowsOf([entry('1', { artist: 'The Beatles', title: 'Hey Jude' }), entry('2', { artist: 'beatles', title: 'Hey  Jude!' }), entry('3', { artist: 'Beatles', title: 'Help' })]);
    expect(paths(filterRows(twice, { ...emptyFilter(), show: 'duplicates' }, columns).rows)).toEqual(['1', '2']);
  });
  it('finds tracks with a shorter separation than their artist', () => {
    const list = rowsOf([entry('1', { artist: 'Queen' }), entry('2', { artist: 'Queen' })], { 1: { separation: 1 }, 2: { separation: 9 } }, { queen: { separation: 4 } });
    expect(paths(filterRows(list, { ...emptyFilter(), show: 'separation' }, columns).rows)).toEqual(['1']);
  });
  it('knows when nothing is filtered', () => {
    expect(isUnfiltered({ ...emptyFilter(), query: 'x', labels: { kind: [] } })).toBe(true);
    expect(isUnfiltered({ ...emptyFilter(), labels: { kind: ['hit'] } })).toBe(false);
    expect(filterFrom('nonsense')).toEqual(emptyFilter());
  });
});

describe('editing', () => {
  it('changes only what is in the change', () => {
    const meta: TrackMeta = { labels: { kind: ['hit'], genre: ['pop'] }, separation: 5 };
    expect(applyChange(meta, { labels: { genre: { rock: true, pop: false } } })).toEqual({ labels: { kind: ['hit'], genre: ['rock'] }, separation: 5 });
    expect(meta.labels).toEqual({ kind: ['hit'], genre: ['pop'] });
  });
  it('replaces the label in a column with one label', () => {
    expect(applyChange({ labels: { language: ['nl'] } }, { labels: { language: { en: true } } })?.labels).toEqual({ language: ['en'] });
    expect(applyChange({ labels: { language: ['nl'] } }, { labels: { language: { nl: false } } })).toBeNull();
  });
  it('corrects names, and goes back to the tag when emptied', () => {
    const meta = applyChange(undefined, { names: { artist: 'REM', year: 1991 } });
    expect(buildRows([entry('a', { artist: 'R.E.M.', title: 'x' })], { tracks: { a: meta! }, artists: {} }, {})[0].entry).toMatchObject({ artist: 'REM', title: 'x', year: 1991 });
    expect(applyChange(meta!, { names: { artist: '', year: null } })).toBeNull();
  });
  it('sets hours of the week', () => {
    const week = setHours(fullWeek(), [[0, 23], [6, 0]], false);
    expect([hourOn(week, 0, 23), hourOn(week, 6, 0), hourOn(week, 6, 1)]).toEqual([false, false, true]);
    expect(applyChange({ week }, { week: fullWeek() })).toBeNull();
  });
});

describe('sorting and grouping', () => {
  const rows = rowsOf(
    [entry('a', { artist: 'Z' }), entry('b', { artist: 'A' }), entry('c', { artist: 'B' })],
    { a: { labels: { tempo: ['t5'], genre: ['pop', 'rock'] } }, b: { labels: { tempo: ['t1'] } } },
  );
  it('sorts labels in the order of their column, unknown last both ways', () => {
    expect(paths(sortRows(rows, { key: 'tempo', asc: true }, columns))).toEqual(['b', 'a', 'c']);
    expect(paths(sortRows(rows, { key: 'tempo', asc: false }, columns))).toEqual(['a', 'b', 'c']);
  });
  it('groups in levels; a track with two labels is in both groups', () => {
    const groups: FieldId[] = ['genre', 'artist'];
    const closed = groupRows(rows, groups, new Set(), columns);
    expect(closed.map(item => item.type === 'group' && [item.label, item.count])).toEqual([['Pop', 1], ['Rock', 1], ['', 2]]);
    const open = groupRows(rows, groups, new Set([closed[0].key, `${closed[0].key}/artist=Z`]), columns);
    expect(open.map(item => item.type)).toEqual(['group', 'group', 'row', 'group', 'group']);
    expect(new Set(open.map(item => item.key)).size).toBe(open.length);
  });
});

describe('names and tags', () => {
  it('compares names', () => {
    expect(nameKey('The Beyoncé & Co.')).toBe('beyonce and co');
    expect(nameKey('The')).toBe('the');
  });
  it('fills in genre and decade, not over what is there', () => {
    const rows = rowsOf([entry('a', { genre: 'Pop/Rock', year: 1987 }), entry('b', { genre: 'pop', year: 1940 }), entry('c', { genre: 'Polka' })], { b: { labels: { genre: ['soul'] } } });
    expect(Object.fromEntries(labelsFromTags(rows, columns))).toEqual({
      a: { labels: { genre: { pop: true, rock: true }, decade: { y1980: true } } },
      b: { labels: { decade: { pre1950: true } } },
    });
    expect(decadeOf(0)).toBeNull();
  });
  it('marks search words', () => {
    expect(highlight('5 Seconds Of Summer (a+b)', 'summer a+b').filter(part => part.hit).map(part => part.text)).toEqual(['Summer', 'a+b']);
    expect(highlight('abc', '').map(part => part.hit)).toEqual([false]);
  });
});

describe('findMoved', () => {
  const file = { size: 100, duration: 60 };
  it('finds a moved file by name and size or length', () => {
    const moved = findMoved({ '/old/a.mp3': { separation: 1, file } }, ['/old/a.mp3'], [entry('/new/A.mp3', { size: 105, duration: 60.2 }), entry('/new/b.mp3', { size: 100 })]);
    expect([...moved]).toEqual([['/old/a.mp3', '/new/A.mp3']]);
  });
  it('does not guess when more than one fits, or two lost files want the same one', () => {
    expect(findMoved({ '/old/a.mp3': { separation: 1, file } }, ['/old/a.mp3'], [entry('/x/a.mp3', { size: 100 }), entry('/y/a.mp3', { size: 100 })]).size).toBe(0);
    expect(findMoved({ '/o/a.mp3': { separation: 1, file }, '/p/a.mp3': { separation: 2, file } }, ['/o/a.mp3', '/p/a.mp3'], [entry('/x/a.mp3', { size: 100 })]).size).toBe(0);
    expect(findMoved({ '/o/a.mp3': { separation: 1, file } }, ['/o/a.mp3'], [entry('/x/a.mp3', { size: 1, duration: 10 })]).size).toBe(0);
  });
});
