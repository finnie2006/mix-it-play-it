/// <reference types="node" />
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { handleDashboardRequest, isSameOrigin, resolveFile, VIEW_ONLY_MESSAGES } = require('../../bridge-server/dashboard.js');

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'dashboard.html'), '<html>dashboard</html>');
  fs.writeFileSync(path.join(dir, 'index.html'), '<html>app</html>');
  fs.writeFileSync(path.join(dir, 'assets', 'dashboard-abc.js'), 'console.log(1)');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Minimal ServerResponse double; resolves once the response has ended. */
function request(url: string, method = 'GET', root = dir) {
  return new Promise<{ handled: boolean; status?: number; headers: Record<string, string | number>; body: string }>(resolve => {
    const result = { handled: false, status: undefined as number | undefined, headers: {} as Record<string, string | number>, body: '' };
    const res = {
      writeHead(status: number, headers: Record<string, string | number>) { result.status = status; result.headers = headers; },
      end(data?: Buffer | string) { result.body = data ? data.toString() : ''; resolve(result); },
    };
    result.handled = handleDashboardRequest({ url, method }, res, root);
    if (!result.handled) resolve(result);
  });
}

describe('browser dashboard files', () => {
  it('serves the page at /dashboard, uncached and without referrer', async () => {
    const res = await request('/dashboard?token=abc');
    expect(res.status).toBe(200);
    expect(res.body).toBe('<html>dashboard</html>');
    expect(res.headers['Content-Type']).toMatch(/^text\/html/);
    expect(res.headers['Cache-Control']).toBe('no-cache');
    expect(res.headers['Referrer-Policy']).toBe('no-referrer');
  });

  it('redirects / and /dashboard/ to /dashboard, keeping the token', async () => {
    for (const url of ['/', '/dashboard/?token=abc']) {
      const res = await request(url);
      expect(res.status).toBe(302);
      expect(res.headers.Location).toBe(url === '/' ? '/dashboard' : '/dashboard?token=abc');
    }
  });

  it('serves hashed assets with a long cache', async () => {
    const res = await request('/assets/dashboard-abc.js');
    expect(res.status).toBe(200);
    expect(res.headers['Content-Type']).toMatch(/^text\/javascript/);
    expect(res.headers['Cache-Control']).toContain('immutable');
  });

  it('leaves the API and other paths alone', async () => {
    expect((await request('/api/status')).handled).toBe(false);
    expect((await request('/index.html')).handled).toBe(false);
  });

  it('never resolves outside the build folder', () => {
    for (const p of ['/assets/../index.html', '/assets/..%2F..%2Fsecret', '/assets/a/b.js', '/../dashboard.html']) {
      expect(resolveFile(p, dir)).toBeNull();
    }
  });

  it('says how to build the page when it is missing', async () => {
    const res = await request('/dashboard', 'GET', path.join(dir, 'nope'));
    expect(res.status).toBe(503);
    expect(res.body).toContain('npm run build');
  });

  it('only answers GET and HEAD', async () => {
    expect((await request('/dashboard', 'POST')).status).toBe(405);
    const head = await request('/dashboard', 'HEAD');
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
  });
});

describe('dashboard connections', () => {
  it('recognises the page served by this bridge as same-origin', () => {
    expect(isSameOrigin('http://192.168.1.20:8080', '192.168.1.20:8080')).toBe(true);
    expect(isSameOrigin('http://evil.example:8080', '192.168.1.20:8080')).toBe(false);
    expect(isSameOrigin('file://', '192.168.1.20:8080')).toBe(false);
    expect(isSameOrigin(undefined, '192.168.1.20:8080')).toBe(false);
    expect(isSameOrigin('http://192.168.1.20:8080', undefined)).toBe(false);
  });

  it('lets a view-only connection watch but not control', () => {
    expect(VIEW_ONLY_MESSAGES.has('subscribe_meters')).toBe(true);
    expect(VIEW_ONLY_MESSAGES.has('get_dashboard_state')).toBe(true);
    for (const type of ['osc', 'load_scene', 'radio_command', 'dashboard_state', 'bridge_access', 'update_mixer_ip']) {
      expect(VIEW_ONLY_MESSAGES.has(type)).toBe(false);
    }
  });
});
