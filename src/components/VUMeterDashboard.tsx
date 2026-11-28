import React, { useState, useEffect, useCallback } from 'react';
import { isPasswordProtectionEnabled, verifyPassword } from '@/services/passwordService';
import { Card } from '@/components/ui/card';
import { VUMeter } from '@/components/VUMeter';
import { AnalogClock } from '@/components/AnalogClock';
import { OnAirBar } from '@/components/OnAirBar';
import { DashboardStatusBar } from '@/components/DashboardStatusBar';
import { NowPlayingBar } from '@/components/NowPlayingBar';
import { sceneService, Scene } from '@/services/sceneService';
import { ChannelStatus, channelLabelClass, channelStatus } from '@/lib/broadcastStatus';
import { PasswordUnlockModal } from '@/components/PasswordUnlockModal';
import { SilenceAlarm } from '@/components/SilenceAlarm';
import { vuMeterService, VUMeterData } from '@/services/vuMeterService';
import { silenceDetectionService } from '@/services/silenceDetectionService';
import { faderMappingService } from '@/services/faderMappingService';
import { SettingsService, BusMeterConfig, MainLRConfig } from '@/services/settingsService';
import { formatTime, getTimeSettings, TimeSettings } from '@/lib/utils';
import { Activity, Maximize, Minimize, Mic, Settings } from 'lucide-react';

type DisplayChannel = {
  level: number;
  channel: number;
  label: string;
  isStereo: boolean;
  levelR?: number;
  labelR?: string;
  status?: ChannelStatus;
};

/** A dashboard card whose body stretches, so 'fill' meters can use the full height. */
const MeterCard: React.FC<{ title: string; icon: React.ReactNode; large: boolean; className?: string; children: React.ReactNode }> = ({
  title, icon, large, className = '', children,
}) => (
  <Card className={`flex min-h-0 min-w-0 flex-col overflow-hidden border-rule bg-paper-2 ${large ? 'p-6' : 'p-5'} ${className}`}>
    <h3 className={`mb-3 flex items-center gap-2 font-semibold text-ink ${large ? 'text-2xl' : 'text-lg'}`}>
      {icon}
      {title}
    </h3>
    <div className="min-h-0 flex-1">{children}</div>
  </Card>
);

interface VUMeterDashboardProps {
  isConnected?: boolean;
  endUserMode?: boolean;
}

