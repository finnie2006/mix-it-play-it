import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { bridgeClient } from '@/services/bridgeClient';

interface ConnectionAlertProps {
  /** Connected to the mixer and the mixer answered. */
  mixerReady: boolean;
}

/** A bridge drop shorter than this is a reconnect, not worth a warning. */
const BRIDGE_GRACE_MS = 3000;

/**
 * A red bar across the top while a connection the studio depends on is gone: the
 * mixer (after it was connected this session) or the bridge. Fader start, mute
 * start/stop and the on-air light depend on them; the playout itself keeps playing.
 */
export const ConnectionAlert: React.FC<ConnectionAlertProps> = ({ mixerReady }) => {
  const [mixerWasReady, setMixerWasReady] = useState(false);
  const [bridgeWasOpen, setBridgeWasOpen] = useState(false);
  const [bridgeDown, setBridgeDown] = useState(false);
  const [seconds, setSeconds] = useState(0);

  // Adjusting state while rendering (React's pattern for deriving from props)
  if (mixerReady && !mixerWasReady) setMixerWasReady(true);
  const mixerLost = mixerWasReady && !mixerReady;
  const problem = mixerLost || bridgeDown;
  if (!problem && seconds !== 0) setSeconds(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = bridgeClient.onStatus(open => {
      clearTimeout(timer);
      if (open) {
        setBridgeWasOpen(true);
        setBridgeDown(false);
      } else {
        timer = setTimeout(() => setBridgeDown(true), BRIDGE_GRACE_MS);
      }
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  // How long it has been gone
  useEffect(() => {
    if (!problem) return;
    const since = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [problem]);

  if (!problem || (bridgeDown && !bridgeWasOpen && !mixerLost)) return null;
  const what = mixerLost && bridgeDown && bridgeWasOpen ? 'Mixer and bridge connection lost' : mixerLost ? 'Mixer connection lost' : 'Bridge connection lost';

  return (
    <div role="alert" className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-bad px-4 py-2 text-on-fill">
      <WifiOff size={18} className="shrink-0" />
      <span className="font-semibold">{what}</span>
      <span className="font-mono text-sm tabular-nums opacity-80">{seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`}</span>
      <span className="text-sm opacity-90">
        Fader start, START/STOP on the tablet and the on-air light do not work until it is back. The playout keeps playing.
      </span>
    </div>
  );
};
