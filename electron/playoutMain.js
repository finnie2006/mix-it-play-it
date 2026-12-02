// Main-process side of the built-in playout:
//  - mipi-media://local/<path> serves local audio files to the renderer (range + CORS for Web Audio)
//  - mipi-media://stream/<url> relays an internet stream (see streamMain.js)
//  - mipi-media://art/<path> serves a track's cover (embedded picture, or cover.jpg/folder.jpg next to it)
//  - a music library: folders scanned for audio, tags and duration read with music-metadata
//  - PipeWire stereo outputs on any channel pair of a multichannel interface (Linux)
import { protocol, ipcMain, dialog, BrowserWindow, app } from 'electron';
import { createReadStream, constants as fsConstants, promises as fsp } from 'fs';
import { Readable } from 'stream';
import { execFile, spawn } from 'child_process';
import { createHash } from 'crypto';
import { extname, join, basename, dirname } from 'path';
import { serveStream } from './streamMain.js';

export const MEDIA_SCHEME = 'mipi-media';

const AUDIO_TYPES = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
};

export const isAudioFile = path => extname(path).toLowerCase() in AUDIO_TYPES;

/** Must run before the app is ready. */
export function registerMediaScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  ]);
}

// ---------------------------------------------------------------- media files

/** Serves an audio file with range support (needed for seeking) and CORS (needed for Web Audio). */
async function serveMedia(request) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Accept-Ranges': 'bytes' };
  let filePath;
  let host;
  try {
    const url = new URL(request.url);
    host = url.host;
    filePath = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return new Response('Bad request', { status: 400, headers });
  }
  // An internet stream, relayed (mipi-media://stream/<url>)
  if (host === 'stream') return serveStream(filePath);
  // Only audio files: the renderer never gets general file access through this
  const type = AUDIO_TYPES[extname(filePath).toLowerCase()];
  if (!type) return new Response('Not an audio file', { status: 403, headers });
  if (host === 'art') return serveArtwork(filePath);

  let size;
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error('not a file');
    size = stat.size;
  } catch {
    return new Response('Not found', { status: 404, headers });
  }
  headers['Content-Type'] = type;

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    let start;
    let end;
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(range[2]));
      end = size - 1;
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    }
    return new Response(Readable.toWeb(createReadStream(filePath, { start, end })), {
      status: 206,
      headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
    });
  }
  return new Response(Readable.toWeb(createReadStream(filePath)), {
    status: 200,
    headers: { ...headers, 'Content-Length': String(size) },
  });
}

// ---------------------------------------------------------------- artwork

const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const FOLDER_COVERS = ['cover', 'folder', 'front', 'albumart'];
const ART_CACHE_SIZE = 300;
const NO_ART_RECHECK_MS = 30_000;
const artCache = new Map(); // audio path -> { mtimeMs, data, type } | { mtimeMs, none: true }

/** A cover image next to the file (cover.jpg, folder.png, …), as radio libraries often have. */
async function folderCover(audioPath) {
  let names;
  try {
    names = await fsp.readdir(dirname(audioPath));
  } catch {
    return null;
  }
  for (const wanted of FOLDER_COVERS) {
    const name = names.find(n => {
      const ext = extname(n).toLowerCase();
      return ext in IMAGE_TYPES && basename(n, extname(n)).toLowerCase() === wanted;
    });
    if (name) {
      const data = await fsp.readFile(join(dirname(audioPath), name)).catch(() => null);
      if (data) return { data, type: IMAGE_TYPES[extname(name).toLowerCase()] };
    }
  }
  return null;
}

async function findArtwork(audioPath) {
  mm ??= await import('music-metadata');
  try {
    const { common } = await mm.parseFile(audioPath, { duration: false, skipPostHeaders: true });
    const picture = mm.selectCover(common.picture);
    if (picture?.data?.length) return { data: Buffer.from(picture.data), type: picture.format || 'image/jpeg' };
  } catch {
    // No readable tags: try the folder
  }
  return (await folderCover(audioPath)) ?? { none: true };
}

