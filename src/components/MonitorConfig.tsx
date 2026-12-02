import React, { useState, useEffect } from 'react';
import { bridgeClient } from '@/services/bridgeClient';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Headphones, Volume2, VolumeX, Speaker } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useT } from '@/i18n/useT';

interface MonitorConfigProps {
  isConnected: boolean;
}

interface MonitorSettings {
  source: number; // 0-14: OFF, LR, LRPFL, LRAFL, AUX, U1718, Bus1-6, Bus12, Bus34, Bus56
  level: number; // 0-1 normalized
  mute: boolean;
  mono: boolean;
  dim: boolean;
  dimAttenuation: number; // -40 to 0 dB
  channelMode: number; // 0=PFL, 1=AFL
  busMode: number; // 0=PFL, 1=AFL
}

const MONITOR_SOURCES = [
  { value: 0, label: 'OFF' },
  { value: 1, label: 'Main LR' },
  { value: 2, label: 'LR + PFL' },
  { value: 3, label: 'LR + AFL' },
  { value: 4, label: 'AUX' },
  { value: 5, label: 'USB 17/18' },
  { value: 6, label: 'Bus 1' },
  { value: 7, label: 'Bus 2' },
  { value: 8, label: 'Bus 3' },
  { value: 9, label: 'Bus 4' },
  { value: 10, label: 'Bus 5' },
  { value: 11, label: 'Bus 6' },
  { value: 12, label: 'Bus 1+2' },
  { value: 13, label: 'Bus 3+4' },
  { value: 14, label: 'Bus 5+6' },
];

