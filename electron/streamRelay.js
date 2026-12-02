// Streams and news files, in plain Node (no Electron here, so it can be tested on its own):
//  - serveStream relays an internet stream to the renderer, with the CORS header Web Audio
//    needs, and with the Icecast/Shoutcast title taken out and passed on
//  - news files: their state on disk, and downloading a new one (written next to it first, then
//    moved over the old file, so a player never reads half a file)
import http from 'http';
import https from 'https';
import { promises as fsp } from 'fs';
import { dirname, extname, isAbsolute, join } from 'path';
import { Transform, Readable } from 'stream';
import { IcyStripper } from './icy.js';

const USER_AGENT = 'X-Air Radio Control';
const MAX_REDIRECTS = 4;
const CONNECT_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const NEWS_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.mp4', '.aac', '.webm']);

const isWebUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** A login only follows a redirect within the same server, or from its http to its https address. */
function mayPassLogin(from, to) {
  const a = new URL(from);
  const b = new URL(to);
  return a.origin === b.origin || (a.hostname === b.hostname && a.protocol === 'http:' && !a.port && b.protocol === 'https:' && !b.port);
}

/** HTTP basic auth header; none without a user name or password. */
function loginHeader(auth) {
  const part = value => (typeof value === 'string' ? value : '');
  const user = part(auth?.user);
  const password = part(auth?.password);
  return user || password ? { Authorization: `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}` } : {};
}

/**
 * GET with redirects. Node's http client, not fetch: it also accepts the "ICY 200 OK"
 * answer of older Shoutcast servers. Resolves with the response once the headers are in.
 */
function request(url, headers, redirects = 0) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': USER_AGENT, ...headers } }, res => {
      const location = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && location) {
        res.resume();
        if (redirects >= MAX_REDIRECTS) return reject(new Error('Too many redirects'));
        const next = new URL(location, url).toString();
        if (!isWebUrl(next)) return reject(new Error('Redirect to an unsupported address'));
        const onward = { ...headers };
        if (!mayPassLogin(url, next)) delete onward.Authorization;
        return resolve(request(next, onward, redirects + 1));
      }
      resolve(res);
    });
    req.setTimeout(CONNECT_TIMEOUT_MS, () => req.destroy(new Error('No answer from the server')));
    req.on('error', reject);
  });
}

/** Serves a live stream to the audio element (no ranges: it is live); `onTitle` gets each new title. */
export async function serveStream(streamUrl, onTitle = () => {}) {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
  if (!isWebUrl(streamUrl)) return new Response('Not a web stream', { status: 400, headers });
  let res;
  try {
    res = await request(streamUrl, { 'Icy-MetaData': '1' });
  } catch (error) {
    return new Response(`Stream unavailable: ${error.message}`, { status: 502, headers });
  }
  if (res.statusCode && res.statusCode >= 400) {
    res.resume();
    return new Response(`Stream answered ${res.statusCode}`, { status: 502, headers });
  }
  headers['Content-Type'] = res.headers['content-type'] || 'audio/mpeg';

  const metaint = parseInt(res.headers['icy-metaint'], 10);
  let body = res;
  if (metaint > 0) {
    const stripper = new IcyStripper(metaint, onTitle);
    body = new Transform({
      transform(chunk, _encoding, done) {
        for (const part of stripper.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.length))) this.push(Buffer.from(part));
        done();
      },
    });
    res.pipe(body);
    res.on('error', error => body.destroy(error));
  }
  // The player stops reading (another item, stop): close the connection to the server
  body.on('close', () => res.destroy());
  return new Response(Readable.toWeb(body), { status: 200, headers });
}

// ---------------------------------------------------------------- news files

/** Size and modification time of each file; null for a file that is not there. */
export async function statFiles(paths) {
  return Promise.all(paths.map(async path => {
    try {
      const stat = await fsp.stat(path);
      return stat.isFile() ? { path, mtimeMs: stat.mtimeMs, size: stat.size } : null;
    } catch {
      return null;
    }
  }));
}

/** Where the app keeps a downloaded news file when no file was chosen for it. */
export function newsPath(dir, id, url) {
  if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw new Error('Not a news source');
  if (!isWebUrl(url)) throw new Error('The address must start with http:// or https://');
  const ext = extname(new URL(url).pathname).toLowerCase();
  return join(dir, `${id}${NEWS_EXTENSIONS.has(ext) ? ext : '.mp3'}`);
}

/**
 * Downloads a news file over the old one: written alongside first, then moved over it.
 * `auth`: { user, password } for a server that asks for a login (HTTP basic auth).
 */
export async function downloadNews(url, path, auth) {
  if (!isWebUrl(url)) throw new Error('The address must start with http:// or https://');
  if (typeof path !== 'string' || !isAbsolute(path) || !NEWS_EXTENSIONS.has(extname(path).toLowerCase())) {
    throw new Error('The file must be an audio file (mp3, wav, …) with a full path');
  }
  const res = await request(url, loginHeader(auth));
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error(res.statusCode === 401 || res.statusCode === 403
      ? `User name or password refused (${res.statusCode})`
      : `The server answered ${res.statusCode}`);
  }
  const type = String(res.headers['content-type'] ?? '').toLowerCase();
  if (/html|json|xml/.test(type)) {
    res.resume();
    throw new Error('The server sent a web page instead of audio');
  }
  const temp = `${path}.download`;
  await fsp.mkdir(dirname(path), { recursive: true });
  try {
    const bytes = await saveBody(res, temp);
    // The age of the bulletin is when the server got it, not when it was fetched
    const modified = Date.parse(res.headers['last-modified'] ?? '');
    const modifiedAt = Number.isFinite(modified) ? Math.min(modified, Date.now()) : undefined;
    if (modifiedAt !== undefined) await fsp.utimes(temp, new Date(), new Date(modifiedAt));
    try {
      await fsp.rename(temp, path);
    } catch {
      // Windows: the old file is still open in a player; try once more after a moment
      await new Promise(resolve => setTimeout(resolve, 1000));
      await fsp.rename(temp, path);
    }
    return modifiedAt === undefined ? { bytes } : { bytes, modifiedAt };
  } catch (error) {
    await fsp.rm(temp, { force: true });
    throw error;
  }
}

/** Writes an answer's body to a file; refuses an empty one, or a page. Resolves with its size. */
async function saveBody(res, path) {
  const file = await fsp.open(path, 'w');
  let bytes = 0;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => res.destroy(new Error('Download took too long')), DOWNLOAD_TIMEOUT_MS);
      res.on('data', chunk => {
        // Some servers call their error page audio
        if (bytes === 0 && /^\s*</.test(chunk.subarray(0, 64).toString('latin1'))) {
          res.destroy(new Error('The server sent a web page instead of audio'));
          return;
        }
        bytes += chunk.length;
        if (bytes > MAX_DOWNLOAD_BYTES) res.destroy(new Error('The file is too large'));
        else {
          res.pause();
          file.write(chunk).then(() => res.resume(), error => res.destroy(error));
        }
      });
      res.on('end', () => { clearTimeout(timer); resolve(); });
      res.on('error', error => { clearTimeout(timer); reject(error); });
    });
  } finally {
    await file.close();
  }
  if (bytes === 0) throw new Error('The download was empty');
  return bytes;
}
