import type { PlayoutSnapshot } from './playout/playoutService';
import { playoutService } from './playout/playoutService';

/** Also checked now and then, in case a track ends without a change being announced. */
const CHECK_MS = 1000;

/** A player or cart is playing. Pre-listen is not on air. */
export const isOnAir = (snapshot: Pick<PlayoutSnapshot, 'deckIds' | 'decks' | 'carts'>): boolean =>
  snapshot.deckIds.some(id => snapshot.decks[id].status === 'playing') || snapshot.carts.some(cart => cart.playing);

/**
 * Keeps the desktop app told whether something is on air, so closing the window asks
 * first. Runs until the returned function is called; does nothing in a plain browser.
 */
export function startOnAirReporter(): () => void {
  const report = window.electronAPI?.playout?.reportOnAir;
  if (!report) return () => {};
  let last: boolean | null = null;
  const check = () => {
    const now = isOnAir(playoutService.getSnapshot());
    if (now !== last) {
      last = now;
      report(now);
    }
  };
  check();
  const unsubscribe = playoutService.subscribe(check);
  const timer = setInterval(check, CHECK_MS);
  return () => {
    unsubscribe();
    clearInterval(timer);
    report(false);
  };
}
