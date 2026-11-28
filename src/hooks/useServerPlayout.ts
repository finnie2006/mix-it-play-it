import { useEffect, useState } from 'react';
import { advanceRemotePlayout } from '@/lib/playout/remotePlayout';
import { serverPlayoutSync, ServerPlayoutView } from '@/services/serverPlayoutSync';

const TICK_MS = 100;

/**
 * The sync server's playout, as a client sees it. Between polls the countdowns and
 * positions run on locally (ten times a second while something plays).
 */
export const useServerPlayout = (): ServerPlayoutView => {
  const [view, setView] = useState(() => serverPlayoutSync.getView());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => setView(serverPlayoutSync.getView());
    refresh();
    return serverPlayoutSync.subscribe(refresh);
  }, []);

  const running = view.connected && !!(view.playout?.decks.some(deck => deck.status === 'playing') || view.playout?.carts?.some(cart => cart.playing));
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [running]);

  if (!running || !view.playout) return view;
  // Never run on further than one missed poll: a stalled server should not look like it plays on
  const elapsed = Math.min(Math.max(0, now - view.receivedAt), 2000) / 1000;
  return { ...view, playout: advanceRemotePlayout(view.playout, elapsed) };
};
