import React, { useState, useEffect, useCallback } from 'react';
import { isPasswordProtectionEnabled, verifyPassword } from '@/services/passwordService';
import { Card } from '@/components/ui/card';
import { BroadcastBoard } from '@/components/BroadcastBoard';
import { NowPlayingBar } from '@/components/NowPlayingBar';
import { sceneService } from '@/services/sceneService';
import { PasswordUnlockModal } from '@/components/PasswordUnlockModal';
import { SilenceAlarm } from '@/components/SilenceAlarm';
import { vuMeterService, VUMeterData } from '@/services/vuMeterService';
import { silenceDetectionService } from '@/services/silenceDetectionService';
import { SettingsService, BusMeterConfig, MainLRConfig } from '@/services/settingsService';
import { buildDashboardSnapshot, loadMicChannels, loadShowStereoMappings, MIC_CHANNELS_KEY, SHOW_STEREO_KEY } from '@/lib/dashboardSnapshot';
import { Activity, Maximize, Minimize, Mic, Settings } from 'lucide-react';

/** Fader states change without events; re-read them this often. */
const FADER_REFRESH_MS = 100;

interface VUMeterDashboardProps {
  isConnected?: boolean;
  endUserMode?: boolean;
}

export const VUMeterDashboard: React.FC<VUMeterDashboardProps> = ({ isConnected = false, endUserMode = false }) => {
  const [meterData, setMeterData] = useState<VUMeterData | null>(null);
  const [serviceConnected, setServiceConnected] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [micChannels, setMicChannels] = useState<number[]>(loadMicChannels);
  const [showMicSettings, setShowMicSettings] = useState(false);
  const [showBusSettings, setShowBusSettings] = useState(false);
  const [firmwareVersion, setFirmwareVersion] = useState<string | null>(null);
  const [_isLocked, setIsLocked] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordProtectionEnabled, setPasswordProtectionEnabled] = useState(false);
  const isElectron = typeof window !== 'undefined' && window.electronAPI;
  // Bumped whenever something the dashboard shows may have changed (fader states, scenes, alarms)
  const [, setRefresh] = useState(0);
  const [busMeterConfig, setBusMeterConfig] = useState<BusMeterConfig>({
    enabled: false,
    busNumber: 1,
    label: 'CRM',
    isStereo: true
  });
  const [mainLRConfig, setMainLRConfig] = useState<MainLRConfig>({
    label: 'PGM'
  });
  const [showStereoFaderMappings, setShowStereoFaderMappings] = useState<boolean>(loadShowStereoMappings);

  // Load password protection settings
  useEffect(() => {
    const loadPasswordSettings = () => {
      setPasswordProtectionEnabled(isPasswordProtectionEnabled());
    };

    loadPasswordSettings();
  }, []);

  // Load bus meter and main LR settings
  useEffect(() => {
    const loadMeterSettings = () => {
      const appSettings = SettingsService.loadSettings();
      if (appSettings.busMeter) {
        setBusMeterConfig(appSettings.busMeter);
      }
      if (appSettings.mainLR) {
        setMainLRConfig(appSettings.mainLR);
      }
      setRefresh(n => n + 1);
    };

    loadMeterSettings();

    // Listen for storage changes to update settings in real-time
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'xair-controller-settings') {
        loadMeterSettings();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Current scene and silence alarm, for the status bar
  useEffect(() => {
    const bump = () => setRefresh(n => n + 1);
    const unsubscribeScenes = sceneService.onScenesUpdate(bump);
    const unsubscribeCurrent = sceneService.onCurrentSceneChange(bump);
    const unsubscribeSilence = silenceDetectionService.onAlarmChange(bump);
    return () => {
      unsubscribeScenes();
      unsubscribeCurrent();
      unsubscribeSilence();
    };
  }, []);

  // Time settings changed in another window
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'timeSettings') setRefresh(n => n + 1);
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Electron fullscreen state synchronization
  useEffect(() => {
    if (!isElectron) return;

    // Get initial fullscreen state
    const syncElectronFullscreen = async () => {
      const state = await window.electronAPI!.fullscreen.getState();
      setIsFullscreen(state.isFullScreen);
    };

    syncElectronFullscreen();

    // Listen for fullscreen changes from Electron
    const handleElectronFullscreenChange = (_event: unknown, isFullScreen: boolean) => {
      setIsFullscreen(isFullScreen);
      
      // If entering fullscreen in end-user mode, lock the interface
      if (isFullScreen && endUserMode && passwordProtectionEnabled) {
        setIsLocked(true);
      }
    };

    // Listen for fullscreen exit requests (from F11/Escape)
    const handleElectronRequestExit = () => {
      // If password protected, show modal
      if (endUserMode && passwordProtectionEnabled) {
        setIsPasswordModalOpen(true);
      } else {
        // No password protection, allow exit
        window.electronAPI!.fullscreen.setFullscreen(false);
      }
    };

    // Unsubscribe on re-run: stale handlers would otherwise keep the old
    // endUserMode value and could exit fullscreen without the password.
    const unsubscribeChanged = window.electronAPI!.fullscreen.onFullscreenChanged(handleElectronFullscreenChange);
    const unsubscribeExit = window.electronAPI!.fullscreen.onRequestExit(handleElectronRequestExit);
    return () => {
      unsubscribeChanged?.();
      unsubscribeExit?.();
    };
  }, [isElectron, endUserMode, passwordProtectionEnabled]);

  // Handle fullscreen toggle
  const toggleFullscreen = useCallback(async () => {
    if (isFullscreen) {
      // Exiting fullscreen
      if (endUserMode && passwordProtectionEnabled) {
        setIsPasswordModalOpen(true);
        return; // Important: stop here and wait for password
      } else {
        setIsFullscreen(false);
        
        // Exit fullscreen in appropriate environment
        if (isElectron) {
          await window.electronAPI!.fullscreen.setFullscreen(false);
        } else if (document.fullscreenElement) {
          document.exitFullscreen?.();
        }
      }
    } else {
      // Entering fullscreen
      setIsFullscreen(true);
      
      // Enter fullscreen in appropriate environment
      if (isElectron) {
        await window.electronAPI!.fullscreen.setFullscreen(true);
      } else {
        document.documentElement.requestFullscreen?.();
      }
    }
  }, [isFullscreen, endUserMode, passwordProtectionEnabled, isElectron]);

  // Handle password verification
  const handlePasswordSubmit = async (enteredPassword: string): Promise<boolean> => {
    if (await verifyPassword(enteredPassword)) {
      setIsPasswordModalOpen(false);
      setIsLocked(false);
      setIsFullscreen(false);
      
      // Exit fullscreen in appropriate environment
      if (isElectron) {
        await window.electronAPI!.fullscreen.setFullscreen(false);
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.();
      }
      
      return true;
    } else {
      return false;
    }
  };

  // Handle escape key to exit fullscreen (only for browser, Electron handles via IPC)
  useEffect(() => {
    // Skip keyboard handling in Electron - it's handled via IPC
    if (isElectron) return;

    const handleKeyPress = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isFullscreen) {
        // If password protected in end-user mode, prevent default browser behavior
        if (endUserMode && passwordProtectionEnabled) {
          event.preventDefault();
          event.stopPropagation();
        }
        // Use the same logic as fullscreen toggle for consistency
        toggleFullscreen();
      }
      if (event.key === 'F11') {
        event.preventDefault();
        toggleFullscreen();
      }
    };

    window.addEventListener('keydown', handleKeyPress, true); // Use capture phase
    return () => window.removeEventListener('keydown', handleKeyPress, true);
  }, [isFullscreen, toggleFullscreen, endUserMode, passwordProtectionEnabled, isElectron]);



  // Handle browser fullscreen changes
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // If password protected in end-user mode, re-enter fullscreen
        if (endUserMode && passwordProtectionEnabled) {
          document.documentElement.requestFullscreen?.().catch(() => {
            // If we can't re-enter fullscreen, show the password modal
            setIsPasswordModalOpen(true);
          });
        } else {
          setIsFullscreen(false);
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [isFullscreen, endUserMode, passwordProtectionEnabled]);

  // Fader states (on air, open/muted channels) have no change events: re-read them
  useEffect(() => {
    const interval = setInterval(() => setRefresh(n => n + 1), FADER_REFRESH_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!isConnected) return;

    const connectService = async () => {
      try {
        const connected = await vuMeterService.connect();
        setServiceConnected(connected);
        
        if (connected) {
          // Subscribe to meter updates
          const unsubscribeMeter = vuMeterService.onMeterUpdate((data) => {
            setMeterData(data);
            
            // Update silence detection service with current levels
            silenceDetectionService.updateLevels({
              channels: data.channels,
              buses: data.buses
            });
          });

          // Subscribe to firmware version updates
          const unsubscribeFw = vuMeterService.onFirmwareVersion((fw) => {
            setFirmwareVersion(fw.version);
          });

          return () => {
            unsubscribeMeter();
            unsubscribeFw();
          };
        }
      } catch (error) {
        console.error('Failed to connect VU meter service:', error);
        setServiceConnected(false);
      }
    };

    connectService();

    return () => {
      vuMeterService.disconnect();
      setServiceConnected(false);
    };
  }, [isConnected]);


  // Save mic channels setting to localStorage
  const updateMicChannels = (channels: number[]) => {
    setMicChannels(channels);
    localStorage.setItem(MIC_CHANNELS_KEY, JSON.stringify(channels));
  };

  // Handle mic channel toggle
  const toggleMicChannel = (channel: number) => {
    const newChannels = micChannels.includes(channel)
      ? micChannels.filter(c => c !== channel)
      : [...micChannels, channel].sort((a, b) => a - b);
    
    updateMicChannels(newChannels);
  };

  const snapshot = buildDashboardSnapshot({
    mixerConnected: isConnected && serviceConnected,
    micChannels,
    showStereoMappings: showStereoFaderMappings,
  });

  // Enhanced mic settings panel 
  const renderMicSettings = () => (
    <div className="absolute top-full right-0 mt-2 p-4 bg-paper-2 border border-rule rounded-lg shadow-lg z-20 min-w-[280px] max-h-96 overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-ink font-semibold">Mic Channel Settings</h4>
      </div>
      
      <div className="space-y-3">
        <div>
          <label className="block text-sm text-ink-2 mb-2">
            Select Mic Channels (multiple allowed):
          </label>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 16 }, (_, i) => {
              const channel = i + 1;
              const isSelected = micChannels.includes(channel);
              const channelName = SettingsService.getChannelName(channel);
              return (
                <button
                  key={channel}
                  onClick={() => toggleMicChannel(channel)}
                  className={`p-2 text-xs rounded border transition-colors ${
                    isSelected
                      ? 'bg-ok border-ok text-on-fill'
                      : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                  }`}
                >
                  <div>CH {channel}</div>
                  {channelName && (
                    <div className="text-[10px] opacity-75 truncate mt-0.5">
                      {channelName}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        
        {micChannels.length > 0 && (
          <div className="pt-2 border-t border-rule">
            <span className="text-sm text-muted">
              Selected: {micChannels.join(', ')}
            </span>
            <button
              onClick={() => updateMicChannels([])}
              className="ml-2 px-2 py-1 bg-bad hover:bg-bad/85 text-on-fill rounded text-xs"
            >
              Clear All
            </button>
          </div>
        )}
      </div>
      
      <button
        onClick={() => setShowMicSettings(false)}
        className="mt-3 w-full px-3 py-2 bg-raise-2 hover:bg-rule-2 text-ink rounded text-sm"
      >
        Close
      </button>
    </div>
  );

  // Bus meter settings panel
  const renderBusSettings = () => (
    <div className="absolute top-full right-0 mt-2 p-4 bg-paper-2 border border-rule rounded-lg shadow-lg z-20 min-w-[320px] max-h-96 overflow-y-auto">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-ink font-semibold">Bus & Main Meter Settings</h4>
      </div>
      
      <div className="space-y-4">
        {/* Stereo Fader Mapping Display */}
        <div>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={showStereoFaderMappings}
              onChange={(e) => {
                const newValue = e.target.checked;
                setShowStereoFaderMappings(newValue);
                localStorage.setItem(SHOW_STEREO_KEY, JSON.stringify(newValue));
              }}
              className="w-4 h-4"
            />
            Show Stereo Meters for Stereo Mappings
          </label>
          <p className="text-xs text-muted mt-1">
            Display stereo fader mappings as L/R meters (uses channel + next channel)
          </p>
        </div>

        {/* Main LR Label */}
        <div className="pt-3 border-t border-rule">
          <label className="block text-sm text-ink-2 mb-2">
            Main LR Label:
          </label>
          <input
            type="text"
            value={mainLRConfig.label}
            onChange={(e) => {
              const newConfig = { label: e.target.value };
              setMainLRConfig(newConfig);
              SettingsService.updateMainLR(newConfig);
            }}
            className="w-full px-3 py-2 bg-raise border border-rule rounded text-ink text-sm"
            placeholder="e.g., PGM"
          />
        </div>

        {/* Enable Bus Meter */}
        <div className="pt-3 border-t border-rule">
          <label className="flex items-center gap-2 text-sm text-ink-2 mb-3">
            <input
              type="checkbox"
              checked={busMeterConfig.enabled}
              onChange={(e) => {
                const newConfig = { ...busMeterConfig, enabled: e.target.checked };
                setBusMeterConfig(newConfig);
                SettingsService.updateBusMeter(newConfig);
              }}
              className="w-4 h-4"
            />
            Enable Bus Meter
          </label>

          {busMeterConfig.enabled && (
            <div className="space-y-3 pl-6">
              {/* Bus Number */}
              <div>
                <label className="block text-sm text-ink-2 mb-2">
                  Bus Number (1-6):
                </label>
                <select
                  value={busMeterConfig.busNumber}
                  onChange={(e) => {
                    const newConfig = { ...busMeterConfig, busNumber: parseInt(e.target.value) };
                    setBusMeterConfig(newConfig);
                    SettingsService.updateBusMeter(newConfig);
                  }}
                  className="w-full px-3 py-2 bg-raise border border-rule rounded text-ink text-sm"
                >
                  {[1, 2, 3, 4, 5, 6].map(num => (
                    <option key={num} value={num}>Bus {num}</option>
                  ))}
                </select>
              </div>

              {/* Bus Label */}
              <div>
                <label className="block text-sm text-ink-2 mb-2">
                  Bus Label:
                </label>
                <input
                  type="text"
                  value={busMeterConfig.label}
                  onChange={(e) => {
                    const newConfig = { ...busMeterConfig, label: e.target.value };
                    setBusMeterConfig(newConfig);
                    SettingsService.updateBusMeter(newConfig);
                  }}
                  className="w-full px-3 py-2 bg-raise border border-rule rounded text-ink text-sm"
                  placeholder="e.g., CRM"
                />
              </div>

              {/* Display as Stereo */}
              <div>
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <input
                    type="checkbox"
                    checked={busMeterConfig.isStereo}
                    onChange={(e) => {
                      const newConfig = { ...busMeterConfig, isStereo: e.target.checked };
                      setBusMeterConfig(newConfig);
                      SettingsService.updateBusMeter(newConfig);
                    }}
                    className="w-4 h-4"
                  />
                  Display as Stereo (L/R)
                </label>
                <p className="text-xs text-muted mt-1 ml-6">
                  Note: Buses are mono, but this will show two identical meters
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      
      <button
        onClick={() => setShowBusSettings(false)}
        className="mt-4 w-full px-3 py-2 bg-raise-2 hover:bg-rule-2 text-ink rounded text-sm"
      >
        Close
      </button>
    </div>
  );

  if (!isConnected) {
    return (
      <Card className="p-8 bg-paper-2 border-rule text-center">
        <div className="text-muted">
          <Activity className="mx-auto mb-4" size={48} />
          <h3 className="text-xl font-semibold mb-2">Mixer Not Connected</h3>
          <p>Connect to your X-Air mixer to see live VU meters.</p>
        </div>
      </Card>
    );
  }

  if (!serviceConnected) {
    return (
      <Card className="p-8 bg-paper-2 border-rule text-center">
        <div className="text-muted">
          <Activity className="mx-auto mb-4 animate-pulse" size={48} />
          <h3 className="text-xl font-semibold mb-2">Connecting to VU Meters</h3>
          <p>Establishing connection to meter bridge service...</p>
        </div>
      </Card>
    );
  }

  const passwordModal = (
    <PasswordUnlockModal
      isOpen={isPasswordModalOpen}
      onUnlock={handlePasswordSubmit}
      onClose={() => setIsPasswordModalOpen(false)}
      allowClose={true}
    />
  );

  // Fullscreen wrapper
  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col gap-6 overflow-hidden bg-paper-3 p-6">
        {/* Silence Alarm - critical for fullscreen broadcasting */}
        <SilenceAlarm />

        <BroadcastBoard
          snapshot={snapshot}
          meterData={meterData}
          firmwareVersion={firmwareVersion}
          large
          nowPlaying={<NowPlayingBar size="large" />}
          onAirControls={
          <button
            onClick={toggleFullscreen}
            className={`rounded-lg border p-2 transition-colors ${snapshot.onAir.openMics.length > 0 ? 'border-on-fill/40 hover:bg-on-fill/15' : 'border-rule bg-paper-2 text-ink hover:bg-raise'}`}
            title="Exit Fullscreen (F11)"
          >
            <Minimize size={20} />
          </button>
          }
        />

        {/* Password unlock modal also rendered in fullscreen so user isn't locked in */}
        {passwordModal}
      </div>
    );
  }

  // Normal view
  return (
    <div className="space-y-4">
      {/* Silence Alarm - appears in fullscreen and normal view */}
      <SilenceAlarm />

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-ink flex items-center gap-3">
            <Activity className="text-muted" size={32} />
            Broadcasting Dashboard
          </h2>
          <p className="text-muted mt-1">Live mics, levels and time for the studio</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              onClick={() => setShowMicSettings(!showMicSettings)}
              className="p-2 bg-paper-2 hover:bg-raise rounded-lg text-ink transition-colors"
              title="Mic Settings"
            >
              <Mic size={20} />
            </button>
            {showMicSettings && renderMicSettings()}
          </div>

          <div className="relative">
            <button
              onClick={() => setShowBusSettings(!showBusSettings)}
              className="p-2 bg-paper-2 hover:bg-raise rounded-lg text-ink transition-colors"
              title="Bus & Main Meter Settings"
            >
              <Settings size={20} />
            </button>
            {showBusSettings && renderBusSettings()}
          </div>

          <button
            onClick={toggleFullscreen}
            className="p-2 bg-paper-2 hover:bg-raise rounded-lg text-ink transition-colors"
            title="Enter Fullscreen (F11)"
          >
            <Maximize size={20} />
          </button>
        </div>
      </div>

      <BroadcastBoard
        snapshot={snapshot}
        meterData={meterData}
        firmwareVersion={firmwareVersion}
        large={false}
        nowPlaying={<NowPlayingBar />}
      />

      {passwordModal}
    </div>
  );
};
