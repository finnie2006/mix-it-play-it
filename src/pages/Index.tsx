import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MixerDashboard } from '@/components/MixerDashboard';
import { ConnectionStatus } from '@/components/ConnectionStatus';
import { VUMeterDashboard } from '@/components/VUMeterDashboard';
import { HelpModal } from '@/components/HelpModal';
import { AdvancedSettingsModal } from '@/components/AdvancedSettingsModal';
import { SceneQuickSwitcher } from '@/components/SceneQuickSwitcher';
import { SilenceAlarm } from '@/components/SilenceAlarm';
import { CloudSyncModal } from '@/components/CloudSyncModal';
import { shouldAutoOpenWizard } from '@/services/setupWizardService';
import type { WizardState } from '@/services/setupWizardService';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { AudioLines, Gauge, Radio, Settings, Shield, ShieldOff, SlidersHorizontal, Wand2 } from 'lucide-react';
import { useMixer } from '@/hooks/useMixer';
import { FullscreenButton } from '@/components/FullscreenButton';
import { useFullscreen } from '@/hooks/useFullscreen';

// Loaded on first use: keeps the startup bundle small
const ConfigurationPanel = lazy(() => import('@/components/ConfigurationPanel').then(m => ({ default: m.ConfigurationPanel })));
const RTAAnalyzer = lazy(() => import('@/components/rta/RTAAnalyzer').then(m => ({ default: m.RTAAnalyzer })));
const SetupWizard = lazy(() => import('@/components/SetupWizard').then(m => ({ default: m.SetupWizard })));

const TabFallback = () => <div className="py-12 text-center text-sm text-slate-400">Loading…</div>;

const HEADER_BUTTON_CLASS = 'gap-2 border-slate-600 bg-slate-800 text-white hover:bg-slate-700 hover:text-white';

const MAIN_TABS = [
  { value: 'dashboard', label: 'Mixer Dashboard', icon: SlidersHorizontal },
  { value: 'meters', label: 'VU Meters & Clock', icon: Gauge },
  { value: 'rta', label: 'RTA Analyzer', icon: AudioLines },
  { value: 'config', label: 'Configuration', icon: Settings },
] as const;

// Active tab follows the selected color scheme
const TAB_TRIGGER_CLASS =
  'gap-2 rounded-lg py-2 text-slate-400 transition-colors hover:text-white data-[state=active]:bg-(--scheme-bg-tertiary) data-[state=active]:text-(--scheme-text) data-[state=active]:shadow-sm';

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
  } = useMixer({ ip: mixerIP, port: 10024, model: mixerModel });

  // Auto-connect once on startup when enabled in advanced settings.
  // `connect` changes identity once the mixer instance exists, which re-runs this effect.
  useEffect(() => {
    if (!autoConnect || hasAutoConnected.current) return;
    const timer = setTimeout(async () => {
      if (await connect()) hasAutoConnected.current = true;
    }, AUTO_CONNECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoConnect, connect]);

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
    <div className="min-h-screen bg-linear-to-br from-slate-900 via-slate-800 to-slate-900">
      {/* Silence Alarm - Global overlay */}
      <SilenceAlarm />
      
      <div className="container mx-auto p-6">
        <div className="mb-8 app-header-window p-px md:p-0">
          {/* Classic Window Titlebar (Only visible in WinClassic via CSS) */}
          <div className="classic-titlebar hidden">
            <div className="flex items-center gap-1.5 pl-1 classic-title-text">
              <Radio size={14} className="classic-title-icon" />
              <span>X-Air Radio Control</span>
            </div>
            <div className="classic-window-controls flex">
              <button className="win-btn win-minimize" disabled><span>_</span></button>
              <button className="win-btn win-maximize" onClick={toggleFullscreen} title="Toggle Fullscreen"><span>{isFullscreen ? '❐' : '□'}</span></button>
              <button className="win-btn win-close" disabled><span>×</span></button>
            </div>
          </div>

          <div className="app-header-titlebar flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-0 md:p-2">
            <div className="app-header-text-container">
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-white mb-1 flex items-center gap-3 app-header-title">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-500/30">
                  <Radio className="text-green-400 app-header-icon" size={22} />
                </span>
                X-Air Radio Control
              </h1>
              <p className="text-slate-400 app-header-subtitle text-sm">Professional X-Air 16/18 control for radio broadcasting</p>
            </div>
            <div className="flex flex-wrap gap-2 app-header-actions w-full md:w-auto justify-end">
              <Button variant="outline" className={HEADER_BUTTON_CLASS} onClick={() => setIsWizardOpen(true)}>
                <Wand2 size={16} />
                Setup Wizard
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

        <div className="mt-8">
          <Tabs value={currentTab} className="w-full" onValueChange={handleTabChange}>
            <TabsList className="mb-6 grid h-auto w-full grid-cols-2 gap-1 rounded-xl border border-slate-700 bg-slate-800/50 p-1 md:grid-cols-4">
              {MAIN_TABS.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className={TAB_TRIGGER_CLASS}>
                  <Icon size={16} />
                  {label}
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
            
            <TabsContent value="meters">
              <div className="space-y-4">
                {/* Mode Toggle */}
                <div className="flex justify-between items-center">
                  <div>
                    <h2 className="text-xl font-semibold text-white">
                      VU Meters & Clock - {isEndUserMode ? 'End User Mode' : 'Admin Mode'}
                    </h2>
                    <p className="text-slate-400">
                      {isEndUserMode 
                        ? 'Protected mode' 
                        : 'Full admin access mode'
                      }
                    </p>
                  </div>
                  <Button
                    onClick={() => setIsEndUserMode(!isEndUserMode)}
                    variant={isEndUserMode ? "secondary" : "default"}
                    className="flex items-center gap-2"
                  >
                    {isEndUserMode ? <ShieldOff className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
                    {isEndUserMode ? 'Switch to Admin Mode' : 'Switch to End User Mode'}
                  </Button>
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
            
            <TabsContent value="config">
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
