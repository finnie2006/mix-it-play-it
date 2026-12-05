import { mkdtemp, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { parseCsvLine, readAired, readCatalog, readHistory, readPlayStats, readRecent, writeCatalog } from '../../../electron/catalogFiles.js';

let dir = '';
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'mipi-catalog-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe('catalog file', () => {
  it('is null at first, and read back after saving', async () => {
    const path = join(dir, 'c.json');
    expect(await readCatalog(path)).toBeNull();
    await Promise.all([writeCatalog(path, { n: 1 }), writeCatalog(path, { n: 2 })]);
    expect(await readCatalog(path)).toEqual({ n: 2 });
    expect(() => writeCatalog(path, null)).toThrow();
  });
  it('puts a damaged file aside instead of losing it', async () => {
    const path = join(dir, 'c.json');
    await writeFile(path, '{"tracks": ');
    expect(await readCatalog(path)).toBeNull();
    expect((await readdir(dir))[0]).toMatch(/^c\.json\.damaged-/);
  });
  it('fails on a file that cannot be read, so nothing is saved over it', async () => {
    await expect(readCatalog(dir)).rejects.toThrow();
  });
});

describe('as-run history', () => {
  const header = '﻿Date;Start;End;Played (s);Length (s);Source;Player;Artist;Title;Album;Year;Genre;File;Ended\r\n';
  const line = (day: string, time: string, artist: string, title: string, path: string) => `${day};${time};${time};1;1;player;A;${artist};${title};;;;${path};end\r\n`;
  beforeEach(async () => {
    await writeFile(join(dir, 'as-run-2026-01-01.csv'), header + line('2026-01-01', '10:00:00', 'Queen', 'One', '/a.mp3') + line('2026-01-01', '11:00:00', 'Abba', 'Two', '/b.mp3'));
    await writeFile(join(dir, 'as-run-2026-01-02.csv'), header + line('2026-01-02', '09:00:00', 'queen', '"Say ""hi""; now"', '"/a;1.mp3"') + line('2026-01-02', '12:00:00', 'Queen', 'One', '/a.mp3') + 'broken\r\n');
    await writeFile(join(dir, 'other.csv'), 'x');
  });
  it('splits quoted fields', () => {
    expect(parseCsvLine('a;"b;""c""";;d')).toEqual(['a', 'b;"c"', '', 'd']);
  });
  it('counts plays and keeps the last one', async () => {
    const stats = await readPlayStats(dir);
    expect(stats['/a.mp3']).toEqual({ last: new Date('2026-01-02T12:00:00').getTime(), count: 2 });
    expect(Object.keys(stats).sort()).toEqual(['/a.mp3', '/a;1.mp3', '/b.mp3']);
    expect(await readPlayStats(join(dir, 'nowhere'))).toEqual({});
  });
  it('gives the history of a track or an artist, newest first', async () => {
    const titles = (rows: Array<{ title: string }>) => rows.map(row => row.title);
    expect(titles(await readHistory(dir, { path: '/a.mp3' }))).toEqual(['One', 'One']);
    expect(titles(await readHistory(dir, { artist: 'Queen' }))).toEqual(['One', 'Say "hi"; now', 'One']);
    expect(await readHistory(dir, {})).toEqual([]);
  });
  it('gives everything on air since a moment', async () => {
    const recent = await readRecent(dir, new Date('2026-01-01T10:30:00').getTime());
    expect(recent.map((use: { title: string }) => use.title).sort()).toEqual(['One', 'Say "hi"; now', 'Two']);
    expect(await readRecent(dir, new Date('2026-01-03').getTime())).toEqual([]);
  });
});

describe('commercials on air', () => {
  it('reads the lines of commercial blocks of the dates asked for', async () => {
    const head = '\uFEFFDate;Start;End;Played (s);Length (s);Source;Player;Artist;Title;Album;Year;Genre;File;Ended;Campaign ID;Campaign;Advertiser;Block;Commercial\r\n';
    await writeFile(join(dir, 'as-run-2026-12-01.csv'), `${head}2026-12-01;14:29:00;14:29:25;25;25;player;B;Bakkerij;Kerstbrood;;;;/ads/k.mp3;end;c1;Kerst;Bakkerij Jansen;Half;spot\r\n`);
    await writeFile(join(dir, 'as-run-2026-12-02.csv'), [
      `${head}2026-12-02;09:00:00;09:03:00;180;180;player;A;Band;Song;;;;/m/a.mp3;end`,
      '2026-12-02;09:29:00;09:29:10;10;30;player;A;Garage;Lente;;;;/ads/g.mp3;stop;c2;"Lente; actie";Garage;Half;spot',
      '2026-12-02;09:29:10;09:29:13;3;3;player;A;;Tune;;;;/j/t.mp3;end;;;;Half;jingle',
      '',
    ].join('\r\n'));
    await writeFile(join(dir, 'as-run-2026-12-05.csv'), `${head}2026-12-05;10:29:00;10:29:25;25;25;player;B;B;K;;;;/ads/k.mp3;end;c1;Kerst;B;Half;spot\r\n`);
    const aired = await readAired(dir, '2026-12-01', '2026-12-02');
    expect(aired.map((a: AiredAd) => [a.campaignId, a.campaign, a.advertiser, a.kind, a.played, a.length, a.ended])).toEqual([
      ['c1', 'Kerst', 'Bakkerij Jansen', 'spot', 25, 25, 'end'],
      ['c2', 'Lente; actie', 'Garage', 'spot', 10, 30, 'stop'],
      ['', '', '', 'jingle', 3, 3, 'end'],
    ]);
    expect(aired[0].at).toBe(new Date(2026, 11, 1, 14, 29).getTime());
    await expect(readAired(dir, '../x', '2026-12-02')).rejects.toThrow();
    expect(await readAired(join(dir, 'none'), '2026-12-01', '2026-12-02')).toEqual([]);
  });
});
