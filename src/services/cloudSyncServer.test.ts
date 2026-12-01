import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const CloudSyncServer = require('../../electron/cloudSyncServer.cjs');
const KEY = '0123456789abcdef0123456789abcdef';

const request = (headers: Record<string, string>, address = '::ffff:10.0.0.7') =>
  ({ headers, socket: { remoteAddress: address } });

afterEach(() => vi.useRealTimers());

describe('sync server clients', () => {
  it('lists clients by device and forgets them when they stop asking', () => {
    vi.useFakeTimers();
    const server = new CloudSyncServer(0, KEY);
    server.recordClient(request({ 'x-device-id': 'dev-1', 'x-device-name': encodeURIComponent('Studio 2 – Ö') }));
    server.recordClient(request({ 'x-device-id': 'dev-1' }));
    server.recordClient(request({}, '10.0.0.8'));

    expect(server.getClients().map((c: { name: string }) => c.name).sort()).toEqual(['10.0.0.8', 'Studio 2 – Ö']);
    expect(server.getClients()[0].address).toMatch(/^10\.0\.0\./);

    vi.advanceTimersByTime(11_000);
    expect(server.getClients()).toEqual([]);
  });
});

describe('sync server playout commands', () => {
  it('passes a command with the client to the app and answers with its result', async () => {
    const server = new CloudSyncServer(18998, KEY);
    const handler = vi.fn(async (command: { type: string }) => (command.type === 'stopCarts' ? { ok: true } : { ok: false, status: 403, error: 'off' }));
    server.setCommandHandler(handler);
    await server.start();
    const post = (command: unknown) => fetch('http://127.0.0.1:18998/api/playout/command', {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'X-Device-Id': 'dev-9', 'X-Device-Name': 'Studio 3', 'Content-Type': 'application/json' },
      body: JSON.stringify({ command }),
    });
    try {
      const ok = await post({ type: 'stopCarts' });
      expect(ok.status).toBe(200);
      expect(handler).toHaveBeenCalledWith({ type: 'stopCarts' }, { id: 'dev-9', name: 'Studio 3', address: expect.any(String) });
      const refused = await post({ type: 'deck' });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({ ok: false, error: 'off' });
    } finally {
      server.stop();
    }
  });
});

describe('sync server start', () => {
  it('rejects when its port is already taken, so the app can say so', async () => {
    const first = new CloudSyncServer(18997, KEY);
    await first.start();
    const second = new CloudSyncServer(18997, KEY);
    try {
      await expect(second.start()).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(second.isRunning).toBe(false);
    } finally {
      first.stop();
    }
  });
});
