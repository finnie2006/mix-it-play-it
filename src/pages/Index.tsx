import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MixerDashboard } from '@/components/MixerDashboard';
import { ConnectionStatus } from '@/components/ConnectionStatus';
import { VUMeterDashboard } from '@/components/VUMeterDashboard';
import { HelpModal } from '@/components/HelpModal';
import { AdvancedSettingsModal } from '@/components/AdvancedSettingsModal';
import { SceneQuickSwitcher } from '@/components/SceneQuickSwitcher';
import { SilenceAlarm } from '@/components/SilenceAlarm';
import { ConnectionAlert } from '@/components/ConnectionAlert';
import { UpdateNotice } from '@/components/UpdateNotice';
import { CloudSyncModal } from '@/components/CloudSyncModal';
import { shouldAutoOpenWizard } from '@/services/setupWizardService';
import type { WizardState } from '@/services/setupWizardService';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { AudioLines, Disc3, Gauge, Radio, Settings, Shield, ShieldOff, SlidersHorizontal, Wand2 } from 'lucide-react';
import { useMixer } from '@/hooks/useMixer';
import { FullscreenButton } from '@/components/FullscreenButton';
import { useFullscreen } from '@/hooks/useFullscreen';
import { PlayoutPanel } from '@/components/playout/PlayoutPanel';
import { PlayoutTab } from '@/components/playout/ServerPlayout';
import { serverPlayoutSync } from '@/services/serverPlayoutSync';
import { startOnAirReporter } from '@/services/onAirReporter';
import { usePlayoutOnly } from '@/services/appModeService';
import { startDailyBackup } from '@/services/backupService';
import { useToast } from '@/hooks/use-toast';
import { playoutService } from '@/services/playout/playoutService';
import { planRunner } from '@/services/playout/planRunner';
import { dashboardPublisher } from '@/services/dashboardPublisher';
import { playoutApiService } from '@/services/playoutApiService';
import { playoutMeterPublisher } from '@/services/playoutMeterPublisher';
import { silenceDetectionService } from '@/services/silenceDetectionService';
import { eventLog } from '@/services/eventLogService';
import { startEventLog } from '@/services/eventLogWatcher';
import { useT } from '@/i18n/useT';
import { DashboardWindowButton } from '@/components/DashboardWindowButton';
import { localBridgePort } from '@/lib/bridgePort';
import { APP_NAME } from '@/lib/appName';

// Loaded on first use: keeps the startup bundle small
const ConfigurationPanel = lazy(() => import('@/components/ConfigurationPanel').then(m => ({ default: m.ConfigurationPanel })));
const RTAAnalyzer = lazy(() => import('@/components/rta/RTAAnalyzer').then(m => ({ default: m.RTAAnalyzer })));
const SetupWizard = lazy(() => import('@/components/SetupWizard').then(m => ({ default: m.SetupWizard })));

const TabFallback = () => {
  const t = useT();
  return <div className="py-12 text-center text-sm text-muted">{t('common.loading')}</div>;
};

const HEADER_BUTTON_CLASS = 'gap-2 border-rule bg-paper-2 text-ink hover:bg-raise hover:text-ink';

const MAIN_TABS = [
  { value: 'dashboard', label: 'tabs.dashboard', icon: SlidersHorizontal },
  { value: 'playout', label: 'tabs.playout', icon: Disc3 },
  { value: 'meters', label: 'tabs.meters', icon: Gauge },
  { value: 'rta', label: 'tabs.rta', icon: AudioLines },
  { value: 'config', label: 'tabs.config', icon: Settings },
] as const;

// Active tab follows the selected color scheme
const TAB_TRIGGER_CLASS =
  'gap-2 rounded-lg py-2 text-muted transition-colors hover:text-ink data-[state=active]:bg-raise data-[state=active]:text-ink';

interface AutoConnectSettings {
  ip: string;
}

const AUTO_CONNECT_DELAY_MS = 1000;

const loadAutoConnectSettings = (): AutoConnectSettings | null => {
  try {
    const settings = JSON.parse(localStorage.getItem('advancedSettings') || '{}');
    return settings.autoConnectEnabled && settings.autoConnectIP ? { ip: settings.autoConnectIP } : null;
  } catch {
    return null;
  }
};

