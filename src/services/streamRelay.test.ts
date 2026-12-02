import http from 'node:http';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { downloadNews, newsPath, serveStream, statFiles } from '../../electron/streamRelay.js';

const METAINT = 16;
const audio = (fill: number) => Buffer.alloc(METAINT, fill);
const meta = (text: string) => {
  const data = Buffer.from(text);
  const length = Math.ceil(data.length / 16);
  const block = Buffer.alloc(1 + length * 16);
  block[0] = length;
  data.copy(block, 1);
  return block;
};

let server: http.Server;
let base = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/live') {
      // An Icecast-like stream: metadata after every 16 bytes of audio, when asked for
      const withMeta = req.headers['icy-metadata'] === '1';
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', ...(withMeta ? { 'icy-metaint': String(METAINT) } : {}) });
      const parts = [audio(1), meta("StreamTitle='Artist - One';"), audio(2), Buffer.from([0]), audio(3), meta("StreamTitle='Artist - Two';")];
      res.end(withMeta ? Buffer.concat(parts) : Buffer.concat([audio(1), audio(2), audio(3)]));
    } else if (req.url === '/moved') {
      res.writeHead(302, { Location: '/live' });
      res.end();
    } else if (req.url === '/news.mp3') {
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.end(Buffer.from('new news'));
    } else if (req.url === '/dated.mp3') {
      res.writeHead(200, { 'Last-Modified': 'Wed, 02 Dec 2026 06:00:00 GMT' });
      res.end('old bulletin');
    } else if (req.url === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html>Sign in</html>');
    } else if (req.url === '/page.mp3') {
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.end('\n<!doctype html><p>Error');
    } else if (req.url === '/private.mp3') {
      const ok = req.headers.authorization === `Basic ${Buffer.from('studio:gehéim').toString('base64')}`;
      res.writeHead(ok ? 200 : 401);
      res.end(ok ? 'private news' : '');
    } else if (req.url === '/to-private') {
      res.writeHead(302, { Location: '/private.mp3' });
      res.end();
    } else if (req.url === '/elsewhere') {
      // Another server as far as logins go: other host name
      res.writeHead(302, { Location: `http://localhost:${req.socket.localPort}/private.mp3` });
      res.end();
    } else if (req.url === '/empty.mp3') {
      res.writeHead(200);
      res.end();
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

describe('stream relay', () => {
  it('passes the audio on without the metadata, with the titles and a CORS header', async () => {
    const titles: string[] = [];
    const response: Response = await serveStream(`${base}/live`, (title: string) => titles.push(title));
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    const body = Buffer.from(await response.arrayBuffer());
    expect([...body]).toEqual([...audio(1), ...audio(2), ...audio(3)]);
    expect(titles).toEqual(['Artist - One', 'Artist - Two']);
  });

  it('follows a redirect', async () => {
    const response: Response = await serveStream(`${base}/moved`);
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(METAINT * 3);
  });

  it('refuses anything but a web address, and reports a missing stream', async () => {
    expect((await serveStream('file:///etc/passwd')).status).toBe(400);
    expect((await serveStream(`${base}/nothing`)).status).toBe(502);
  });
});

describe('news download', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'news-test-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('replaces the old file in one go, leaving nothing half-written behind', async () => {
    const path = join(dir, 'news.mp3');
    await writeFile(path, 'old news');
    expect(await downloadNews(`${base}/news.mp3`, path)).toEqual({ bytes: 8 });
    expect(await readFile(path, 'utf8')).toBe('new news');
    expect(await readdir(dir)).toEqual(['news.mp3']);
    const [stat] = await statFiles([path]);
    expect(stat).toMatchObject({ path, size: 8 });
    expect(await statFiles([join(dir, 'gone.mp3')])).toEqual([null]);
  });

  it('keeps the old file when the download fails or is empty', async () => {
    const path = join(dir, 'keep.mp3');
    await writeFile(path, 'old news');
    await expect(downloadNews(`${base}/missing.mp3`, path)).rejects.toThrow('404');
    await expect(downloadNews(`${base}/empty.mp3`, path)).rejects.toThrow('empty');
    expect(await readFile(path, 'utf8')).toBe('old news');
  });

  it('keeps the time the server gives the file, never in the future', async () => {
    const path = join(dir, 'dated.mp3');
    const at = Math.min(Date.parse('2026-12-02T06:00:00Z'), Date.now());
    const result = await downloadNews(`${base}/dated.mp3`, path);
    expect(Math.abs(result.modifiedAt - at)).toBeLessThan(5000);
    const [stat] = await statFiles([path]);
    expect(Math.abs(stat.mtimeMs - at)).toBeLessThan(5000);
  });

  it('refuses a web page, and leaves the old file and nothing else behind', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'news-page-'));
    const path = join(folder, 'news.mp3');
    await writeFile(path, 'old news');
    await expect(downloadNews(`${base}/page`, path)).rejects.toThrow('web page');
    await expect(downloadNews(`${base}/page.mp3`, path)).rejects.toThrow('web page');
    expect(await readFile(path, 'utf8')).toBe('old news');
    expect(await readdir(folder)).toEqual(['news.mp3']);
    await rm(folder, { recursive: true });
  });

  it('logs in when the server asks for it, also after a redirect on the same server', async () => {
    const path = join(dir, 'private.mp3');
    const auth = { user: 'studio', password: 'gehéim' };
    await expect(downloadNews(`${base}/private.mp3`, path)).rejects.toThrow('refused (401)');
    await expect(downloadNews(`${base}/private.mp3`, path, { ...auth, password: 'x' })).rejects.toThrow('refused (401)');
    expect(await downloadNews(`${base}/private.mp3`, path, auth)).toEqual({ bytes: 12 });
    expect(await downloadNews(`${base}/to-private`, path, auth)).toEqual({ bytes: 12 });
  });

  it('does not pass the login on to another server', async () => {
    await expect(downloadNews(`${base}/elsewhere`, join(dir, 'other.mp3'), { user: 'studio', password: 'gehéim' })).rejects.toThrow();
  });

  it('only writes audio files over http(s)', async () => {
    await expect(downloadNews('ftp://x/news.mp3', join(dir, 'a.mp3'))).rejects.toThrow('http');
    await expect(downloadNews(`${base}/news.mp3`, join(dir, 'evil.sh'))).rejects.toThrow('audio file');
    await expect(downloadNews(`${base}/news.mp3`, 'relative/news.mp3')).rejects.toThrow('audio file');
  });
});

describe('news without a chosen file', () => {
  it('gets a file in the app folder, with the extension of the address', () => {
    expect(newsPath('/data/news', 'news-1', 'http://server/a/latest.WAV?x=1')).toBe(join('/data/news', 'news-1.wav'));
    expect(newsPath('/data/news', 'news-1', 'http://server/latest')).toBe(join('/data/news', 'news-1.mp3'));
    expect(() => newsPath('/data/news', '../evil', 'http://server/a.mp3')).toThrow();
    expect(() => newsPath('/data/news', 'news-1', 'file:///etc/passwd')).toThrow();
  });
});
