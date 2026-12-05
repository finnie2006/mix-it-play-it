// Main-process side of the broadcast tools:
//  - as-run log: one CSV file per day in the app data folder, plus export over a date range
//  - now playing: text file, webhook and Icecast metadata for the item on air
//  - voice tracks: recordings saved as WAV in the app data folder
//  - fallback folder: the audio files in it, for automation when the playlist runs out
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { promises as fsp } from 'fs';
import { dirname, join } from 'path';
import { listAudioFiles } from './playoutMain.js';

// ---------------------------------------------------------------- as-run log

export const asRunDir = () => join(app.getPath('userData'), 'as-run');
// Semicolons: Excel with Dutch (and most European) settings opens these columns directly
const SEP = ';';
const HEADER = [
  'Date', 'Start', 'End', 'Played (s)', 'Length (s)', 'Source', 'Player', 'Artist', 'Title', 'Album', 'Year', 'Genre', 'File', 'Ended',
  // Only on lines of commercial blocks
  'Campaign ID', 'Campaign', 'Advertiser', 'Block', 'Commercial',
];
const AD_KINDS = ['spot', 'reminder', 'jingle'];

const pad = n => String(n).padStart(2, '0');
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const csvField = value => {
  const text = value === undefined || value === null ? '' : String(value);
  return /[";\r\n,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const csvRow = fields => fields.map(csvField).join(SEP);

const str = (value, max = 500) => (typeof value === 'string' ? value.slice(0, max) : '');
const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** One line of the log; null when the entry is not usable. */
export function asRunLine(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const startedAt = num(entry.startedAt);
  const endedAt = num(entry.endedAt);
  if (startedAt === null || endedAt === null || endedAt < startedAt) return null;
  const start = new Date(startedAt);
  const end = new Date(endedAt);
  const length = num(entry.duration);
  return {
    date: localDate(start),
    line: csvRow([
      localDate(start),
      localTime(start),
      localTime(end),
      Math.round((endedAt - startedAt) / 1000),
      length === null ? '' : Math.round(length),
      str(entry.source, 20),
      str(entry.player, 10),
      str(entry.artist),
      str(entry.title),
      str(entry.album),
      num(entry.year) ?? '',
      str(entry.genre, 100),
      str(entry.path, 2000),
      str(entry.ended, 20),
      ...(entry.ad && typeof entry.ad === 'object' && AD_KINDS.includes(entry.ad.kind)
        ? [str(entry.ad.campaignId, 120), str(entry.ad.campaign, 120), str(entry.ad.advertiser, 120), str(entry.ad.block, 120), entry.ad.kind]
        : []),
    ]),
  };
}

let writeQueue = Promise.resolve();

async function appendAsRun(entry) {
  const row = asRunLine(entry);
  if (!row) return false;
  const file = join(asRunDir(), `as-run-${row.date}.csv`);
  // One write at a time, so lines never interleave
  writeQueue = writeQueue.then(async () => {
    await fsp.mkdir(asRunDir(), { recursive: true });
    let exists = true;
    try {
      await fsp.access(file);
    } catch {
      exists = false;
    }
    await fsp.appendFile(file, `${exists ? '' : `﻿${csvRow(HEADER)}\r\n`}${row.line}\r\n`, 'utf8');
  }).catch(error => console.error('As-run log write failed:', error));
  await writeQueue;
  return true;
}

const DAY = /^as-run-(\d{4}-\d{2}-\d{2})\.csv$/;

/** Days that have a log, newest first. */
async function asRunDays() {
  try {
    return (await fsp.readdir(asRunDir())).map(n => DAY.exec(n)?.[1]).filter(Boolean).sort().reverse();
  } catch {
    return [];
  }
}

async function exportAsRun(sender, from, to) {
  const valid = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!valid(from) || !valid(to)) throw new Error('Invalid date range');
  const days = (await asRunDays()).filter(d => d >= from && d <= to).sort();
  if (!days.length) return { saved: false, rows: 0 };
  const lines = [];
  for (const day of days) {
    const content = await fsp.readFile(join(asRunDir(), `as-run-${day}.csv`), 'utf8');
    lines.push(...content.replace(/^﻿/, '').split(/\r?\n/).slice(1).filter(Boolean));
  }
  const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), {
    title: 'Export as-run log',
    defaultPath: from === to ? `as-run-${from}.csv` : `as-run-${from}-to-${to}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (result.canceled || !result.filePath) return { saved: false, rows: lines.length };
  await fsp.writeFile(result.filePath, `﻿${csvRow(HEADER)}\r\n${lines.join('\r\n')}\r\n`, 'utf8');
  return { saved: true, rows: lines.length };
}

// ---------------------------------------------------------------- now playing

const TIMEOUT_MS = 5000;

const httpUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

async function timedFetch(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Sends the item on air everywhere that is switched on; resolves with an error message per target that failed. */
async function publishNowPlaying(payload) {
  const errors = {};
  if (!payload || typeof payload !== 'object' || !payload.outputs) return errors;
  const { outputs, text } = payload;
  const track = payload.track ?? {};
  const line = str(text, 1000);
  const jobs = [];

  if (outputs.textFile?.enabled && str(outputs.textFile.path)) {
    jobs.push((async () => {
      const path = str(outputs.textFile.path, 2000);
      await fsp.mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.tmp`;
      await fsp.writeFile(tmp, line, 'utf8');
      await fsp.rename(tmp, path);
    })().catch(error => { errors.textFile = error.message; }));
  }

  if (outputs.webhook?.enabled) {
    const url = httpUrl(outputs.webhook.url);
    if (!url) errors.webhook = 'Not a valid http(s) address';
    else {
      jobs.push(timedFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: line,
          artist: str(track.artist),
          title: str(track.title),
          album: str(track.album),
          year: num(track.year),
          genre: str(track.genre),
          duration: num(track.duration),
          kind: str(track.kind, 20) || 'music',
          startedAt: new Date().toISOString(),
        }),
      }).catch(error => { errors.webhook = error.name === 'AbortError' ? 'No answer (timeout)' : error.message; }));
    }
  }

  if (outputs.icecast?.enabled) {
    const base = httpUrl(outputs.icecast.url);
    if (!base) errors.icecast = 'Not a valid http(s) address';
    else {
      const url = new URL('/admin/metadata', base);
      url.searchParams.set('mount', str(outputs.icecast.mount, 200) || '/stream');
      url.searchParams.set('mode', 'updinfo');
      url.searchParams.set('song', line);
      const auth = Buffer.from(`${str(outputs.icecast.user, 200)}:${str(outputs.icecast.password, 500)}`).toString('base64');
      jobs.push(timedFetch(url, { headers: { Authorization: `Basic ${auth}` } })
        .catch(error => { errors.icecast = error.name === 'AbortError' ? 'No answer (timeout)' : error.message; }));
    }
  }

  await Promise.all(jobs);
  return errors;
}

