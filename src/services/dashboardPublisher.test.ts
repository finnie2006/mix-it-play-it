import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardPublisher, playoutBoard } from './dashboardPublisher';
import type { PlayoutSnapshot } from './playout/playoutService';
import type { BridgeClient, BridgeMessage } from './bridgeClient';
import type { DashboardSnapshot } from '@/lib/dashboardSnapshot';

// The real builder reads the app's services and the DOM; these tests pass their own
vi.mock('@/lib/dashboardSnapshot', () => ({ buildDashboardSnapshot: vi.fn() }));
vi.mock('./playout/playoutService', () => ({ playoutService: {} }));
vi.mock('./serverPlayoutSync', () => ({ serverPlayoutSync: { followed: () => null } }));

/** Bridge double: records what is sent and lets the test (re)open the connection. */
function fakeBridge() {
  const sent: BridgeMessage[] = [];
  const openListeners = new Set<() => void>();
  let open = true;
  const bridge = {
    send: (message: BridgeMessage) => (open ? (sent.push(message), true) : false),
    onOpen: (listener: () => void) => {
      openListeners.add(listener);
      return () => openListeners.delete(listener);
    },
  };
  return {
    bridge: bridge as unknown as BridgeClient,
    sent,
    setOpen: (value: boolean) => { open = value; if (value) openListeners.forEach(l => l()); },
  };
}

const snapshot = (openMics: string[]) => ({ onAir: { openMics, configured: true } }) as unknown as DashboardSnapshot;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('DashboardPublisher', () => {
  it('sends only changes', () => {
    const { bridge, sent } = fakeBridge();
    let mics = ['Host'];
    const publisher = new DashboardPublisher(bridge, () => snapshot(mics));
    const stop = publisher.start(() => true);
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
    mics = [];
    vi.advanceTimersByTime(250);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ type: 'dashboard_state', state: snapshot([]) });
    stop();
  });

  it('resends after the bridge reconnects', () => {
    const { bridge, sent, setOpen } = fakeBridge();
    const publisher = new DashboardPublisher(bridge, () => snapshot(['Host']));
    const stop = publisher.start(() => true);
    vi.advanceTimersByTime(250);
    expect(sent).toHaveLength(1);
    setOpen(false);
    vi.advanceTimersByTime(1000);
    setOpen(true);
    expect(sent).toHaveLength(2);
    stop();
  });

  it('retries a state that could not be sent', () => {
    const { bridge, sent, setOpen } = fakeBridge();
    setOpen(false);
    const publisher = new DashboardPublisher(bridge, () => snapshot(['Host']));
    const stop = publisher.start(() => true);
    vi.advanceTimersByTime(500);
    expect(sent).toHaveLength(0);
    // Reopening without the open event (e.g. the listener ran before) still gets it out on the next tick
    setOpen(true);
    expect(sent).toHaveLength(1);
    stop();
  });

  it('stops publishing when stopped', () => {
    const { bridge, sent } = fakeBridge();
    let n = 0;
    const publisher = new DashboardPublisher(bridge, () => snapshot([String(n++)]));
    const stop = publisher.start(() => true);
    stop();
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(0);
  });
});

describe('playoutBoard', () => {
  it('lists the players in use, what plays and the microphone', () => {
    const playout = {
      deckIds: ['A', 'B'],
      decks: { A: { status: 'playing' }, B: { status: 'ready' }, C: { status: 'playing' } },
      carts: [{ playing: false }, { playing: true }],
      settings: { dashboardMic: { input: { deviceId: '' }, name: ' Host ' } },
    } as unknown as PlayoutSnapshot;
    expect(playoutBoard(playout)).toEqual({
      players: [{ id: 'A', label: 'PLAYER A', playing: true }, { id: 'B', label: 'PLAYER B', playing: false }],
      cartwall: { playing: true },
      mic: 'Host',
    });
    playout.settings.dashboardMic = { input: { deviceId: '' }, name: '' };
    expect(playoutBoard(playout).mic).toBe('MIC');
    playout.settings.dashboardMic = null;
    expect(playoutBoard(playout).mic).toBeNull();
  });
});
