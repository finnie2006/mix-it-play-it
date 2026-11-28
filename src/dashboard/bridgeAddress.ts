/** Where the bridge is: the server that served this page (the dev server talks to the local bridge). */
export function bridgeAddress(location: Pick<Location, 'hostname' | 'port' | 'protocol' | 'search'>, dev: boolean) {
  const params = new URLSearchParams(location.search);
  const token = params.get('token') ?? '';
  if (dev) return { host: 'localhost', port: 8080, token };
  const port = Number(location.port) || (location.protocol === 'https:' ? 443 : 80);
  // IPv6 literals need brackets in the WebSocket address (browsers already include them)
  const host = location.hostname.includes(':') && !location.hostname.startsWith('[') ? `[${location.hostname}]` : location.hostname;
  return { host, port, token };
}