// ---------------------------------------------------------------- voice tracks

const voiceDir = () => join(app.getPath('userData'), 'voicetracks');
const MAX_VOICE_BYTES = 300 * 1024 * 1024;

async function saveVoiceTrack(data, name) {
  if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) throw new Error('No audio data');
  const bytes = Buffer.from(data instanceof ArrayBuffer ? data : data.buffer);
  if (bytes.length === 0 || bytes.length > MAX_VOICE_BYTES) throw new Error('Recording is empty or too large');
  const safe = str(name, 80).replace(/[^\w.-]+/g, '_') || 'voicetrack';
  await fsp.mkdir(voiceDir(), { recursive: true });
  const path = join(voiceDir(), `${safe}.wav`);
  await fsp.writeFile(path, bytes);
  return path;
}

// ---------------------------------------------------------------- IPC

export function registerBroadcast() {
  ipcMain.handle('asrun-append', async (event, entry) => appendAsRun(entry));
  ipcMain.handle('asrun-days', async () => asRunDays());
  ipcMain.handle('asrun-export', async (event, from, to) => exportAsRun(event.sender, from, to));
  ipcMain.handle('asrun-open-folder', async () => {
    await fsp.mkdir(asRunDir(), { recursive: true });
    return shell.openPath(asRunDir());
  });
  ipcMain.handle('nowplaying-publish', async (event, payload) => publishNowPlaying(payload));
  ipcMain.handle('nowplaying-pick-file', async event => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Now playing text file',
      defaultPath: 'nowplaying.txt',
      filters: [{ name: 'Text', extensions: ['txt'] }],
    });
    return result.canceled ? null : result.filePath ?? null;
  });
  ipcMain.handle('voicetrack-save', async (event, data, name) => saveVoiceTrack(data, name));
  ipcMain.handle('fallback-list', async (event, folder) => (typeof folder === 'string' && folder ? listAudioFiles(folder) : []));
}