export const MonitorConfig: React.FC<MonitorConfigProps> = ({ isConnected }) => {
  const t = useT();
  const [wsConnected, setWsConnected] = useState(false);
  const [settings, setSettings] = useState<MonitorSettings>({
    source: 1, // Default to Main LR
    level: 0.75,
    mute: false,
    mono: false,
    dim: false,
    dimAttenuation: -20,
    channelMode: 0, // PFL
    busMode: 1, // AFL
  });
  const { toast } = useToast();


  // Request current settings from mixer
  const requestCurrentSettings = () => {
    if (!bridgeClient.isOpen) return;

    // Request all monitor settings
    const commands = [
      '/config/solo/source',
      '/config/solo/level',
      '/config/solo/mute',
      '/config/solo/mono',
      '/config/solo/dim',
      '/config/solo/dimatt',
      '/config/solo/chmode',
      '/config/solo/busmode',
    ];

    commands.forEach((cmd) => {
      bridgeClient.send({ type: 'osc', address: cmd, args: [] });
    });
  };

  // Handle mixer responses
  const handleMixerResponse = (data: { type: string; address?: string; args?: unknown[] }) => {
    if (!data.address || !data.args || data.args.length === 0) return;

    const value = (data.args[0] as { value: number | string }).value;

    switch (data.address) {
      case '/config/solo/source':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, source: value }));
        }
        break;
      case '/config/solo/level':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, level: value }));
        }
        break;
      case '/config/solo/mute':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, mute: value === 1 }));
        }
        break;
      case '/config/solo/mono':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, mono: value === 1 }));
        }
        break;
      case '/config/solo/dim':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, dim: value === 1 }));
        }
        break;
      case '/config/solo/dimatt':
        if (typeof value === 'number') {
          // Convert normalized (0-1) to dB (-40 to 0)
          const dimDb = value * 40 - 40;
          setSettings((prev) => ({ ...prev, dimAttenuation: dimDb }));
        }
        break;
      case '/config/solo/chmode':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, channelMode: value }));
        }
        break;
      case '/config/solo/busmode':
        if (typeof value === 'number') {
          setSettings((prev) => ({ ...prev, busMode: value }));
        }
        break;
    }
  };

  // Listen on the shared bridge connection; re-request settings after every (re)connect
  useEffect(() => {
    const stopMessages = bridgeClient.subscribe(handleMixerResponse);
    const stopStatus = bridgeClient.onStatus(setWsConnected);
    const stopOpen = bridgeClient.onOpen(requestCurrentSettings);
    bridgeClient.start();
    return () => {
      stopMessages();
      stopStatus();
      stopOpen();
    };
  }, []);

  // Send OSC command to mixer
  const sendOSC = (address: string, args: { type: string; value: number }[]) => {
    if (!bridgeClient.send({ type: 'osc', address, args })) {
      console.warn('Cannot send to mixer: bridge not connected');
    }
  };

  // Update monitor source
  const setMonitorSource = (source: number) => {
    sendOSC('/config/solo/source', [{ type: 'i', value: source }]);
    setSettings((prev) => ({ ...prev, source }));
    
    const sourceName = MONITOR_SOURCES.find((s) => s.value === source)?.label || t('monitor.unknown');
    toast({
      title: t('monitor.monitorSourceChanged'),
      description: t('monitor.nowMonitoring', { sourceName }),
    });
  };

  // Update monitor level
  const setMonitorLevel = (level: number) => {
    sendOSC('/config/solo/level', [{ type: 'f', value: level }]);
    setSettings((prev) => ({ ...prev, level }));
  };

  // Toggle monitor mute
  const toggleMute = () => {
    const newMute = !settings.mute;
    sendOSC('/config/solo/mute', [{ type: 'i', value: newMute ? 1 : 0 }]);
    setSettings((prev) => ({ ...prev, mute: newMute }));
  };

  // Toggle monitor mono
  const toggleMono = () => {
    const newMono = !settings.mono;
    sendOSC('/config/solo/mono', [{ type: 'i', value: newMono ? 1 : 0 }]);
    setSettings((prev) => ({ ...prev, mono: newMono }));
  };

  // Toggle dim
  const toggleDim = () => {
    const newDim = !settings.dim;
    sendOSC('/config/solo/dim', [{ type: 'i', value: newDim ? 1 : 0 }]);
    setSettings((prev) => ({ ...prev, dim: newDim }));
  };

  // Set dim attenuation
  const setDimAttenuation = (dimDb: number) => {
    const normalized = (dimDb + 40) / 40;
    sendOSC('/config/solo/dimatt', [{ type: 'f', value: normalized }]);
    setSettings((prev) => ({ ...prev, dimAttenuation: dimDb }));
  };

  // Set channel mode (PFL/AFL)
  const setChannelMode = (mode: number) => {
    sendOSC('/config/solo/chmode', [{ type: 'i', value: mode }]);
    setSettings((prev) => ({ ...prev, channelMode: mode }));
  };

  // Set bus mode (PFL/AFL)
  const setBusMode = (mode: number) => {
    sendOSC('/config/solo/busmode', [{ type: 'i', value: mode }]);
    setSettings((prev) => ({ ...prev, busMode: mode }));
  };

  // Convert level to dB for display
  const levelToDb = (level: number): number => {
    if (level === 0) return -Infinity;
    return Math.round(20 * Math.log10(level));
  };

  if (!isConnected) {
    return (
      <Card className="p-8 bg-paper-2 border-rule text-center">
        <div className="text-muted">
          <Headphones className="mx-auto mb-4" size={48} />
          <h3 className="text-xl font-semibold mb-2">{t('ui.mixerNotConnected')}</h3>
          <p>{t('monitor.connectToYourXAir')}</p>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Headphones size={20} className="text-muted" />
          <h3 className="text-lg font-semibold text-ink">{t('monitor.monitorHeadphoneOutput')}</h3>
        </div>

        <Badge variant={wsConnected ? 'default' : 'destructive'} className="gap-1">
          <div className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-ok' : 'bg-bad'}`} />
          {wsConnected ? t('ui.connected') : t('ui.disconnected')}
        </Badge>
      </div>

      {/* Main Controls */}
      <Card className="p-6 bg-paper-2 border-rule">
        <div className="space-y-6">
          {/* Source Selection */}
          <div>
            <Label className="text-ink-2 mb-3 block text-base font-semibold">
              {t('monitor.monitorSource')}
            </Label>
            <Select
              value={String(settings.source)}
              onValueChange={(val) => setMonitorSource(parseInt(val))}
            >
              <SelectTrigger className="bg-raise border-rule text-ink h-12">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-raise border-rule">
                {MONITOR_SOURCES.map((source) => (
                  <SelectItem key={source.value} value={String(source.value)} className="text-ink">
                    {source.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted mt-2">
              {t('monitor.selectWhatYouWantTo')}
            </p>
          </div>

          {/* Volume Control */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <Label className="text-ink-2 text-base font-semibold">
                {t('monitor.monitorLevel')}
              </Label>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-ink-2">
                  {levelToDb(settings.level) === -Infinity ? '-∞' : `${levelToDb(settings.level)} dB`}
                </Badge>
                <Button
                  size="sm"
                  onClick={toggleMute}
                  variant={settings.mute ? 'destructive' : 'outline'}
                  className="gap-2"
                >
                  {settings.mute ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  {settings.mute ? t('monitor.muted') : t('monitor.on')}
                </Button>
              </div>
            </div>
            <Slider
              value={[settings.level]}
              onValueChange={([val]) => setSettings((prev) => ({ ...prev, level: val }))}
              onValueCommit={([val]) => setMonitorLevel(val)}
              min={0}
              max={1}
              step={0.01}
              className="flex-1"
            />
            <div className="flex justify-between text-xs text-muted mt-1">
              <span>-∞</span>
              <span>+10 dB</span>
            </div>
          </div>

          {/* Quick Controls */}
          <div className="grid grid-cols-2 gap-3">
            <Button
              onClick={toggleMono}
              variant="outline"
              className={
                settings.mono
                  ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                  : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
              }
            >
              <Speaker size={16} className="mr-2" />
              Mono
            </Button>

            <Button
              onClick={toggleDim}
              variant="outline"
              className={
                settings.dim
                  ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                  : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
              }
            >
              <Volume2 size={16} className="mr-2" />
              Dim
            </Button>
          </div>

          {/* Dim Attenuation (when dim is enabled) */}
          {settings.dim && (
            <div className="bg-raise p-4 rounded-lg border border-rule">
              <Label className="text-ink-2 mb-2 block">
                {t('monitor.dimAttenuationDb', { value: settings.dimAttenuation.toFixed(1) })}
              </Label>
              <Slider
                value={[settings.dimAttenuation]}
                onValueChange={([val]) =>
                  setSettings((prev) => ({ ...prev, dimAttenuation: val }))
                }
                onValueCommit={([val]) => setDimAttenuation(val)}
                min={-40}
                max={0}
                step={0.5}
              />
              <div className="flex justify-between text-xs text-muted mt-1">
                <span>-40 dB</span>
                <span>0 dB</span>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Advanced Settings */}
      <Card className="p-6 bg-paper-2 border-rule">
        <h4 className="text-ink font-semibold mb-4">{t('monitor.soloMonitorTapPoints')}</h4>
        <div className="space-y-4">
          {/* Channel Solo Mode */}
          <div>
            <Label className="text-ink-2 mb-2 block">{t('monitor.channelSoloMode')}</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                onClick={() => setChannelMode(0)}
                variant="outline"
                className={
                  settings.channelMode === 0
                    ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                    : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                }
              >
                {t('monitor.pflPreFader')}
              </Button>
              <Button
                onClick={() => setChannelMode(1)}
                variant="outline"
                className={
                  settings.channelMode === 1
                    ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                    : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                }
              >
                {t('monitor.aflAfterFader')}
              </Button>
            </div>
            <p className="text-xs text-muted mt-1">
              {settings.channelMode === 0
                ? t('monitor.pflMonitorBeforeFaderMute')
                : t('monitor.aflMonitorAfterFaderMute')}
            </p>
          </div>

          {/* Bus Solo Mode */}
          <div>
            <Label className="text-ink-2 mb-2 block">{t('monitor.busSoloMode')}</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                onClick={() => setBusMode(0)}
                variant="outline"
                className={
                  settings.busMode === 0
                    ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                    : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                }
              >
                {t('monitor.pflPreFader')}
              </Button>
              <Button
                onClick={() => setBusMode(1)}
                variant="outline"
                className={
                  settings.busMode === 1
                    ? 'bg-raise-2 border-rule-2 text-ink hover:bg-rule-2'
                    : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                }
              >
                {t('monitor.aflAfterFader')}
              </Button>
            </div>
            <p className="text-xs text-muted mt-1">
              {settings.busMode === 0
                ? t('monitor.pflMonitorBusBeforeFader')
                : t('monitor.aflMonitorBusAfterFader')}
            </p>
          </div>
        </div>
      </Card>

      {/* Info Panel */}
      <div className="text-xs text-muted bg-paper-2 p-3 rounded border border-rule">
        <p className="font-medium mb-1 text-ink-2">{t('monitor.monitorOutputTips')}</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>{t('monitor.useMainLrToMonitor')}</li>
          <li>{t('monitor.useLrPflToHear')}</li>
          <li>{t('monitor.busMonitoringIsUsefulFor')}</li>
          <li>{t('monitor.dimTemporarilyReducesVolumeWithout')}</li>
          <li>{t('monitor.pflIsGreatForCueing')}</li>
        </ul>
      </div>
    </div>
  );
};