/** The cover of an audio file; 404 when it has none (the renderer then shows a placeholder). */
async function serveArtwork(audioPath) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=3600' };
  let stat;
  try {
    stat = await fsp.stat(audioPath);
  } catch {
    return new Response('Not found', { status: 404, headers });
  }
  let art = artCache.get(audioPath);
  // "No cover" is re-checked after a while: a cover.jpg may have been added to the folder
  const stale = art?.none && Date.now() - art.checkedAt > NO_ART_RECHECK_MS;
  if (!art || art.mtimeMs !== stat.mtimeMs || stale) {
    art = { ...(await findArtwork(audioPath)), mtimeMs: stat.mtimeMs, checkedAt: Date.now() };
    artCache.set(audioPath, art);
    if (artCache.size > ART_CACHE_SIZE) artCache.delete(artCache.keys().next().value);
  } else {
    // Most recently used goes to the back
    artCache.delete(audioPath);
    artCache.set(audioPath, art);
  }
  if (art.none) return new Response('No artwork', { status: 404, headers });
  return new Response(art.data, { status: 200, headers: { ...headers, 'Content-Type': art.type, 'Content-Length': String(art.data.length) } });
}

// ---------------------------------------------------------------- library

const CACHE_VERSION = 2; // 2: bpm
const PARSE_CONCURRENCY = 6;
const MAX_FILES = 100_000;

let cache = null; // Map path -> entry
let cacheDirty = false;
let scanning = null;

const cachePath = () => join(app.getPath('userData'), 'playout-library.json');

async function loadCache() {
  if (cache) return cache;
  cache = new Map();
  try {
    const stored = JSON.parse(await fsp.readFile(cachePath(), 'utf8'));
    if (stored.version === CACHE_VERSION) for (const entry of stored.entries) cache.set(entry.path, entry);
  } catch {
    // First run, or an unreadable cache: start empty
  }
  return cache;
}

async function saveCache() {
  if (!cacheDirty || !cache) return;
  cacheDirty = false;
  const tmp = `${cachePath()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify({ version: CACHE_VERSION, entries: [...cache.values()] }));
  await fsp.rename(tmp, cachePath());
}

/** "Artist - Title" from a file name, for files without tags. */
function guessFromName(path) {
  const name = basename(path, extname(path)).replace(/_/g, ' ').trim();
  const dash = name.indexOf(' - ');
  return dash > 0 ? { artist: name.slice(0, dash).trim(), title: name.slice(dash + 3).trim() } : { artist: '', title: name };
}

let mm = null;
async function readTags(path, stat) {
  mm ??= await import('music-metadata');
  const fallback = guessFromName(path);
  const entry = { path, mtimeMs: stat.mtimeMs, size: stat.size, ...fallback, album: '', genre: '', year: null, bpm: null, duration: null };
  try {
    const { common, format } = await mm.parseFile(path, { skipCovers: true, duration: false });
    entry.title = common.title?.trim() || fallback.title;
    entry.artist = common.artist?.trim() || (common.title ? '' : fallback.artist);
    entry.album = common.album?.trim() || '';
    entry.genre = common.genre?.[0]?.trim() || '';
    entry.year = common.year ?? null;
    entry.bpm = Number.isFinite(common.bpm) && common.bpm > 0 ? Math.round(common.bpm) : null;
    entry.duration = Number.isFinite(format.duration) ? format.duration : null;
  } catch {
    // Unreadable tags: keep what the file name tells
  }
  return entry;
}

/** Metadata for files, from the cache when unchanged on disk. */
async function describeFiles(paths, onProgress) {
  const entries = await loadCache();
  const result = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < paths.length) {
      const path = paths[next++];
      try {
        const stat = await fsp.stat(path);
        let entry = entries.get(path);
        if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
          entry = await readTags(path, stat);
          entries.set(path, entry);
          cacheDirty = true;
        }
        result.push(entry);
      } catch {
        // File vanished during the scan
      }
      done++;
      if (onProgress && done % 50 === 0) onProgress(done, paths.length);
    }
  };
  await Promise.all(Array.from({ length: PARSE_CONCURRENCY }, worker));
  return result;
}

async function walk(folder, out) {
  let dirents;
  try {
    dirents = await fsp.readdir(folder, { withFileTypes: true });
  } catch {
    return; // Unreadable or missing folder
  }
  for (const dirent of dirents) {
    if (out.length >= MAX_FILES) return;
    if (dirent.name.startsWith('.')) continue;
    const full = join(folder, dirent.name);
    if (dirent.isDirectory()) await walk(full, out);
    else if (dirent.isFile() && isAudioFile(full)) out.push(full);
  }
}

/** Every audio file under a folder (recursive), without reading tags. */
export async function listAudioFiles(folder) {
  const out = [];
  await walk(folder, out);
  return out;
}

async function scanLibrary(folders, sender) {
  const paths = [];
  for (const folder of folders) await walk(folder, paths);
  const send = (done, total) => { if (!sender.isDestroyed()) sender.send('playout-library-progress', { done, total }); };
  send(0, paths.length);
  const entries = await describeFiles(paths, send);
  send(paths.length, paths.length);
  // Forget files that are no longer in any library folder
  const keep = new Set(paths);
  for (const path of cache.keys()) {
    if (!keep.has(path) && folders.some(f => path.startsWith(f))) {
      cache.delete(path);
      cacheDirty = true;
    }
  }
  await saveCache();
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

// ---------------------------------------------------------------- mix points & analysis

// Mix points and loudness analysis live in a file in the app's data folder, so they
// survive a reinstall or cleared browser storage, and can be exported to another PC.
const DATA_VERSION = 1;
const dataPath = () => join(app.getPath('userData'), 'playout-data.json');

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** Keeps only the known shape: { cues: {path: {...numbers}}, analysis: {path: {...}} }. */
function sanitizeData(raw) {
  const out = { version: DATA_VERSION, cues: {}, analysis: {} };
  if (!isPlainObject(raw)) return out;
  const numbers = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)));
  if (isPlainObject(raw.cues)) {
    for (const [key, cues] of Object.entries(raw.cues)) if (isPlainObject(cues)) out.cues[key] = numbers(cues);
  }
  if (isPlainObject(raw.analysis)) {
    for (const [key, a] of Object.entries(raw.analysis)) {
      if (!isPlainObject(a)) continue;
      out.analysis[key] = { ...numbers(a), cues: isPlainObject(a.cues) ? numbers(a.cues) : {} };
    }
  }
  return out;
}

async function loadData() {
  try {
    return sanitizeData(JSON.parse(await fsp.readFile(dataPath(), 'utf8')));
  } catch {
    return null; // First run: the renderer moves over what it had in browser storage
  }
}

async function saveData(data) {
  const tmp = `${dataPath()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(sanitizeData(data)));
  await fsp.rename(tmp, dataPath());
}

