import { useEffect, useState } from 'react';
import { playoutService, PlayoutSnapshot } from '@/services/playout/playoutService';

const TICK_MS = 100;

/** Live playout state; refreshes ten times a second while anything plays (for the countdowns). */
export const usePlayout = (): PlayoutSnapshot => {
  const [snapshot, setSnapshot] = useState(() => playoutService.getSnapshot());

  useEffect(() => {
    const refresh = () => setSnapshot(playoutService.getSnapshot());
    const unsubscribe = playoutService.subscribe(refresh);
    refresh();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!snapshot.anyPlaying) return;
    const timer = setInterval(() => setSnapshot(playoutService.getSnapshot()), TICK_MS);
    return () => clearInterval(timer);
  }, [snapshot.anyPlaying]);

  return snapshot;
};
