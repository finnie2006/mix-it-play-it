import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BridgeClient } from './bridgeClient';

/** Controllable WebSocket double: the test decides when it opens, closes or receives. */
class ScriptedSocket {
  static instances: ScriptedSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(public url: string) { ScriptedSocket.instances.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = WebSocket.CLOSED; }
  open() { this.readyState = WebSocket.OPEN; this.onopen?.(); }
  drop() { this.readyState = WebSocket.CLOSED; this.onclose?.(); }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
}

const makeClient = () => new BridgeClient(url => new ScriptedSocket(url) as unknown as WebSocket);
const last = () => ScriptedSocket.instances[ScriptedSocket.instances.length - 1];

beforeEach(() => {
  ScriptedSocket.instances = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('BridgeClient', () => {
  it('opens one socket no matter how many services start it', () => {
    const client = makeClient();
    client.start();
    client.start();
    expect(ScriptedSocket.instances).toHaveLength(1);
    expect(last().url).toBe('ws://localhost:8080');
  });

  it('drops sends while disconnected instead of queueing them', () => {
    const client = makeClient();
    client.start();
    expect(client.send({ type: 'load_scene', sceneId: 1 })).toBe(false);
    last().open();
    expect(client.send({ type: 'get_scene_list' })).toBe(true);
    expect(last().sent).toEqual([JSON.stringify({ type: 'get_scene_list' })]);
  });

  it('delivers messages to every subscriber and ignores malformed ones', () => {
    const client = makeClient();
    const a = vi.fn();
    const b = vi.fn();
    client.subscribe(a);
    client.subscribe(b);
    client.start();
    last().open();
    last().onmessage?.({ data: 'not json' });
    last().onmessage?.({ data: '{"no":"type"}' });
    last().receive({ type: 'vu_meters' });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledWith({ type: 'vu_meters' });
  });

  it('reconnects with backoff and runs onOpen listeners again', () => {
    const client = makeClient();
    const onOpen = vi.fn();
    client.onOpen(onOpen);
    client.start();
    last().open();
    expect(onOpen).toHaveBeenCalledTimes(1);

    last().drop();
    vi.advanceTimersByTime(999);
    expect(ScriptedSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(ScriptedSocket.instances).toHaveLength(2);
    last().open();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('stops reconnecting after stop()', () => {
    const client = makeClient();
    client.start();
    last().open();
    client.stop();
    vi.advanceTimersByTime(60_000);
    expect(ScriptedSocket.instances).toHaveLength(1);
  });

  it('resolves a request with the matching reply only', async () => {
    const client = makeClient();
    client.start();
    last().open();
    const reply = client.request({ type: 'load_scene', sceneId: 3 }, m => m.type === 'scene_loaded' && m.sceneId === 3);
    await vi.advanceTimersByTimeAsync(0); // request() first awaits the (already open) connection
    expect(last().sent).toEqual([JSON.stringify({ type: 'load_scene', sceneId: 3 })]);
    last().receive({ type: 'scene_loaded', sceneId: 2 });
    last().receive({ type: 'scene_loaded', sceneId: 3 });
    await expect(reply).resolves.toEqual({ type: 'scene_loaded', sceneId: 3 });
  });

  it('rejects a request when the matcher throws or no reply arrives', async () => {
    const client = makeClient();
    client.start();
    last().open();
    const failing = client.request({ type: 'swap_channels' }, m => {
      if (m.type === 'channel_operation_error') throw new Error(m.error);
      return false;
    });
    await vi.advanceTimersByTimeAsync(0);
    last().receive({ type: 'channel_operation_error', error: 'busy' });
    await expect(failing).rejects.toThrow('busy');

    const silent = client.request({ type: 'load_scene', sceneId: 1 }, () => false, 1000);
    const assertion = expect(silent).rejects.toThrow('No reply');
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it('adds the token to the URL and reconnects when the address changes', () => {
    const client = makeClient();
    client.start();
    client.configure({ host: '10.0.0.5', port: 9000, token: 'a b' });
    expect(ScriptedSocket.instances).toHaveLength(2);
    expect(last().url).toBe('ws://10.0.0.5:9000/?token=a%20b');
  });
});

describe('BridgeClient query parameters', () => {
  it('adds extra parameters after the token, encoded', () => {
    const client = makeClient();
    client.configure({ host: 'studio', token: 'a b', params: { view: 'dashboard' } });
    client.start();
    expect(last().url).toBe('ws://studio:8080/?token=a%20b&view=dashboard');
  });

  it('reconnects when the parameters change', () => {
    const client = makeClient();
    client.start();
    client.configure({ params: { view: 'dashboard' } });
    expect(ScriptedSocket.instances).toHaveLength(2);
    expect(last().url).toBe('ws://localhost:8080/?view=dashboard');
  });
});
