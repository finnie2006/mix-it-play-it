import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeterSource, PlayoutMeterPublisher, SILENT_DB, toDb } from './playoutMeterPublisher';
import type { BridgeClient, BridgeMessage } from './bridgeClient';
import type { MicMeter } from './playout/micMeter';
import type { DashboardMic } from '@/lib/playout/model';

// The real source reads the playout and the app mode; these tests pass their own
vi.mock('./playout/playoutService', () => ({ playoutService: {} }));
vi.mock('./playout/micMeter', () => ({ startMicMeter: vi.fn() }));

function fakeBridge() {
  const sent: BridgeMessage[] = [];
  const listeners = new Set<(message: BridgeMessage) => void>();
  const openListeners = new Set<() => void>();
  const bridge = {
    send: (message: BridgeMessage) => (sent.push(message), true),
    subscribe: (listener: (message: BridgeMessage) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onOpen: (listener: () => void) => {
      openListeners.add(listener);
      return () => openListeners.delete(listener);
    },
  };
  return {
    bridge: bridge as unknown as BridgeClient,
    sent,
    viewers: (count: number) => listeners.forEach(l => l({ type: 'dashboard_viewers', count })),
    reopen: () => openListeners.forEach(l => l()),
  };
}

const MIC: DashboardMic = { input: { deviceId: 'usb' }, name: 'Host' };

function setup(options: { playoutOnly?: boolean; mic?: DashboardMic | null } = {}) {
  const state = { playoutOnly: options.playoutOnly ?? true, deck: [0, 0] as [number, number], mic: options.mic ?? null, micLevel: 0 };
  const source: MeterSource = {
    playoutOnly: () => state.playoutOnly,
    decks: () => ({ A: state.deck, B: [0, 0] }),
    cartwall: () => [0, 0],
    mic: () => state.mic,
  };
  const meters: Array<MicMeter & { stopped: boolean }> = [];
  const ended: Array<(reason: string) => void> = [];
  let failWith: string | null = null;
  const openMic = vi.fn((_input: DashboardMic['input'], onEnded: (reason: string) => void) => {
    if (failWith) return Promise.reject(new Error(failWith));
    ended.push(onEnded);
    const meter = { stopped: false, level: () => state.micLevel, stop: () => { meter.stopped = true; } };
    meters.push(meter);
    return Promise.resolve(meter);
  });
  const fake = fakeBridge();
  const publisher = new PlayoutMeterPublisher(fake.bridge, source, openMic, () => Date.now());
  const stop = publisher.start();
  const levels = () => fake.sent.filter(m => m.type === 'playout_meters').map(m => m.levels);
  return { ...fake, state, stop, openMic, meters, ended, levels, fail: (reason: string | null) => { failWith = reason; } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('toDb', () => {
  it('turns a peak into dB in half steps', () => {
    expect(toDb(1)).toBe(0);
    expect(toDb(0.5)).toBe(-6);
    expect(toDb(0.1)).toBe(-20);
    expect(toDb(0)).toBe(SILENT_DB);
    expect(toDb(1e-9)).toBe(SILENT_DB);
  });
});

describe('PlayoutMeterPublisher', () => {
  it('sends nothing while no dashboard watches', () => {
    const { levels, stop } = setup();
    vi.advanceTimersByTime(500);
    expect(levels()).toHaveLength(0);
    stop();
  });

  it('sends nothing with a mixer: the dashboard then shows the mixer meters', () => {
    const { levels, viewers, stop } = setup({ playoutOnly: false });
    viewers(1);
    vi.advanceTimersByTime(500);
    expect(levels()).toHaveLength(0);
    stop();
  });

  it('sends the levels of the players and the cartwall while a dashboard watches, only when they change', () => {
    const { levels, viewers, state, stop } = setup();
    viewers(1);
    vi.advanceTimersByTime(50);
    expect(levels()).toEqual([{ decks: { A: [SILENT_DB, SILENT_DB], B: [SILENT_DB, SILENT_DB] }, cartwall: [SILENT_DB, SILENT_DB], mic: null }]);
    vi.advanceTimersByTime(500);
    expect(levels()).toHaveLength(1);
    state.deck = [0.5, 1];
    vi.advanceTimersByTime(50);
    expect(levels().at(-1).decks.A).toEqual([-6, 0]);
    stop();
  });

  it('lets a meter fall back slowly instead of dropping to silence', () => {
    const { levels, viewers, state, stop } = setup();
    viewers(1);
    state.deck = [1, 1];
    vi.advanceTimersByTime(50);
    state.deck = [0, 0];
    vi.advanceTimersByTime(50);
    // 24 dB per second: 1.2 dB in 50 ms
    expect(levels().at(-1).decks.A[0]).toBe(-1);
    vi.advanceTimersByTime(5000);
    expect(levels().at(-1).decks.A[0]).toBe(SILENT_DB);
    stop();
  });

  it('stops when the last dashboard closes', () => {
    const { levels, viewers, state, stop } = setup();
    viewers(1);
    vi.advanceTimersByTime(50);
    viewers(0);
    state.deck = [1, 1];
    vi.advanceTimersByTime(500);
    expect(levels()).toHaveLength(1);
    stop();
  });

  it('forgets the viewers when the bridge connection opens again, until the bridge tells', () => {
    const { levels, viewers, reopen, stop } = setup();
    viewers(2);
    vi.advanceTimersByTime(50);
    reopen();
    vi.advanceTimersByTime(500);
    expect(levels()).toHaveLength(1);
    stop();
  });

  it('opens the microphone only while a dashboard watches', async () => {
    const { levels, viewers, state, openMic, meters, stop } = setup({ mic: MIC });
    vi.advanceTimersByTime(500);
    expect(openMic).not.toHaveBeenCalled();
    viewers(1);
    vi.advanceTimersByTime(50);
    expect(openMic).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(50);
    state.micLevel = 0.5;
    vi.advanceTimersByTime(50);
    expect(levels().at(-1).mic).toBe(-6);
    viewers(0);
    vi.advanceTimersByTime(50);
    expect(meters[0].stopped).toBe(true);
    stop();
  });

  it('opens the other microphone when another one is chosen', async () => {
    const { viewers, state, openMic, meters, stop } = setup({ mic: MIC });
    viewers(1);
    await vi.advanceTimersByTimeAsync(100);
    state.mic = { input: { deviceId: 'other' }, name: 'Guest' };
    await vi.advanceTimersByTimeAsync(100);
    expect(meters[0].stopped).toBe(true);
    expect(openMic).toHaveBeenCalledTimes(2);
    expect(openMic.mock.calls[1][0]).toEqual({ deviceId: 'other' });
    // Only the name changed: the same input stays open
    state.mic = { ...state.mic, name: 'Gast' };
    await vi.advanceTimersByTimeAsync(100);
    expect(openMic).toHaveBeenCalledTimes(2);
    stop();
    expect(meters[1].stopped).toBe(true);
  });

  it('says why the microphone cannot be heard, and tries again later', async () => {
    const { levels, viewers, openMic, fail, stop } = setup({ mic: MIC });
    fail('Permission denied');
    viewers(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(levels().at(-1)).toMatchObject({ mic: null, micProblem: 'Permission denied' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(openMic).toHaveBeenCalledTimes(1);
    fail(null);
    await vi.advanceTimersByTimeAsync(5100);
    expect(openMic).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(levels().at(-1).micProblem).toBeUndefined();
    expect(levels().at(-1).mic).toBe(SILENT_DB);
    stop();
  });

  it('notices a microphone that went away', async () => {
    const { levels, viewers, ended, openMic, meters, stop } = setup({ mic: MIC });
    viewers(1);
    await vi.advanceTimersByTimeAsync(100);
    ended[0]('The input was disconnected');
    expect(meters[0].stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(levels().at(-1)).toMatchObject({ mic: null, micProblem: 'The input was disconnected' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(openMic).toHaveBeenCalledTimes(2);
    stop();
  });

  it('drops a microphone that opens after the dashboard closed', async () => {
    const { viewers, meters, stop } = setup({ mic: MIC });
    viewers(1);
    vi.advanceTimersByTime(50);
    viewers(0);
    vi.advanceTimersByTime(50);
    await vi.advanceTimersByTimeAsync(0);
    expect(meters[0].stopped).toBe(true);
    stop();
  });
});
