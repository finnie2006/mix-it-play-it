// The music database on disk, and what the as-run log tells about each track.
// No Electron specifics: tested on its own.
import { promises as fsp } from 'fs';
import { join } from 'path';

// ---------------------------------------------------------------- catalog

/**
 * The stored catalog; null when there is none yet. A file that is not JSON is put aside
 * (never overwritten); any other read error is thrown, so nothing is saved over the file.
 */
export async function readCatalog(path) {
  let text;
  try {
    text = await fsp.readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    await fsp.rename(path, `${path}.damaged-${Date.now()}`);
    return null;
  }
}

let writes = Promise.resolve();

/** Saved in one go, one write at a time. */
export function writeCatalog(path, catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) throw new Error('Not a catalog');
  const json = JSON.stringify(catalog);
  const write = writes.then(async () => {
    await fsp.writeFile(`${path}.tmp`, json);
    await fsp.rename(`${path}.tmp`, path);
  });
  writes = write.catch(() => {});
  return write;
}

// ---------------------------------------------------------------- as-run log

/** The fields of one line of a semicolon-separated file. */
export function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (line[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ';') {
      fields.push(field);
      field = '';
    } else field += c;
  }
  fields.push(field);
  return fields;
}

const LOG = /^as-run-(\d{4})-(\d{2})-(\d{2})\.csv$/;
/** Days of log looked at. */
export const HISTORY_DAYS = 730;

/** What went on air, from one log file: { at, source, player, artist, title, path }. */
async function readLog(path) {
  const text = (await fsp.readFile(path, 'utf8')).replace(/^﻿/, '');
  return text.split(/\r?\n/).slice(1).flatMap(line => {
    if (!line) return [];
    const [date, start, , , , source, player, artist, title, , , , file] = parseCsvLine(line);
    const at = new Date(`${date}T${start}`).getTime();
    return Number.isFinite(at) && title !== undefined ? [{ at, source, player, artist, title, path: file ?? '' }] : [];
  });
}

async function logFiles(dir) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  return names.filter(name => LOG.test(name)).sort().reverse().slice(0, HISTORY_DAYS).map(name => join(dir, name));
}

/** Per file path: when it was last on air and how often. */
export async function readPlayStats(dir) {
  const stats = {};
  for (const file of await logFiles(dir)) {
    const rows = await readLog(file).catch(() => []);
    for (const { path, at } of rows) {
      if (!path) continue;
      const found = Object.hasOwn(stats, path) ? stats[path] : null;
      stats[path] = { last: Math.max(found?.last ?? 0, at), count: (found?.count ?? 0) + 1 };
    }
  }
  return stats;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AD_KINDS = ['spot', 'reminder', 'jingle'];
/** Days of log read for one report at most. */
export const AIRED_DAYS = 400;

/** The commercials on air from one date to another (inclusive), oldest first, for proof of broadcast. */
export async function readAired(dir, from, to) {
  if (typeof from !== 'string' || typeof to !== 'string' || !DATE.test(from) || !DATE.test(to)) throw new Error('Not a date');
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const dates = names.flatMap(name => {
    const match = LOG.exec(name);
    const date = match ? `${match[1]}-${match[2]}-${match[3]}` : null;
    return date && date >= from && date <= to ? [date] : [];
  }).sort().slice(-AIRED_DAYS);
  const found = [];
  for (const date of dates) {
    const text = await fsp.readFile(join(dir, `as-run-${date}.csv`), 'utf8').catch(() => '');
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(1)) {
      if (!line) continue;
      const fields = parseCsvLine(line);
      const kind = fields[18];
      if (!AD_KINDS.includes(kind)) continue;
      const [day, start, , played, length, , , artist, title, , , , path, ended, campaignId, campaign, advertiser, block] = fields;
      const at = new Date(`${day}T${start}`).getTime();
      if (!Number.isFinite(at)) continue;
      found.push({
        at, played: Number(played) || 0, length: length === '' ? null : Number(length), title: title ?? '', advertiser: advertiser || artist || '',
        path: path ?? '', ended: ended ?? '', campaignId: campaignId ?? '', campaign: campaign ?? '', block: block ?? '', kind,
      });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Everything on air since a moment (ms since epoch), from the as-run log. */
export async function readRecent(dir, since) {
  const found = [];
  for (const file of await logFiles(dir)) {
    const rows = await readLog(file).catch(() => []);
    // Newest day first. A day that is wholly older ends it; an unreadable or empty one does not
    if (rows.length && rows.every(row => row.at < since)) break;
    for (const { at, path, artist, title } of rows) if (at >= since) found.push({ at, path, artist, title });
  }
  return found;
}

/** The last times a track (by path) or an artist (by name) was on air, newest first. */
export async function readHistory(dir, { path, artist }, limit = 200) {
  const wanted = artist?.trim().toLowerCase();
  const found = [];
  for (const file of await logFiles(dir)) {
    const rows = await readLog(file).catch(() => []);
    found.push(...rows.filter(row => (path ? row.path === path : !!wanted && row.artist.trim().toLowerCase() === wanted)).reverse());
    if (found.length >= limit) break;
  }
  return found.sort((a, b) => b.at - a.at).slice(0, limit);
}