/** Which of these files cannot be read (missing, moved, no permission). */
async function missingFiles(paths) {
  const missing = [];
  await Promise.all(paths.map(async path => {
    try {
      await fsp.access(path, fsConstants.R_OK);
    } catch {
      missing.push(path);
    }
  }));
  return missing;
}

// ---------------------------------------------------------------- PipeWire outputs

function run(cmd, args, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

const VIRTUAL_PREFIX = 'mipi.playout.';
const loopbacks = new Map(); // node name -> { child, serial of the interface it plays into }

async function readPipewireSinks() {
  const dump = JSON.parse(await run('pw-dump', []));
  return dump
    .map(obj => obj?.info?.props)
    .filter(p => p && p['media.class'] === 'Audio/Sink' && p['node.name']);
}

async function pipewireSinks() {
  if (process.platform !== 'linux') return [];
  try {
    return await readPipewireSinks();
  } catch {
    return [];
  }
}

/** Changes when an interface is unplugged and plugged in again. */
const sinkSerial = p => String(p['object.serial'] ?? p['object.id'] ?? '');

/** Connected outputs by name, with their serial; null when PipeWire does not answer. */
async function pipewireSinkSerials() {
  if (process.platform !== 'linux') return null;
  try {
    return Object.fromEntries((await readPipewireSinks()).map(p => [String(p['node.name']), sinkSerial(p)]));
  } catch {
    return null;
  }
}

/** Ends our loopback for a pair and waits until its output is gone. */
async function dropLoopback(nodeName) {
  const loopback = loopbacks.get(nodeName);
  if (!loopback) return;
  loopbacks.delete(nodeName);
  loopback.child.kill();
  for (let i = 0; i < 20; i++) {
    if (!(await pipewireSinks()).some(p => p['node.name'] === nodeName)) return;
    await new Promise(r => setTimeout(r, 100));
  }
}

/** Interfaces with more than two output channels (e.g. "XR18 Pro", 18 channels). */
async function listMultichannelSinks() {
  return (await pipewireSinks())
    .filter(p => !String(p['node.name']).startsWith(VIRTUAL_PREFIX) && Number(p['audio.channels']) > 2)
    .map(p => ({
      name: String(p['node.name']),
      description: String(p['node.description'] || p['node.nick'] || p['node.name']),
      channels: Number(p['audio.channels']),
    }));
}

export const pairLabel = (description, offset) => `${description} · USB ${offset + 1}–${offset + 2}`;

/**
 * Makes sure a stereo output exists that plays into channels offset+1/offset+2 of a
 * multichannel sink. Returns the label the renderer finds it under.
 */
async function ensurePairOutput(sinkName, offset) {
  let sinks = await readPipewireSinks();
  const sink = sinks.find(p => p['node.name'] === sinkName);
  const hash = createHash('sha1').update(sinkName).digest('hex').slice(0, 8);
  const nodeName = `${VIRTUAL_PREFIX}${hash}.${offset + 1}-${offset + 2}`;
  if (!sink) {
    // Its output would lead nowhere, also once the interface is back
    await dropLoopback(nodeName);
    throw new Error('This audio interface is not connected');
  }
  const serial = sinkSerial(sink);
  const existing = loopbacks.get(nodeName);
  if (existing && existing.serial !== serial) {
    await dropLoopback(nodeName);
    sinks = await readPipewireSinks();
  }
  const positions = String(sink['audio.position'] || '').split(',').map(s => s.trim()).filter(Boolean);
  const channels = Number(sink['audio.channels']) || positions.length;
  if (offset < 0 || offset + 1 >= channels) throw new Error('This interface does not have those channels');
  const left = positions[offset] || `AUX${offset}`;
  const right = positions[offset + 1] || `AUX${offset + 1}`;
  const description = String(sink['node.description'] || sinkName);
  const label = pairLabel(description, offset);

  // Already there (ours, or left over from an earlier run): reuse it
  if (sinks.some(p => p['node.name'] === nodeName)) return { label, serial };

  const child = spawn('pw-loopback', [
    '-n', nodeName,
    '-c', '2',
    '-m', '[FL FR]',
    `--capture-props=media.class=Audio/Sink node.name=${nodeName} node.description="${label.replace(/"/g, "'")}" priority.session=1 priority.driver=1`,
    // Never fall back to another output if the interface goes away: that could put audio on the wrong speakers
    `--playback-props=target.object=${sinkName} audio.position=[${left} ${right}] stream.dont-remix=true node.dont-reconnect=true node.passive=true`,
  ], { stdio: 'ignore' });
  loopbacks.set(nodeName, { child, serial });
  const forget = () => {
    if (loopbacks.get(nodeName)?.child === child) loopbacks.delete(nodeName);
  };
  child.on('exit', forget);
  child.on('error', forget);

  // Wait until PipeWire (and through it Chromium) can see the new output
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 100));
    if ((await pipewireSinks()).some(p => p['node.name'] === nodeName)) return { label, serial };
    if (child.exitCode !== null) break;
  }
  throw new Error('Could not create the output (is pw-loopback installed?)');
}

