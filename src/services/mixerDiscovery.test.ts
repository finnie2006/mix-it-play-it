/// <reference types="node" />
import dgram from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const osc = require('../../bridge-server/node_modules/osc');
const { broadcastAddresses, findMixers, parseXinfo } = require('../../bridge-server/discovery.js');

const answer = () => Buffer.from(osc.writePacket({ address: '/xinfo', args: ['192.168.1.1', 'Studio', 'XR18', '1.22'] }));

describe('mixer discovery', () => {
  it('works out the broadcast address of each network', () => {
    const addresses = broadcastAddresses({
      lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }],
      eth0: [{ family: 'IPv4', internal: false, address: '192.168.20.7', netmask: '255.255.254.0' }, { family: 'IPv6', internal: false, address: 'fe80::1', netmask: 'ffff::' }],
    });
    expect(addresses).toEqual(['255.255.255.255', '192.168.21.255']);
  });

  it('finds a mixer that answers, once, at the address it answers from', async () => {
    const mixer = dgram.createSocket('udp4');
    await new Promise<void>(resolve => mixer.bind(0, '127.0.0.1', resolve));
    mixer.on('message', (_data, remote) => mixer.send(answer(), remote.port, remote.address));
    try {
      const { port } = mixer.address() as AddressInfo;
      expect(await findMixers({ targets: ['127.0.0.1'], port, timeoutMs: 900 })).toEqual([
        { ip: '127.0.0.1', name: 'Studio', model: 'XR18', firmware: '1.22' },
      ]);
    } finally {
      mixer.close();
    }
  });

  it('ignores anything that is not an answer', () => {
    expect(parseXinfo(Buffer.from('hello'), '10.0.0.1')).toBeNull();
    expect(parseXinfo(Buffer.from(osc.writePacket({ address: '/info', args: [] })), '10.0.0.1')).toBeNull();
  });
});
