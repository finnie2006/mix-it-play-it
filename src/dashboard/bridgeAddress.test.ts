import { describe, expect, it } from 'vitest';
import { bridgeAddress } from './bridgeAddress';

const at = (href: string) => {
  const url = new URL(href);
  return { hostname: url.hostname, port: url.port, protocol: url.protocol, search: url.search };
};

describe('bridgeAddress', () => {
  it('talks to the bridge that served the page, with the token from the address', () => {
    expect(bridgeAddress(at('http://192.168.1.20:8080/dashboard?token=a%20b'), false)).toEqual({ host: '192.168.1.20', port: 8080, token: 'a b' });
  });

  it('defaults the port from the scheme and brackets IPv6 hosts', () => {
    expect(bridgeAddress(at('http://studio/dashboard'), false)).toEqual({ host: 'studio', port: 80, token: '' });
    expect(bridgeAddress(at('http://[fe80::1]:8080/dashboard'), false).host).toBe('[fe80::1]');
  });

  it('uses the local bridge from the dev server', () => {
    expect(bridgeAddress(at('http://localhost:5173/dashboard.html'), true)).toEqual({ host: 'localhost', port: 8080, token: '' });
  });

  it('uses the local bridge from the desktop app\'s own dashboard window', () => {
    expect(bridgeAddress(at('file:///opt/app/dist/dashboard.html'), false)).toEqual({ host: 'localhost', port: 8080, token: '' });
  });
});
