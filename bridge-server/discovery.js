// Finds X-Air mixers on the network: /xinfo to every broadcast address, the mixers answer
// with their name, model and firmware. Uses a socket of its own, so the connection to a
// mixer in use is left alone.
const dgram = require('dgram');
const os = require('os');
const osc = require('osc');

const SEARCH_MS = 1500;
const REPEAT_MS = 400;

/** The broadcast address of every IPv4 network this computer is on, plus the general one. */
function broadcastAddresses(interfaces = os.networkInterfaces()) {
    const addresses = new Set(['255.255.255.255']);
    for (const list of Object.values(interfaces)) {
        for (const { family, internal, address, netmask } of list || []) {
            if (family !== 'IPv4' || internal || !netmask) continue;
            const mask = netmask.split('.').map(Number);
            addresses.add(address.split('.').map((part, i) => (Number(part) & mask[i]) | (~mask[i] & 255)).join('.'));
        }
    }
    return [...addresses];
}

/** A mixer from its /xinfo answer (arguments: IP, name, model, firmware); null for anything else. */
function parseXinfo(data, address) {
    let message;
    try {
        message = osc.readPacket(new Uint8Array(data), { metadata: false });
    } catch {
        return null;
    }
    if (!message || message.address !== '/xinfo' || !Array.isArray(message.args)) return null;
    const text = i => (typeof message.args[i] === 'string' ? message.args[i].slice(0, 64) : '');
    // Where the answer came from is what works; what a mixer calls its own address may not
    return { ip: address, name: text(1), model: text(2), firmware: text(3) };
}

/** Resolves with the mixers that answered within the time, sorted by address. */
function findMixers({ targets = broadcastAddresses(), port = 10024, timeoutMs = SEARCH_MS } = {}) {
    return new Promise((resolve, reject) => {
        const found = new Map();
        const socket = dgram.createSocket({ type: 'udp4', reuseAddr: false });
        const request = Buffer.from(osc.writePacket({ address: '/xinfo', args: [] }));
        let repeat;
        let timer;
        const stop = () => {
            clearInterval(repeat);
            clearTimeout(timer);
            socket.close();
        };
        socket.on('error', error => {
            stop();
            reject(error);
        });
        socket.on('message', (data, remote) => {
            const mixer = parseXinfo(data, remote.address);
            if (mixer) found.set(mixer.ip, mixer);
        });
        socket.bind(0, () => {
            socket.setBroadcast(true);
            // UDP may get lost: ask a few times. A network that refuses broadcasts is skipped
            const ask = () => targets.forEach(target => socket.send(request, port, target, () => {}));
            ask();
            repeat = setInterval(ask, REPEAT_MS);
            timer = setTimeout(() => {
                stop();
                resolve([...found.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true })));
            }, timeoutMs);
        });
    });
}

module.exports = { broadcastAddresses, findMixers, parseXinfo };