export const VUMeterDashboard: React.FC<VUMeterDashboardProps> = ({ isConnected = false, endUserMode = false }) => {
  const [meterData, setMeterData] = useState<VUMeterData | null>(null);
  const [serviceConnected, setServiceConnected] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [micChannels, setMicChannels] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('vuMeter_micChannels') ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      console.warn('Error parsing saved mic channels:', error);
      return [];
    }
  });
  const [showMicSettings, setShowMicSettings] = useState(false);
  const [showBusSettings, setShowBusSettings] = useState(false);
  const [firmwareVersion, setFirmwareVersion] = useState<string | null>(null);
  const [_isLocked, setIsLocked] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [passwordProtectionEnabled, setPasswordProtectionEnabled] = useState(false);
  const [timeSettings, setTimeSettings] = useState<TimeSettings>(getTimeSettings);
  const isElectron = typeof window !== 'undefined' && window.electronAPI;
  const [speakerMuteConfig, setSpeakerMuteConfig] = useState<{ enabled: boolean; isMuted: boolean; triggerChannels: number[] }>({
    enabled: false,
    isMuted: false,
    triggerChannels: []
  });
  const [busMeterConfig, setBusMeterConfig] = useState<BusMeterConfig>({
    enabled: false,
    busNumber: 1,
    label: 'CRM',
    isStereo: true
  });
  const [mainLRConfig, setMainLRConfig] = useState<MainLRConfig>({
    label: 'PGM'
  });
  const [micThreshold, setMicThreshold] = useState(() => SettingsService.loadSettings().speakerMute.threshold ?? 10);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [currentSceneId, setCurrentSceneId] = useState<number | null>(() => sceneService.getCurrentSceneId());
  const [silenceAlarmActive, setSilenceAlarmActive] = useState(false);
  const [showStereoFaderMappings, setShowStereoFaderMappings] = useState<boolean>(() => {
    const saved = localStorage.getItem('vuMeter_showStereoFaderMappings');
    return saved ? JSON.parse(saved) : false;
  });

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
      setMicThreshold(appSettings.speakerMute.threshold ?? 10);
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
    const unsubscribeScenes = sceneService.onScenesUpdate(setScenes);
    const unsubscribeCurrent = sceneService.onCurrentSceneChange(setCurrentSceneId);
    const unsubscribeSilence = silenceDetectionService.onAlarmChange(alarm => setSilenceAlarmActive(alarm.isActive));
    return () => {
      unsubscribeScenes();
      unsubscribeCurrent();
      unsubscribeSilence();
    };
  }, []);

  // Load time settings
  useEffect(() => {
    // Listen for storage changes to update time settings in real-time
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'timeSettings') {
        const newTimeSettings = getTimeSettings();
        setTimeSettings(newTimeSettings);
      }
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

  // Load speaker mute status from fader mapping service
  useEffect(() => {
    const checkSpeakerMuteStatus = () => {
      const status = faderMappingService.getSpeakerMuteStatus();
      setSpeakerMuteConfig(status);
    };

    // Check initial status
    checkSpeakerMuteStatus();

    // Check periodically for updates
    const interval = setInterval(checkSpeakerMuteStatus, 100); // Check more frequently for real-time updates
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
    localStorage.setItem('vuMeter_micChannels', JSON.stringify(channels));
  };

  // Handle mic channel toggle
  const toggleMicChannel = (channel: number) => {
    const newChannels = micChannels.includes(channel)
      ? micChannels.filter(c => c !== channel)
      : [...micChannels, channel].sort((a, b) => a - b);
    
    updateMicChannels(newChannels);
  };

  // Get meter labels based on typical X-Air usage
  const getMeterLabel = (index: number) => {
    const mapping = faderMappingService.getMappingForChannel(index + 1);
    if (mapping) {
      return mapping.description || `CH ${index + 1}`;
    }
    if (index < 16) return `CH ${index + 1}`;
    if (index === 36) return 'MAIN L';
    if (index === 37) return 'MAIN R';
    if (index < 18) return `AUX ${index - 15}`;
    if (index < 20) return `FX ${index - 17}`;
    return `OUT ${index - 19}`;
  };

  // Get channels based on fader mappings
  const getDisplayChannels = (): DisplayChannel[] => {
    const mappings = faderMappingService.getAllMappings();
    
    if (mappings.length === 0) {
      // Fallback to first 4 channels if no mappings
      return meterData?.channels.slice(0, 4).map((level, index) => ({
        level,
        channel: index,
        label: getMeterLabel(index),
        isStereo: false
      })) || [];
    }

    // Build display array considering stereo mappings
    const displayArray: DisplayChannel[] = [];
    
    for (let i = 0; i < Math.min(4, mappings.length); i++) {
      const mapping = mappings[i];
      const mappedChannel = faderMappingService.getMappingChannelByName(mapping);
      const status = channelStatus(faderMappingService.getFaderState(mappedChannel), mapping.threshold);
      
      if (showStereoFaderMappings && mapping.isStereo) {
        // Show as stereo meter (L/R)
        displayArray.push({
          level: meterData?.channels[mapping.channel - 1] || -90,
          levelR: meterData?.channels[mapping.channel] || -90, // Next channel
          channel: mapping.channel - 1,
          label: getMeterLabel(mapping.channel - 1),
          labelR: getMeterLabel(mapping.channel),
          isStereo: true,
          status
        });
      } else {
        // Show as mono meter
        displayArray.push({
          level: meterData?.channels[mapping.channel - 1] || -90,
          channel: mapping.channel - 1,
          label: getMeterLabel(mapping.channel - 1),
          isStereo: false,
          status
        });
      }
    }
    
    return displayArray;
  };

  const displayChannels = getDisplayChannels();
  const mainLR = meterData ? [meterData.channels[36] || -90, meterData.channels[37] || -90] : [-90, -90];

  // Get bus meters (buses are mono, but we can show them as stereo if configured)
  const busMeters = meterData && busMeterConfig.enabled && meterData.buses 
    ? (busMeterConfig.isStereo 
        ? [meterData.buses[busMeterConfig.busNumber - 1] || -90, meterData.buses[busMeterConfig.busNumber - 1] || -90] // Show same level for L/R
        : [meterData.buses[busMeterConfig.busNumber - 1] || -90])
    : [];

  // Get mic levels for all selected channels
  const micLevels = micChannels.map(channel => {
    // Try to get the actual channel name from settings
    const channelName = SettingsService.getChannelName(channel);
    return {
      channel,
      level: meterData?.channels[channel - 1] || -90,
      label: channelName || `Mic ${channel}`,
      status: channelStatus(faderMappingService.getFaderState(channel), micThreshold)
    };
  });

  // On air: dashboard mics plus the speaker-mute trigger channels, open = fader up and unmuted
  const onAirChannels = Array.from(new Set([...micChannels, ...speakerMuteConfig.triggerChannels])).sort((a, b) => a - b);
  const openMics = onAirChannels
    .filter(channel => channelStatus(faderMappingService.getFaderState(channel), micThreshold) === 'open')
    .map(channel => SettingsService.getChannelName(channel) || `Mic ${channel}`);

  const currentScene = currentSceneId !== null ? scenes.find(scene => scene.id === currentSceneId) : undefined;
  const sceneLabel = currentSceneId !== null ? `${currentSceneId + 1}${currentScene?.name ? ` · ${currentScene.name}` : ''}` : null;
  const technicalDetails: Array<[string, string]> = [
    ['Firmware', firmwareVersion ?? '…'],
    ['Fader mappings', String(faderMappingService.getAllMappings().length)],
    ['Mic channels', micChannels.length > 0 ? micChannels.join(', ') : 'none'],
    ['Channels monitored', String(meterData?.channels.length || 0)],
    ['Last meter update', meterData ? formatTime(new Date(meterData.timestamp), timeSettings.use24Hour) : '—'],
  ];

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
                localStorage.setItem('vuMeter_showStereoFaderMappings', JSON.stringify(newValue));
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

  // One layout for both views; fullscreen only scales it up
  const renderOnAirBar = (large: boolean, controls?: React.ReactNode) => (
    <OnAirBar
      openMics={openMics}
      configured={onAirChannels.length > 0}
      speakersMuted={speakerMuteConfig.enabled ? speakerMuteConfig.isMuted : undefined}
      size={large ? 'large' : 'normal'}
    >
      {controls}
    </OnAirBar>
  );

  const renderStatusBar = (large: boolean) => (
    <DashboardStatusBar
      mixerConnected={isConnected && serviceConnected}
      sceneName={sceneLabel}
      silence={{ enabled: silenceDetectionService.getConfig().enabled, active: silenceAlarmActive }}
      technical={technicalDetails}
      size={large ? 'large' : 'normal'}
    />
  );

  const renderMeterGrid = (large: boolean) => {
    // PGM gets the most room: it is what goes on air
    const columns = [
      'minmax(0,1fr)',
      ...(micChannels.length > 0 ? ['minmax(0,1fr)'] : []),
      'minmax(15rem,0.85fr)',
      'minmax(0,1.3fr)',
      ...(busMeterConfig.enabled ? ['minmax(0,1fr)'] : []),
    ].join(' ');
    const cardHeight = large ? '' : 'h-[26rem] xl:h-auto';
    // Spread mics evenly over at most two rows of four (5 → 3 + 2, not 4 + 1)
    const shownMics = micLevels.slice(0, 8);
    const perRow = Math.ceil(shownMics.length / Math.ceil(shownMics.length / 4));
    const micRows = [shownMics.slice(0, perRow), shownMics.slice(perRow)].filter(row => row.length > 0);
    const hasMappings = faderMappingService.getAllMappings().length > 0;

    return (
      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-(--dashboard-columns) ${large ? 'min-h-0 flex-1 gap-6' : 'xl:h-[34rem]'}`}
        style={{ '--dashboard-columns': columns } as React.CSSProperties}
      >
        <MeterCard
          title={hasMappings ? 'Mapped Channels' : 'Input Channels'}
          icon={<Activity size={large ? 24 : 20} />}
          large={large}
          className={cardHeight}
        >
          <div className={`h-full ${displayChannels.length >= 3 ? 'grid grid-cols-2 grid-rows-2 gap-x-3 gap-y-4' : 'flex justify-around'}`}>
            {displayChannels.map((channel, index) => (
              channel.isStereo ? (
                <div key={`input-stereo-${index}`} className="flex h-full min-h-0 min-w-0 flex-col items-center">
                  <span
                    className={`mb-1 max-w-full truncate rounded px-1.5 py-0.5 text-xs font-mono font-semibold ${channelLabelClass(channel.status, 'player') || 'text-ink-2'}`}
                    title={channel.label}
                  >
                    {channel.label}
                  </span>
                  <div className="flex min-h-0 flex-1 gap-1">
                    <VUMeter level={channel.level} label="L" height="fill" muted={channel.status === 'muted'} />
                    <VUMeter level={channel.levelR || -90} label="R" height="fill" showScale={false} muted={channel.status === 'muted'} />
                  </div>
                </div>
              ) : (
                <VUMeter
                  key={`input-${index}`}
                  level={channel.level}
                  label={channel.label}
                  height="fill"
                  status={channel.status}
                  tone="player"
                />
              )
            ))}
          </div>
        </MeterCard>

        {micChannels.length > 0 && (
          <MeterCard
            title={`Microphones (${micChannels.length})`}
            icon={<Mic size={large ? 24 : 20} />}
            large={large}
            className={cardHeight}
          >
            <div className="flex h-full flex-col gap-4">
              {micRows.map((row, rowIndex) => (
                <div key={rowIndex} className="flex min-h-0 min-w-0 flex-1 justify-around gap-1">
                  {row.map((mic, index) => (
                    <VUMeter
                      key={`mic-${mic.channel}`}
                      level={mic.level}
                      label={mic.label}
                      height="fill"
                      showScale={index === 0}
                      status={mic.status}
                      tone="mic"
                    />
                  ))}
                </div>
              ))}
              {micLevels.length > 8 && (
                <div className="text-center text-xs text-muted">+{micLevels.length - 8} more channels</div>
              )}
            </div>
          </MeterCard>
        )}

        <Card className={`flex items-center justify-center border-rule bg-paper-2 ${large ? 'p-6' : 'p-5'}`}>
          <div className={`w-full ${large ? 'scale-125' : ''}`}>
            <AnalogClock />
          </div>
        </Card>

        <MeterCard
          title={`${mainLRConfig.label} Output`}
          icon={<Activity size={large ? 24 : 20} />}
          large={large}
          className={cardHeight}
        >
          <div className="flex h-full justify-center gap-8">
            {mainLR.map((level, index) => (
              <VUMeter
                key={`main-${index}`}
                level={level}
                label={index === 0 ? 'L' : 'R'}
                height="fill"
                width="wide"
                showScale={index === 0}
              />
            ))}
          </div>
        </MeterCard>

        {busMeterConfig.enabled && (
          <MeterCard
            title={`${busMeterConfig.label} Output`}
            icon={<Activity size={large ? 24 : 20} />}
            large={large}
            className={cardHeight}
          >
            <div className="flex h-full justify-center gap-6">
              {busMeters.map((level, index) => (
                <VUMeter
                  key={`bus-${index}`}
                  level={level}
                  label={busMeterConfig.isStereo ? (index === 0 ? 'L' : 'R') : busMeterConfig.label}
                  height="fill"
                  showScale={index === 0}
                />
              ))}
            </div>
          </MeterCard>
        )}
      </div>
    );
  };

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

        {renderOnAirBar(true, (
          <button
            onClick={toggleFullscreen}
            className={`rounded-lg border p-2 transition-colors ${openMics.length > 0 ? 'border-on-fill/40 hover:bg-on-fill/15' : 'border-rule bg-paper-2 text-ink hover:bg-raise'}`}
            title="Exit Fullscreen (F11)"
          >
            <Minimize size={20} />
          </button>
        ))}

        <NowPlayingBar size="large" />
        {renderMeterGrid(true)}
        {renderStatusBar(true)}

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

      {renderOnAirBar(false)}
      <NowPlayingBar />
      {renderMeterGrid(false)}
      {renderStatusBar(false)}

      {passwordModal}
    </div>
  );
};
