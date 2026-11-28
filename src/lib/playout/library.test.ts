import { describe, expect, it } from 'vitest';
import { buildFolderTree, folderTrail, isInFolder, searchEntries, sortEntries } from './library';

const entry = (path: string, extra: Partial<LibraryEntry> = {}): LibraryEntry => ({
  path, title: path.split('/').pop()!, artist: '', album: '', genre: '', year: null, duration: null, mtimeMs: 0, size: 0, ...extra,
});

describe('sortEntries', () => {
  const list = [
    entry('/m/a.mp3', { title: 'A', year: 1990 }),
    entry('/m/b.mp3', { title: 'B', year: null }),
    entry('/m/c.mp3', { title: 'C', year: 2020 }),
  ];
  it('sorts years both ways and keeps unknown years last', () => {
    expect(sortEntries(list, { key: 'year', asc: true }).map(e => e.title)).toEqual(['A', 'C', 'B']);
    expect(sortEntries(list, { key: 'year', asc: false }).map(e => e.title)).toEqual(['C', 'A', 'B']);
  });
  it('sorts text naturally', () => {
    const titles = [entry('/x', { title: 'Track 10' }), entry('/y', { title: 'track 2' })];
    expect(sortEntries(titles, { key: 'title', asc: true }).map(e => e.title)).toEqual(['track 2', 'Track 10']);
  });
});

describe('searchEntries', () => {
  it('matches every word across fields', () => {
    const list = [entry('/a', { artist: 'Queen', year: 1975 }), entry('/b', { artist: 'Queen', year: 1980 })];
    expect(searchEntries(list, 'queen 1975').map(e => e.path)).toEqual(['/a']);
  });
});

describe('folder tree', () => {
  const entries = [
    entry('/music/Pop/2020/a.mp3'),
    entry('/music/Pop/b.mp3'),
    entry('/music/Rock/c.mp3'),
    entry('/music/d.mp3'),
    entry('/jingles/j.wav'),
  ];
  it('counts tracks per folder, including subfolders', () => {
    const [music, jingles] = buildFolderTree(entries, ['/music/', '/jingles']);
    expect(music).toMatchObject({ path: '/music', count: 4 });
    expect(music.children.map(c => [c.name, c.count])).toEqual([['Pop', 2], ['Rock', 1]]);
    expect(music.children[0].children[0]).toMatchObject({ name: '2020', path: '/music/Pop/2020', count: 1 });
    expect(jingles.count).toBe(1);
  });
  it('handles Windows paths', () => {
    const [root] = buildFolderTree([entry('C:\\Music\\Pop\\a.mp3')], ['C:\\Music']);
    expect(root.children[0]).toMatchObject({ name: 'Pop', path: 'C:\\Music\\Pop', count: 1 });
  });
  it('knows what is inside a folder', () => {
    expect(isInFolder('/music/Pop/a.mp3', '/music/Pop')).toBe(true);
    expect(isInFolder('/music/Popular/a.mp3', '/music/Pop')).toBe(false);
  });
  it('gives the trail from the library root', () => {
    expect(folderTrail('/music/Pop/2020', ['/music'])).toEqual(['/music', '/music/Pop', '/music/Pop/2020']);
  });
});