export function stopPlayout() {
  for (const { child } of loopbacks.values()) child.kill();
  loopbacks.clear();
  void saveCache().catch(() => {});
}

// ---------------------------------------------------------------- IPC

export function registerPlayout() {
  protocol.handle(MEDIA_SCHEME, serveMedia);

  ipcMain.handle('playout-pick-files', async (event, multiple = true) => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Add audio',
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name: 'Audio', extensions: Object.keys(AUDIO_TYPES).map(ext => ext.slice(1)) }],
    });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle('playout-pick-folder', async event => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Add music folder',
      properties: ['openDirectory'],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  ipcMain.handle('playout-library-scan', async (event, folders) => {
    if (!Array.isArray(folders)) return [];
    // One scan at a time; a second request waits for the running one
    while (scanning) await scanning.catch(() => {});
    scanning = scanLibrary(folders.filter(f => typeof f === 'string'), event.sender);
    try {
      return await scanning;
    } finally {
      scanning = null;
    }
  });

  ipcMain.handle('playout-describe', async (event, paths) => {
    if (!Array.isArray(paths)) return [];
    const entries = await describeFiles(paths.filter(p => typeof p === 'string' && isAudioFile(p)));
    void saveCache().catch(() => {});
    return entries;
  });

  ipcMain.handle('playout-data-load', async () => loadData());
  ipcMain.handle('playout-data-save', async (event, data) => {
    await saveData(data);
    return true;
  });
  ipcMain.handle('playout-data-export', async (event, data) => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Export mix points',
      defaultPath: 'mix-points.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await fsp.writeFile(result.filePath, JSON.stringify(sanitizeData(data), null, 1));
    return true;
  });
  ipcMain.handle('playout-data-import', async event => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Import mix points',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return sanitizeData(JSON.parse(await fsp.readFile(result.filePaths[0], 'utf8')));
  });
  ipcMain.handle('playout-check-files', async (event, paths) =>
    Array.isArray(paths) ? missingFiles(paths.filter(p => typeof p === 'string').slice(0, 5000)) : []);

  ipcMain.handle('playout-pw-serials', async () => pipewireSinkSerials());
  ipcMain.handle('playout-pw-sinks', async () => listMultichannelSinks());

  ipcMain.handle('playout-pw-ensure', async (event, sinkName, offset) => {
    try {
      return { success: true, ...(await ensurePairOutput(String(sinkName), Number(offset))) };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });
}
