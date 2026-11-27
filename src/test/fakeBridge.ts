import type { BridgeClient, BridgeMessage } from '@/services/bridgeClient';

/** Stand-in for BridgeClient that records what services send. */
export function createFakeBridge({ open = true } = {}) {
  const sent: BridgeMessage[] = [];
  const listeners = new Set<(m: BridgeMessage) => void>();
  const openListeners = new Set<() => void>();
  const state = { open };

  const fake = {
    sent,
    get isOpen() { return state.open; },
    setOpen(value: boolean) {
      state.open = value;
      if (value) openListeners.forEach(l => l());
    },
    emit(message: BridgeMessage) { listeners.forEach(l => l(message)); },
    send(message: BridgeMessage) {
      if (!state.open) return false;
      sent.push(message);
      return true;
    },
    subscribe(l: (m: BridgeMessage) => void) { listeners.add(l); return () => listeners.delete(l); },
    onOpen(l: () => void) { openListeners.add(l); if (state.open) l(); return () => openListeners.delete(l); },
    onStatus(l: (open: boolean) => void) { l(state.open); return () => {}; },
    start() {},
    stop() {},
    configure() {},
    waitForOpen: async () => {},
  };
  return fake as unknown as typeof fake & BridgeClient;
}
