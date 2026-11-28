import { describe, expect, it, vi } from 'vitest';

vi.mock('./playout/playoutService', () => ({ playoutService: {} }));
import { CloudSyncService } from './cloudSyncService';
import { ServerPlayoutSync } from './serverPlayoutSync';
import type { RemoteControllable } from '@/lib/playout/remoteCommands';

const KEY = '0123456789abcdef0123456789abcdef';

function serverWith(allowRemoteControl: boolean) {
  localStorage.setItem('cloud-sync-settings', JSON.stringify({ enabled: true, mode: 'server', apiKey: KEY, allowRemoteControl }));
  const playout = { stopAllCarts: vi.fn(), getSettings: () => ({}), deckIds: () => [] } as unknown as RemoteControllable;
  const sync = new ServerPlayoutSync(new CloudSyncService(), () => { throw new Error('not needed'); }, playout);
  return { sync, playout };
}

describe('remote playout commands on the server', () => {
  it('are refused while remote control is off', async () => {
    const { sync, playout } = serverWith(false);
    expect(await sync.handleCommand({ type: 'stopCarts' }, { name: 'Studio 2' })).toMatchObject({ ok: false, status: 403 });
    expect(playout.stopAllCarts).not.toHaveBeenCalled();
  });

  it('are carried out and announced when allowed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, playout } = serverWith(true);
    const seen = vi.fn();
    sync.onRemoteAction(seen);
    expect(await sync.handleCommand({ type: 'stopCarts' }, { name: 'Studio 2' })).toEqual({ ok: true });
    expect(playout.stopAllCarts).toHaveBeenCalled();
    expect(seen).toHaveBeenCalledWith({ client: 'Studio 2', text: 'stop all carts' });
    expect(await sync.handleCommand({ type: 'format-disk' }, { name: 'Studio 2' })).toMatchObject({ ok: false, status: 400 });
  });
});
