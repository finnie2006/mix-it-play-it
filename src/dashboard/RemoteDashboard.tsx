import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Maximize, Minimize } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { BroadcastBoard } from '@/components/BroadcastBoard';
import { NowPlayingPanel } from '@/components/NowPlayingPanel';
import { PlayoutBoard } from '@/components/PlayoutBoard';
import type { PlayoutLevels } from '@/services/playoutMeterPublisher';
import { BridgeClient } from '@/services/bridgeClient';
import { colorSchemeService } from '@/services/colorSchemeService';
import type { DashboardSnapshot } from '@/lib/dashboardSnapshot';
import type { VUMeterData } from '@/services/vuMeterService';
import { setLanguageOverride } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';

type Phase = 'connecting' | 'offline' | 'waiting' | 'live';

const Message: React.FC<{ title: string; children: React.ReactNode; pulse?: boolean }> = ({ title, children, pulse }) => (
  <div className="flex min-h-screen items-center justify-center p-4">
    <Card className="max-w-lg border-rule bg-paper-2 p-8 text-center">
      <Activity className={`mx-auto mb-4 text-muted ${pulse ? 'animate-pulse' : ''}`} size={48} />
      <h1 className="mb-2 text-xl font-semibold text-ink">{title}</h1>
      <div className="space-y-2 text-muted">{children}</div>
    </Card>
  </div>
);

/**
 * The broadcasting dashboard on its own, for a screen in the studio or another room.
 * View only: it shows what the studio app shows and cannot change anything.
 */
export const RemoteDashboard: React.FC<{ bridge: BridgeClient; hasToken: boolean; isLocal: boolean }> = ({ bridge, hasToken, isLocal }) => {
  const t = useT();
  const [phase, setPhase] = useState<Phase>('connecting');
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [meterData, setMeterData] = useState<VUMeterData | null>(null);
  const [playoutLevels, setPlayoutLevels] = useState<PlayoutLevels | null>(null);
  const [firmware, setFirmware] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const unsubscribe = bridge.subscribe(message => {
      if (message.type === 'vu_meters' && message.data) setMeterData(message.data);
      else if (message.type === 'playout_meters' && message.levels) setPlayoutLevels(message.levels);
      else if (message.type === 'firmware_version' && message.version) setFirmware(message.version);
      else if (message.type === 'dashboard_state') {
        setSnapshot(message.state ?? null);
        setPhase(message.state ? 'live' : 'waiting');
      }
    });
    const unsubscribeOpen = bridge.onOpen(() => {
      setPhase('waiting');
      bridge.send({ type: 'subscribe_meters' });
      bridge.send({ type: 'get_dashboard_state' });
    });
    const unsubscribeStatus = bridge.onStatus(open => {
      if (!open) setPhase(previous => (previous === 'connecting' ? previous : 'offline'));
    });
    // The first attempt failing means the bridge refused us or is not there
    const firstTry = setTimeout(() => setPhase(previous => (previous === 'connecting' ? 'offline' : previous)), 4000);
    bridge.start();
    return () => {
      clearTimeout(firstTry);
      unsubscribe();
      unsubscribeOpen();
      unsubscribeStatus();
      bridge.stop();
    };
  }, [bridge]);

  // Follow the studio app's colour scheme and language
  const scheme = snapshot?.colorScheme;
  useEffect(() => {
    if (scheme) colorSchemeService.showScheme(scheme);
  }, [scheme]);
  const language = snapshot?.language;
  useEffect(() => setLanguageOverride(language), [language]);

  useEffect(() => {
    // The desktop app's dashboard window is fullscreen as a window, not through the page: it says so itself
    const own = window.dashboardWindow;
    if (own) {
      let cancelled = false;
      void own.isFullscreen().then(value => {
        if (!cancelled) setIsFullscreen(value);
      });
      const unsubscribe = own.onFullscreenChanged(setIsFullscreen);
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }
    const sync = () => setIsFullscreen(!!document.fullscreenElement);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = () => {
    if (window.dashboardWindow) void window.dashboardWindow.setFullscreen(!isFullscreen);
    else if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  if (phase === 'connecting') {
    return <Message title={t('remote.connecting')} pulse>{t('remote.opening')}</Message>;
  }
  if (phase === 'offline') {
    return (
      <Message title={t('remote.offline')} pulse>
        <p>{t('remote.retrying')}</p>
        {!isLocal && !hasToken && (
          <p>
            {t('remote.needsToken')}{' '}
            <code className="font-mono text-ink">/dashboard?token=…</code>. {t('remote.tokenWhere')}
          </p>
        )}
        {!isLocal && hasToken && <p>{t('remote.checkToken')}</p>}
      </Message>
    );
  }
  if (phase === 'waiting' || !snapshot) {
    return <Message title={t('remote.waiting')} pulse>{t('remote.notSending')}</Message>;
  }

  const large = isFullscreen;
  const nowPlaying = snapshot.nowPlaying ? <NowPlayingPanel view={snapshot.nowPlaying} size={large ? 'large' : 'normal'} /> : null;
  const fullscreenButton = (
    <button
      onClick={toggleFullscreen}
      className={`rounded-lg border p-2 transition-colors ${snapshot.onAir.openMics.length > 0 ? 'border-on-fill/40 hover:bg-on-fill/15' : 'border-rule bg-paper-2 text-ink hover:bg-raise'}`}
      title={isFullscreen ? t('fullscreen.exitShort') : t('fullscreen.enter')}
    >
      {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
    </button>
  );

  return (
    <div className={`flex min-h-screen flex-col bg-paper-3 ${large ? 'h-screen gap-6 overflow-hidden p-6' : 'gap-4 p-4 md:p-6'}`}>
      {snapshot.silence.active && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-bad bg-bad px-6 py-3 text-on-fill animate-pulse">
          <AlertTriangle size={24} />
          <span className="text-lg font-semibold">{t('silence.banner')}</span>
        </div>
      )}
      {snapshot.playout ? (
        <PlayoutBoard
          playout={snapshot.playout}
          levels={playoutLevels}
          use24Hour={snapshot.use24Hour}
          large={large}
          nowPlaying={nowPlaying}
          controls={fullscreenButton}
        />
      ) : (
        <BroadcastBoard
          snapshot={snapshot}
          meterData={meterData}
          firmwareVersion={firmware}
          large={large}
          nowPlaying={nowPlaying}
          onAirControls={fullscreenButton}
        />
      )}
    </div>
  );
};
