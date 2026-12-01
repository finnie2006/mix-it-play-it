import net from 'node:net';
import http from 'node:http';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { chooseBridgePort, isBridgeOn, isPortFree } from '../../electron/bridgePort.js';

const listen = (server: net.Server, port: number, host = '127.0.0.1') =>
  new Promise<void>(resolve => server.listen(port, host, () => resolve()));
const close = (server: net.Server) => new Promise<void>(resolve => server.close(() => resolve()));

/** Fakes for the port checks: which ports are free, and where a bridge answers. */
const fakes = (taken: number[], bridges: number[] = []) => ({
  isFree: async (port: number) => !taken.includes(port) && !bridges.includes(port),
  bridgeOn: async (port: number) => bridges.includes(port),
});

describe('chooseBridgePort', () => {
  it('uses 8080 when it is free', async () => {
    expect(await chooseBridgePort(fakes([]))).toEqual({ port: 8080, start: true, moved: false });
  });

  it('moves to the next free port when another program holds 8080, skipping Studio Sync\'s 8081', async () => {
    expect(await chooseBridgePort(fakes([8080, 8082]))).toEqual({ port: 8083, start: true, moved: true });
  });

  it('uses a bridge that already runs on 8080 instead of starting another', async () => {
    expect(await chooseBridgePort(fakes([], [8080]))).toEqual({ port: 8080, start: false, moved: false });
  });

  it('keeps the port remembered from last time, so outside devices keep working', async () => {
    expect(await chooseBridgePort({ remembered: 8085, ...fakes([]) })).toEqual({ port: 8085, start: true, moved: true });
    // Taken now: back to 8080
    expect(await chooseBridgePort({ remembered: 8085, ...fakes([8085]) })).toEqual({ port: 8080, start: true, moved: false });
  });

  it('never moves a port set with BRIDGE_PORT', async () => {
    expect(await chooseBridgePort({ fixed: 9000, ...fakes([]) })).toEqual({ port: 9000, start: true, moved: false });
    expect(await chooseBridgePort({ fixed: 9000, ...fakes([9000]) })).toEqual({ port: null, start: false, moved: false });
  });

  it('gives up when every port is taken', async () => {
    expect(await chooseBridgePort({ fallbacks: [8082], ...fakes([8080, 8082]) })).toEqual({ port: null, start: false, moved: false });
  });
});

describe('port checks', () => {
  it('sees a port held by another program as taken', async () => {
    // Another program: accepts connections and never answers
    const sockets = new Set<net.Socket>();
    const other = net.createServer(socket => sockets.add(socket));
    await listen(other, 18471);
    try {
      expect(await isPortFree(18471)).toBe(false);
      expect(await isBridgeOn(18471, 300)).toBe(false);
    } finally {
      sockets.forEach(socket => socket.destroy());
      await close(other);
    }
    expect(await isPortFree(18471)).toBe(true);
  });

  it('recognises an X-Air bridge by its status answer', async () => {
    const bridge = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mixerConnected: false }));
    });
    await listen(bridge, 18472);
    try {
      expect(await isBridgeOn(18472)).toBe(true);
    } finally {
      await close(bridge);
    }
  });
});
