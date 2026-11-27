/**
 * Test environment: in-memory localStorage, and a WebSocket that never connects.
 * Several services start their bridge connection on import; tests must never
 * reach a real bridge (and through it, a real mixer).
 */
import { afterEach } from 'vitest';

class MemoryStorage {
  private store = new Map<string, string>();
  get length() { return this.store.size; }
  clear() { this.store.clear(); }
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null; }
  setItem(key: string, value: string) { this.store.set(key, String(value)); }
  removeItem(key: string) { this.store.delete(key); }
  key(index: number) { return Array.from(this.store.keys())[index] ?? null; }
}

class OfflineWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = OfflineWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(public url: string) {}
  send() { throw new Error('OfflineWebSocket cannot send'); }
  close() { this.readyState = OfflineWebSocket.CLOSED; }
}

Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
Object.defineProperty(globalThis, 'WebSocket', { value: OfflineWebSocket, configurable: true, writable: true });

afterEach(() => {
  localStorage.clear();
});
