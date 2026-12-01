// Which port the built-in bridge uses. 8080 by default; when another program holds it, the
// bridge moves to a free port nearby instead of failing, and the app remembers that port so
// Companion, tablets and browser dashboards keep finding it at the next start.
// No Electron here, so it can be tested on its own.
import http from 'http';
import net from 'net';

export const DEFAULT_BRIDGE_PORT = 8080;
/** Tried in this order after the remembered port and 8080. 8081 is Studio Sync's default. */
export const FALLBACK_PORTS = [8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089, 8090];

/** Whether a server could listen on this port and host right now. */
export function canListen(port, host) {
  return new Promise(resolve => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/**
 * Free for the bridge. It listens on 127.0.0.1, or on 0.0.0.0 with network access on, so
 * both must be free. Both are tried because Windows lets 0.0.0.0 be taken while another
 * program holds 127.0.0.1 on the same port.
 */
export async function isPortFree(port) {
  return (await canListen(port, '127.0.0.1')) && (await canListen(port, '0.0.0.0'));
}

/** True when an X-Air bridge answers on this port (e.g. npm run bridge, or a headless bridge). */
export function isBridgeOn(port, timeoutMs = 1500) {
  return new Promise(resolve => {
    const request = http.get({ host: '127.0.0.1', port, path: '/api/status', timeout: timeoutMs }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        if (body.length < 4000) body += chunk;
      });
      response.on('end', () => {
        try {
          resolve('mixerConnected' in JSON.parse(body));
        } catch {
          resolve(false);
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', () => resolve(false));
  });
}

/**
 * Picks the bridge port.
 *  - fixed: set by the user (BRIDGE_PORT); used as it is, never moved.
 *  - remembered: the port used last time, tried first so outside devices keep working.
 * Resolves with { port, start, moved }: start is false when a bridge already runs there
 * (the app uses it), moved is true when the bridge is not on 8080 (and not fixed). With no
 * free port at all, port is null.
 */
export async function chooseBridgePort({ fixed = null, remembered = null, fallbacks = FALLBACK_PORTS, isFree = isPortFree, bridgeOn = isBridgeOn } = {}) {
  if (fixed) {
    if (await isFree(fixed)) return { port: fixed, start: true, moved: false };
    if (await bridgeOn(fixed)) return { port: fixed, start: false, moved: false };
    return { port: null, start: false, moved: false };
  }
  // A bridge running on its own on 8080 (and not on our port) is used as it is
  const candidates = [...new Set([remembered, DEFAULT_BRIDGE_PORT, ...fallbacks].filter(port => Number.isInteger(port) && port > 0))];
  for (const port of candidates) {
    if (await isFree(port)) return { port, start: true, moved: port !== DEFAULT_BRIDGE_PORT };
    if (port === DEFAULT_BRIDGE_PORT && (await bridgeOn(port))) return { port, start: false, moved: false };
  }
  return { port: null, start: false, moved: false };
}
