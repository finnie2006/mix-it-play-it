// Saved playlists (one JSON file each in the app's data folder) and M3U import/export.
// No Electron specifics: tested on its own.
import { promises as fsp } from 'fs';
import { createHash } from 'crypto';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'path';

const FILE = /^[0-9a-f]{16}\.json$/;
export const MAX_NAME = 80;
const MAX_ITEMS = 5000;

export const cleanName = name => (typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME) : '');
/** One file per name; upper and lower case are the same name. */
const fileOf = (dir, name) => join(dir, `${createHash('sha1').update(name.toLowerCase()).digest('hex').slice(0, 16)}.json`);

async function readFile(path) {
  const data = JSON.parse(await fsp.readFile(path, 'utf8'));
  if (!cleanName(data?.name) || !Array.isArray(data.items)) throw new Error('Not a playlist');
  return { name: cleanName(data.name), savedAt: Number(data.savedAt) || 0, items: data.items };
}

/** Every saved playlist, by name. Unreadable files are left out. */
export async function readPlaylists(dir) {
  let names;
  try {
    names = (await fsp.readdir(dir)).filter(name => FILE.test(name));
  } catch {
    return [];
  }
  const lists = await Promise.all(names.map(name => readFile(join(dir, name)).catch(() => null)));
  return lists.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

export async function listPlaylists(dir) {
  return (await readPlaylists(dir)).map(({ name, savedAt, items }) => ({
    name,
    savedAt,
    count: items.length,
    duration: items.reduce((sum, item) => sum + (Number(item?.duration) || 0), 0),
  }));
}

export const loadPlaylist = async (dir, name) => (await readFile(fileOf(dir, cleanName(name)))).items;

/** Saves a playlist (replacing one with the same name) in one go. */
export async function savePlaylist(dir, name, items, savedAt = Date.now()) {
  const clean = cleanName(name);
  if (!clean) throw new Error('A playlist needs a name');
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new Error('Not a playlist');
  await fsp.mkdir(dir, { recursive: true });
  const path = fileOf(dir, clean);
  await fsp.writeFile(`${path}.tmp`, JSON.stringify({ name: clean, savedAt, items }));
  await fsp.rename(`${path}.tmp`, path);
}

export const deletePlaylist = (dir, name) => fsp.unlink(fileOf(dir, cleanName(name)));

// ---------------------------------------------------------------- M3U

const isUrl = value => /^https?:\/\//i.test(value);

/** Text of an M3U file: UTF-8, or Latin-1 as older programs write. */
export function decodeM3u(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('latin1').decode(bytes);
  }
}

/** The tracks in an M3U playlist. Relative paths are relative to the playlist's folder. */
export function parseM3u(text, folder, isAudio = () => true) {
  const items = [];
  let info = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
    const line = raw.trim();
    const extinf = /^#EXTINF:\s*(-?[\d.]+)[^,]*,(.*)$/i.exec(line);
    if (extinf) {
      const seconds = Number(extinf[1]);
      const label = extinf[2].trim();
      const dash = label.indexOf(' - ');
      info = {
        ...(seconds > 0 ? { duration: seconds } : {}),
        ...(dash > 0 ? { artist: label.slice(0, dash).trim(), title: label.slice(dash + 3).trim() } : label ? { title: label } : {}),
      };
      continue;
    }
    if (!line || line.startsWith('#')) continue;
    if (isUrl(line)) items.push({ ...info, streamUrl: line });
    else {
      // file:///music/a%20b.mp3
      let path = line;
      if (/^file:\/\//i.test(line)) {
        try {
          path = decodeURIComponent(line.replace(/^file:\/\/(localhost)?/i, '')).replace(/^\/(?=[A-Za-z]:)/, '');
        } catch {
          path = line;
        }
      }
      // A list made on Windows, read elsewhere, still has its relative folders
      const windowsPath = /^[A-Za-z]:[\\/]|^\\\\/.test(path);
      if (!windowsPath && process.platform !== 'win32') path = path.replace(/\\/g, '/');
      const full = windowsPath || isAbsolute(path) ? path : resolve(folder, path);
      if (isAudio(full)) items.push({ ...info, path: full });
    }
    info = null;
  }
  return items.slice(0, MAX_ITEMS);
}

export const readM3u = async (path, isAudio) => parseM3u(decodeM3u(await fsp.readFile(path)), dirname(path), isAudio);

const oneLine = value => String(value ?? '').replace(/[\r\n]+/g, ' ').trim();

export function formatM3u(items) {
  const lines = ['#EXTM3U'];
  for (const item of items) {
    const target = oneLine(item?.path || item?.streamUrl);
    if (!target) continue;
    const title = oneLine(item.title) || basename(target, extname(target));
    const label = item.artist ? `${oneLine(item.artist)} - ${title}` : title;
    lines.push(`#EXTINF:${Number(item.duration) > 0 ? Math.round(item.duration) : -1},${label}`, target);
  }
  return `${lines.join('\r\n')}\r\n`;
}