const Index = () => {
  const t = useT();
  // Only the playout: no mixer, so nothing that needs one
  const playoutOnly = usePlayoutOnly();
  const [autoConnect] = useState(loadAutoConnectSettings);
  const [mixerIP, setMixerIP] = useState(autoConnect?.ip ?? '');
  const [mixerModel, setMixerModel] = useState<'X-Air 16' | 'X-Air 18'>('X-Air 18');
  const [currentTab, setCurrentTab] = useState('dashboard');
  const [isEndUserMode, setIsEndUserMode] = useState(false);
  const [configPanelTab, setConfigPanelTab] = useState('radio');
  const [isWizardOpen, setIsWizardOpen] = useState(shouldAutoOpenWizard);
  // Remounts the configuration panel after the wizard so its tabs show the new settings.
  const [settingsVersion, setSettingsVersion] = useState(0);
  const { isFullscreen, toggleFullscreen } = useFullscreen();
  const hasAutoConnected = useRef(false);

  const {
    isConnected,
    mixerValidated,
    mixerStatusMessage,
    faderValues,
    muteStates,
    faderStates,
    vuLevels,
    channelNames,
    connect,
    disconnect,
    validateMixer,
    configureBridge,
    reloadMappings
  } = useMixer({ ip: playoutOnly ? '' : mixerIP, port: 10024, model: mixerModel });

  // Only the playout: no tab bar, the backups are in the playout's settings window
  const tabs = MAIN_TABS.filter(({ value }) => !playoutOnly || value === 'playout');
  const tab = tabs.some(({ value }) => value === currentTab) ? currentTab : 'playout';
  // In fullscreen the connection card is hidden while all is well; it comes back when the mixer drops
  const compactHeader = isFullscreen && isConnected && mixerValidated;
  // Fullscreen playout: the app header and the tab bar make room; fullscreen (and the scene switcher) move into the playout toolbar
  const playoutFocus = isFullscreen && tab === 'playout';

  // Auto-connect once on startup when enabled in advanced settings.
  // `connect` changes identity once the mixer instance exists, which re-runs this effect.
  useEffect(() => {
    if (!autoConnect || hasAutoConnected.current) return;
    const timer = setTimeout(async () => {
      if (await connect()) hasAutoConnected.current = true;
    }, AUTO_CONNECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoConnect, connect]);

  // Players and carts are preloaded at startup so fader start works before the Playout tab is opened
  useEffect(() => {
    playoutService.warmUp();
    planRunner.start();
  }, []);

  useEffect(() => startDailyBackup(), []);

  // The log window: what went on air and what happened around it
  useEffect(() => startEventLog(), []);
  const mixerWasConnected = useRef(false);
  useEffect(() => {
    const ready = isConnected && mixerValidated;
    if (ready === mixerWasConnected.current) return;
    mixerWasConnected.current = ready;
    eventLog.add(ready
      ? { kind: 'system', level: 'ok', key: 'log.mixerConnected' }
      : { kind: 'system', level: 'bad', key: 'log.mixerLost' });
  }, [isConnected, mixerValidated]);

  // While something is on air, closing the window asks first
  useEffect(() => startOnAirReporter(), []);

  useEffect(() => {
    if (playoutOnly) silenceDetectionService.stop();
    else if (silenceDetectionService.getConfig().enabled) silenceDetectionService.start();
  }, [playoutOnly]);

  // Silence detection runs from startup (not only after its settings are saved); with
  // automation, a silence alarm can also start the next item
  useEffect(() => {
    return silenceDetectionService.onAlarmChange(state => {
      if (state.isActive) playoutService.onMixerSilence();
    });
  }, []);

  // The browser dashboard (http://<this computer>:8080/dashboard) mirrors this app's dashboard
  const mixerReady = useRef(false);
  useEffect(() => {
    mixerReady.current = isConnected && mixerValidated;
  }, [isConnected, mixerValidated]);
  useEffect(() => dashboardPublisher.start(() => mixerReady.current), []);
  // Stream Deck / Companion: the playout's buttons and their feedback, through the bridge
  useEffect(() => playoutApiService.start(), []);
  // Playout-only mode: the dashboard's meters come from the playout itself
  useEffect(() => playoutMeterPublisher.start(), []);

  // Studio Sync: a server shares its playout with clients, a client follows (and may operate) the server's
  useEffect(() => serverPlayoutSync.start(), []);
  // On the server, say on screen what a client just did with the playout
  const { toast } = useToast();
  useEffect(() => serverPlayoutSync.onRemoteAction(({ client, text }) => {
    toast({ title: `${client} (Studio Sync)`, description: text.charAt(0).toUpperCase() + text.slice(1) });
  }), [toast]);

  // The bridge moved off 8080 at this start: outside devices need the new port
  useEffect(() => {
    if (!window.electronAPI?.bridgePortMoved) return;
    const port = localBridgePort();
    toast({ title: t('bridgePort.movedTitle', { port }), description: t('bridgePort.movedDescription', { port }), duration: 30_000 });
    // Once per start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload mappings when returning to the dashboard to pick up new settings
  const handleTabChange = (value: string) => {
    setCurrentTab(value);
    if (value === 'dashboard') {
      reloadMappings();
    }
  };

  const handleAutoConnectChange = (enabled: boolean, ip: string) => {
    if (enabled && ip) {
      setMixerIP(ip);
    }
  };

  const handleWizardApplied = (state: WizardState | null) => {
    reloadMappings();
    setSettingsVersion(v => v + 1);
    if (state?.autoConnect && state.mixerIP.trim()) {
      setMixerIP(state.mixerIP.trim());
    } else if (state === null) {
      // Restored from backup: pick up whichever IP the backup had.
      const restored = loadAutoConnectSettings();
      if (restored) setMixerIP(restored.ip);
    }
  };

  // Handle quick channel configuration from dashboard
  const handleConfigureChannel = (_channel: number) => {
    setConfigPanelTab('faders'); // Set to fader mappings tab
    setCurrentTab('config');
  };

  return (
    <div className="min-h-[calc(100vh-var(--titlebar-h,0px))] bg-paper">
      {/* Silence Alarm - Global overlay */}
      {!playoutOnly && <SilenceAlarm />}
      {!playoutOnly && <ConnectionAlert mixerReady={isConnected && mixerValidated} />}
      
      {/* Full width for every tab, so the header and tab bar stay put; the configuration keeps a reading width */}
      <div className={playoutFocus ? 'p-4' : 'p-6'}>
        <div className={`mb-8 app-header-window p-px md:p-0 ${playoutFocus ? 'hidden' : ''}`}>
          {/* Classic Window Titlebar (Only visible in WinClassic via CSS) */}
          <div className="classic-titlebar hidden">
            <div className="flex items-center gap-1.5 pl-1 classic-title-text">
              <Radio size={14} className="classic-title-icon" />
              <span>{APP_NAME}</span>
            </div>
            <div className="classic-window-controls flex">
              <button className="win-btn win-minimize" disabled><span>_</span></button>
              <button className="win-btn win-maximize" onClick={toggleFullscreen} title={t('header.toggleFullscreen')}><span>{isFullscreen ? '❐' : '□'}</span></button>
              <button className="win-btn win-close" disabled><span>×</span></button>
            </div>
          </div>

          <div className="app-header-titlebar flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-0 md:p-2">
            <div className="app-header-text-container">
              <h1 className="text-2xl font-medium text-ink mb-1 flex items-center gap-3 app-header-title">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-paper-2 ring-1 ring-rule">
                  <Radio className="text-ink app-header-icon" size={20} />
                </span>
                {APP_NAME}
              </h1>
              <p className="text-muted app-header-subtitle text-sm">{t(playoutOnly ? 'header.subtitlePlayout' : 'header.subtitle')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 app-header-actions w-full md:w-auto justify-end">
              {compactHeader && <SceneQuickSwitcher isConnected />}
              <UpdateNotice className={HEADER_BUTTON_CLASS} />
              <Button variant="outline" className={HEADER_BUTTON_CLASS} onClick={() => setIsWizardOpen(true)}>
                <Wand2 size={16} />
                {t('header.setupWizard')}
              </Button>
              <CloudSyncModal />
              <AdvancedSettingsModal onAutoConnectChange={handleAutoConnectChange} />
              <div className="fullscreen-btn-container hidden-in-classic">
                <FullscreenButton className={HEADER_BUTTON_CLASS} />
              </div>
              <HelpModal triggerClassName={HEADER_BUTTON_CLASS} />
            </div>
          </div>
        </div>

        {/* Fullscreen and connected: the connection card and scene row make room (the scene switcher moves up) */}
        {!compactHeader && !playoutOnly && (
        <>
        <ConnectionStatus 
          isConnected={isConnected}
          mixerValidated={mixerValidated}
          mixerStatusMessage={mixerStatusMessage}
          mixerIP={mixerIP}
          mixerModel={mixerModel}
          onConnect={() => {}}
          onIPChange={setMixerIP}
          onModelChange={setMixerModel}
          onConnectMixer={connect}
          onDisconnectMixer={disconnect}
          onValidateMixer={validateMixer}
          onBridgeConfigured={configureBridge}
        />

        {/* Scene Quick Switcher */}
        <div className="mt-4 flex justify-end">
          <SceneQuickSwitcher isConnected={isConnected && mixerValidated} />
        </div>
        </>
        )}

        <div className={compactHeader ? '' : 'mt-8'}>
          <Tabs value={tab} className="w-full" onValueChange={handleTabChange}>
            <TabsList className={`mb-6 grid ${playoutFocus || tabs.length < 2 ? 'hidden!' : ''} h-auto w-full grid-cols-2 gap-1 rounded-xl border border-rule bg-paper-2 p-1 md:grid-cols-5`}>
              {tabs.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className={TAB_TRIGGER_CLASS}>
                  <Icon size={16} />
                  {t(label)}
                </TabsTrigger>
              ))}
            </TabsList>
            
            <TabsContent value="dashboard">
              <MixerDashboard 
                isConnected={isConnected && mixerValidated} 
                faderValues={faderValues}
                muteStates={muteStates}
                faderStates={faderStates}
                vuLevels={vuLevels}
                mixerModel={mixerModel}
                onConfigureChannel={handleConfigureChannel}
                channelNames={channelNames}
              />
            </TabsContent>
            
            <TabsContent value="playout">
              <PlayoutTab
                local={
                  <PlayoutPanel
                    isConnected={isConnected && mixerValidated}
                    mixerModel={mixerModel}
                    channelNames={channelNames}
                    // No scene switcher while focused on the playout: one wrong click switches the whole mixer on air
                    extraActions={playoutFocus ? <FullscreenButton className={HEADER_BUTTON_CLASS} /> : undefined}
                  />
                }
              />
            </TabsContent>

            <TabsContent value="meters">
              <div className="space-y-4">
                {/* Mode Toggle */}
                <div className="flex justify-between items-center">
                  <div>
                    <h2 className="text-xl font-semibold text-ink">
                      {t('meters.title', { mode: isEndUserMode ? t('meters.endUserMode') : t('meters.adminMode') })}
                    </h2>
                    <p className="text-muted">
                      {isEndUserMode 
                        ? t('meters.protected')
                        : t('meters.fullAccess')
                      }
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                  <DashboardWindowButton className={HEADER_BUTTON_CLASS} />
                  <Button
                    onClick={() => setIsEndUserMode(!isEndUserMode)}
                    variant={isEndUserMode ? "secondary" : "default"}
                    className="flex items-center gap-2"
                  >
                    {isEndUserMode ? <ShieldOff className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
                    {isEndUserMode ? t('meters.toAdmin') : t('meters.toEndUser')}
                  </Button>
                  </div>
                </div>
                
                {/* Dashboard Content */}
                <VUMeterDashboard 
                  isConnected={isConnected && mixerValidated}
                  endUserMode={isEndUserMode}
                />
              </div>
            </TabsContent>
            
            <TabsContent value="rta">
              <Suspense fallback={<TabFallback />}>
                <RTAAnalyzer />
              </Suspense>
            </TabsContent>
            
            <TabsContent value="config" className="mx-auto max-w-[96rem]">
              <Suspense fallback={<TabFallback />}>
                <ConfigurationPanel 
                  key={settingsVersion}
                  mixerModel={mixerModel} 
                  channelNames={channelNames}
                  onSettingsUpdate={reloadMappings}
                  isConnected={isConnected && mixerValidated}
                  initialTab={configPanelTab}
                />
              </Suspense>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {isWizardOpen && (
        <Suspense fallback={null}>
          <SetupWizard
            open={isWizardOpen}
            onOpenChange={setIsWizardOpen}
            onApplied={handleWizardApplied}
            isConnected={isConnected && mixerValidated}
          />
        </Suspense>
      )}
    </div>
  );
};

export default Index;
