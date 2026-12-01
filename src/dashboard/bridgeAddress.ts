import { DEFAULT_BRIDGE_PORT } from '@/lib/bridgePort';

/** Where the bridge is: the server that served this page (the dev server talks to the local bridge). */
export function bridgeAddress(location: Pick<Location, 'hostname' | 'port' | 'protocol' | 'search'>, dev: boolean) {
  const params = new URLSearchParams(location.search);
  const token = params.get('token') ?? '';
  // The dev server, and the desktop app's own dashboard window (file://), talk to the local
  // bridge; the dashboard window says which port it is on (?port=)
  if (dev || location.protocol === 'file:') {
    const port = Number(params.get('port'));
    return { host: 'localhost', port: Number.isInteger(port) && port > 0 ? port : DEFAULT_BRIDGE_PORT, token };
  }
  const port = Number(location.port) || (location.protocol === 'https:' ? 443 : 80);
  // IPv6 literals need brackets in the WebSocket address (browsers already include them)
  const host = location.hostname.includes(':') && !location.hostname.startsWith('[') ? `[${location.hostname}]` : location.hostname;
  return { host, port, token };
}
