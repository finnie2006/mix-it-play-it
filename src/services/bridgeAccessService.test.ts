/// <reference types="node" />
import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import { BridgeAccessService, generateBridgeToken, validateBridgeAccess } from './bridgeAccessService';
import { createFakeBridge } from '@/test/fakeBridge';

const require = createRequire(import.meta.url);
const { validateNetworkAccess } = require('../../bridge-server/integrations.js');

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('bridge network access validation', () => {
  it('generates 32-character hex tokens that pass validation', () => {
    const token = generateBridgeToken();
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect(generateBridgeToken()).not.toBe(token);
    expect(validateBridgeAccess({ allowRemote: true, token })).toBeNull();
  });

  it('needs a strong token only when remote access is on', () => {
    expect(validateBridgeAccess({ allowRemote: false, token: '' })).toBeNull();
    expect(validateBridgeAccess({ allowRemote: true, token: 'short' })).toMatch(/16/);
    expect(validateBridgeAccess({ allowRemote: true, token: 'has a space in it!!' })).toMatch(/spaces/);
  });

  it('is enforced the same way by the bridge', () => {
    expect(validateNetworkAccess({ allowRemote: false, token: 'ignored' })).toEqual({ allowRemote: false, token: '' });
    expect(validateNetworkAccess({ allowRemote: true, token: ` ${TOKEN} ` })).toEqual({ allowRemote: true, token: TOKEN });
    expect(validateNetworkAccess({ allowRemote: true, token: 'short' }).error).toMatch(/16/);
    expect(validateNetworkAccess({ allowRemote: true, token: 'x'.repeat(15) + ' y' }).error).toMatch(/ASCII/);
    expect(validateNetworkAccess(null).error).toBeTruthy();
  });
});

describe('BridgeAccessService', () => {
  const accessMessages = (sent: { type: string; config?: unknown }[]) =>
    sent.filter(m => m.type === 'bridge_access').map(m => m.config);

  it('re-applies the stored setting on every connect', () => {
    localStorage.setItem('bridge-network-access', JSON.stringify({ allowRemote: true, token: TOKEN }));
    const bridge = createFakeBridge({ open: false });
    new BridgeAccessService(bridge);
    bridge.setOpen(true);
    expect(accessMessages(bridge.sent)).toEqual([{ allowRemote: true, token: TOKEN }]);
  });

  it('never opens the bridge with an invalid stored token', () => {
    localStorage.setItem('bridge-network-access', JSON.stringify({ allowRemote: true, token: 'weak' }));
    const bridge = createFakeBridge();
    new BridgeAccessService(bridge);
    expect(accessMessages(bridge.sent)).toEqual([{ allowRemote: false, token: '' }]);
  });

  it('refuses to save an invalid setting and stores a valid one outside the app settings', () => {
    const bridge = createFakeBridge();
    const service = new BridgeAccessService(bridge);
    expect(() => service.save({ allowRemote: true, token: 'weak' })).toThrow();

    service.save({ allowRemote: true, token: ` ${TOKEN} ` });
    expect(service.load()).toEqual({ allowRemote: true, token: TOKEN });
    expect(localStorage.getItem('xair-controller-settings') ?? '').not.toContain(TOKEN);
    expect(accessMessages(bridge.sent).at(-1)).toEqual({ allowRemote: true, token: TOKEN });
  });

  it('reports the status the bridge sends back', () => {
    const bridge = createFakeBridge();
    const service = new BridgeAccessService(bridge);
    const seen: unknown[] = [];
    service.onStatus(status => seen.push(status));
    bridge.emit({ type: 'bridge_access_status', allowRemote: true, hasToken: true, host: '0.0.0.0', port: 8080, pinned: false, addresses: ['192.168.1.20'] });
    expect(seen).toEqual([{ allowRemote: true, hasToken: true, host: '0.0.0.0', port: 8080, pinned: false, addresses: ['192.168.1.20'], error: undefined }]);
  });
});
