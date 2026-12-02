/// <reference types="node" />
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fromSavedItems, toSavedItems } from '@/lib/playout/savedPlaylist';
// @ts-expect-error plain JavaScript module of the Electron main process
import { decodeM3u, deletePlaylist, formatM3u, listPlaylists, loadPlaylist, parseM3u, savePlaylist } from '../../electron/playlistFiles.js';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'mipi-playlists-')); });
afterEach(() => rm(dir, { recursive: true }));

describe('saved playlists', () => {
  it('saves, lists, replaces (whatever the case of the name) and deletes', async () => {
    await savePlaylist(dir, ' Friday  14:00 ', [{ path: '/a.mp3', duration: 60 }, { path: '/b.mp3', duration: 30 }], 1);
    await savePlaylist(dir, '../../evil', [], 2);
    await writeFile(join(dir, '0123456789abcdef.json'), 'broken');
    expect(await listPlaylists(dir)).toEqual([
      { name: '../../evil', savedAt: 2, count: 0, duration: 0 },
      { name: 'Friday 14:00', savedAt: 1, count: 2, duration: 90 },
    ]);
    await savePlaylist(dir, 'friday 14:00', [{ path: '/c.mp3' }], 3);
    expect(await loadPlaylist(dir, 'Friday 14:00')).toEqual([{ path: '/c.mp3' }]);
    await deletePlaylist(dir, 'FRIDAY 14:00');
    expect((await listPlaylists(dir)).map((l: { name: string }) => l.name)).toEqual(['../../evil']);
    await expect(savePlaylist(dir, '  ', [])).rejects.toThrow();
  });

  it('keeps timing and links, but not what belongs to one broadcast', () => {
    const saved = toSavedItems([
      { id: 'a', title: 'A', path: '/a.mp3', played: true, fallback: true, fixedTime: '14:00', fixedMode: 'soft', linkNext: true },
      { id: 'b', title: 'B', blobUrl: 'blob:x' },
    ]);
    const [item, ...rest] = fromSavedItems(JSON.parse(JSON.stringify(saved)));
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ title: 'A', path: '/a.mp3', fixedTime: '14:00', fixedMode: 'soft', linkNext: true });
    expect(item.id).not.toBe('a');
    expect(item.played).toBeUndefined();
    expect(item.fallback).toBeUndefined();
  });

  it('leaves out what is not a playlist item', () => {
    expect(fromSavedItems('x')).toEqual([]);
    expect(fromSavedItems([null, 3, {}, { streamUrl: 'file:///etc/passwd' }])).toEqual([]);
    expect(fromSavedItems([{ streamUrl: 'https://s.example/live' }])[0]).toMatchObject({ kind: 'stream', duration: 3600 });
  });
});

describe('M3U', () => {
  it('reads relative and absolute paths, streams and titles', () => {
    const text = '﻿#EXTM3U\r\n#EXTINF:215,Artist - Song\r\nsub/song.mp3\r\n# comment\r\n/abs/b.flac\r\nnotes.txt\r\n#EXTINF:-1,Radio\r\nhttps://s.example/live\r\nfile:///m/a%20b.mp3\r\n';
    expect(parseM3u(text, '/lists', (p: string) => !p.endsWith('.txt'))).toEqual([
      { duration: 215, artist: 'Artist', title: 'Song', path: resolve('/lists', 'sub/song.mp3') },
      { path: '/abs/b.flac' },
      { title: 'Radio', streamUrl: 'https://s.example/live' },
      { path: '/m/a b.mp3' },
    ]);
  });

  it('reads older Latin-1 files', () => {
    expect(decodeM3u(Buffer.from('Beyonc\xe9.mp3', 'latin1'))).toBe('Beyoncé.mp3');
    expect(decodeM3u(Buffer.from('Beyoncé.mp3', 'utf8'))).toBe('Beyoncé.mp3');
  });

  it('writes what it can read back', () => {
    const items = [{ path: '/m/a.mp3', artist: 'A', title: 'T\nX', duration: 61.4 }, { title: 'no file' }];
    const text = formatM3u(items);
    expect(text).toBe('#EXTM3U\r\n#EXTINF:61,A - T X\r\n/m/a.mp3\r\n');
    expect(parseM3u(text, '/')).toEqual([{ duration: 61, artist: 'A', title: 'T X', path: '/m/a.mp3' }]);
  });
});
