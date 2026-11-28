import React, { useEffect, useState } from 'react';
import { buildNowPlaying } from '@/lib/playout/nowPlaying';
import { NowPlayingPanel } from '@/components/NowPlayingPanel';
import { usePlayout } from '@/hooks/usePlayout';
import { playoutService } from '@/services/playout/playoutService';
import { useServerPlayout } from '@/hooks/useServerPlayout';

interface NowPlayingBarProps {
  size?: 'normal' | 'large';
}

/**
 * The built-in playout at a glance for the presenter: what is on air, how long it has left,
 * what follows and when the playlist runs out. Hidden while the playout is not in use.
 */
export const NowPlayingBar: React.FC<NowPlayingBarProps> = ({ size = 'normal' }) => {
  const snapshot = usePlayout();

  // Wall clock for the start and end times; a second is fine enough (the countdowns follow the players)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // A sync client without a playout of its own shows the server's
  const server = useServerPlayout();
  const view = buildNowPlaying(snapshot, item => playoutService.getCues(item), now)
    ?? (server.connected ? server.playout?.nowPlaying ?? null : null);
  return view ? <NowPlayingPanel view={view} size={size} /> : null;
};
