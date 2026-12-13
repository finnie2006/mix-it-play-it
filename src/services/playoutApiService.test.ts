import { describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/test/fakeBridge';
import type { PlayoutApiState, PlayoutButtons } from '@/lib/playout/playoutApi';

// The real playout needs the audio engine; these tests pass their own buttons and state
vi.mock('./playout/playoutService', () => ({ playoutService: {} }));
const { PlayoutApiService } = await import('./playoutApiService');

const state = (automation = false): PlayoutApiState => ({ automation, next: null, decks: [], carts: [] });

describe('PlayoutApiService', () => {
  it('sends the playout state on connect and only when it changes', () => {
    const bridge = createFakeBridge();
    let current = state();
    const service = new PlayoutApiService(bridge, {} as PlayoutButtons, () => current);
    const stop = service.start();
    expect(bridge.sent).toEqual([{ type: 'playout_state', state: state() }]);
    service.publish();
    expect(bridge.sent).toHaveLength(1);
    current = state(true);
    service.publish();
    expect(bridge.sent[1]).toEqual({ type: 'playout_state', state: state(true) });
    stop();
  });

  it('carries out a button from the bridge and answers with its id', async () => {
    const bridge = createFakeBridge();
    const setAutomation = vi.fn();
    const buttons = { getSettings: () => ({ automation: false }), setAutomation } as unknown as PlayoutButtons;
    const service = new PlayoutApiService(bridge, buttons, () => state());
    const stop = service.start();
    bridge.emit({ type: 'playout_command', id: 7, command: { type: 'automation', mode: 'toggle' } });
    await vi.waitFor(() => expect(bridge.sent.some(m => m.type === 'playout_command_result')).toBe(true));
    expect(setAutomation).toHaveBeenCalledWith(true);
    expect(bridge.sent.find(m => m.type === 'playout_command_result')).toEqual({ type: 'playout_command_result', id: 7, ok: true, error: undefined });
    stop();
  });

  it('refuses a command it does not know', async () => {
    const bridge = createFakeBridge();
    const service = new PlayoutApiService(bridge, {} as PlayoutButtons, () => state());
    await service.handle(3, { type: 'format-disk' });
    expect(bridge.sent.find(m => m.type === 'playout_command_result')).toMatchObject({ id: 3, ok: false, error: 'Unknown command' });
  });
});
