import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { SpeakerMuteConfig as SpeakerConfig, SettingsService, ChannelNameMap } from '@/services/settingsService';
import { VolumeX, Mic, Settings, Info } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';

interface SpeakerMuteConfigProps {
  mixerModel: 'X-Air 16' | 'X-Air 18';
  channelNames?: ChannelNameMap; // NEW: current channel names from mixer
  onSettingsUpdate?: () => void;
}

export const SpeakerMuteConfig: React.FC<SpeakerMuteConfigProps> = ({
  mixerModel,
  channelNames = {},
  onSettingsUpdate
}) => {
  const t = useT();
  const [config, setConfig] = useState<SpeakerConfig>(() =>
    SettingsService.loadSettings().speakerMute
  );
  const { toast } = useToast();

  const maxChannels = mixerModel === 'X-Air 16' ? 12 : 16;

  const handleSave = () => {
    SettingsService.updateSpeakerMute(config);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }

    toast({
      title: t('ui.settingsSaved'),
      description: t('speaker.speakerMuteConfigurationHasBeen'),
    });
  };

  const handleConfigChange = (key: keyof SpeakerConfig, value: boolean | number | number[] | string | string[] | 'bus' | 'muteGroup' | 'none') => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  const handleChannelToggle = (channel: number) => {
    const newChannels = config.triggerChannels.includes(channel)
      ? config.triggerChannels.filter(c => c !== channel)
      : [...config.triggerChannels, channel].sort((a, b) => a - b);
    
    handleConfigChange('triggerChannels', newChannels);

    // If following channel names, update the trigger channel names as well
    if (config.followChannelNames) {
      const newChannelNames = newChannels
        .map(ch => channelNames[ch])
        .filter(name => name); // only keep channels that have names
      handleConfigChange('triggerChannelNames', newChannelNames);
    }
  };

  const handleSelectAllMics = () => {
    // Typical mic channels are 1-4 for most radio setups
    const micChannels = [1, 2, 3, 4];
    handleConfigChange('triggerChannels', micChannels);

    // If following channel names, update the trigger channel names as well
    if (config.followChannelNames) {
      const micChannelNames = micChannels
        .map(ch => channelNames[ch])
        .filter(name => name); // only keep channels that have names
      handleConfigChange('triggerChannelNames', micChannelNames);
    }
  };

  const handleClearAll = () => {
    handleConfigChange('triggerChannels', []);
    
    // Also clear channel names if following names
    if (config.followChannelNames) {
      handleConfigChange('triggerChannelNames', []);
    }
  };

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <VolumeX className="text-bad" size={20} />
          {t('speaker.speakerMuteConfiguration')}
        </CardTitle>
        <CardDescription className="text-ink-2">
          {t('speaker.automaticallyMuteMainSpeakersWhen')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Info Panel */}
        <Card className="bg-info-soft border-info/30">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <Info size={20} className="text-info mt-1 shrink-0" />
              <div className="space-y-2">
                <h4 className="font-medium text-info">{t('speaker.radioSpeakerMute')}</h4>
                <p className="text-sm text-ink-2">
                  {t('speaker.thisFeatureAutomaticallyMutesYour')}
                </p>
                <div className="text-xs text-muted space-y-1">
                  <div><strong>{t('speaker.busMute')}</strong>{' '}{t('speaker.mutesASpecificBusOutput')}</div>
                  <div><strong>{t('speaker.muteGroup')}</strong>{' '}{t('speaker.activatesAMuteGroupThat')}</div>
                  <div><strong>{t('speaker.none')}</strong>{' '}{t('speaker.showsTalkingIndicatorOnlyNo')}</div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Enable/Disable */}
        <div className="flex items-center space-x-2">
          <Switch
            checked={config.enabled}
            onCheckedChange={(checked) => handleConfigChange('enabled', checked)}
          />
          <Label className="text-ink">{t('speaker.enableSpeakerMute')}</Label>
        </div>

        {config.enabled && (
          <>
            {/* Trigger Channels */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-ink">{t('speaker.triggerChannelsMicrophones')}</Label>
                <div className="flex gap-2">
                  <Button
                    onClick={handleSelectAllMics}
                    size="sm"
                    variant="outline"
                    className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
                  >
                    <Mic size={14} className="mr-1" />
                    {t('speaker.selectMics14')}
                  </Button>
                  {config.triggerChannels.length > 0 && (
                    <Button
                      onClick={handleClearAll}
                      size="sm"
                      variant="outline"
                      className="border-bad/50 text-bad hover:bg-bad-soft"
                    >
                      {t('speaker.clearAll')}
                    </Button>
                  )}
                </div>
              </div>

              {/* Channel Name Following Option */}
              <div className="space-y-2">
                <div className="flex items-center space-x-2">
                  <Switch
                    checked={config.followChannelNames || false}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        // When enabling, capture current channel names for selected channels
                        const selectedChannelNames = config.triggerChannels
                          .map(ch => channelNames[ch])
                          .filter(name => name); // only keep channels that have names
                        handleConfigChange('followChannelNames', true);
                        handleConfigChange('triggerChannelNames', selectedChannelNames);
                      } else {
                        handleConfigChange('followChannelNames', false);
                        handleConfigChange('triggerChannelNames', []);
                      }
                    }}
                  />
                  <Label className="text-ink">{t('speaker.followChannelNamesInsteadOf')}</Label>
                </div>
                
                {config.followChannelNames && (
                  <div className="ml-6 p-3 bg-raise rounded border border-rule">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-ink-2">{t('speaker.followingChannelNames')}</span>
                      <span className="font-medium text-ink">
                        {config.triggerChannelNames?.length ? 
                          config.triggerChannelNames.join(', ') : 
                          t('speaker.noNamedChannelsSelected')
                        }
                      </span>
                    </div>
                    <p className="text-xs text-muted mt-1">
                      {t('speaker.speakerMuteWillAutomaticallyFind')}
                    </p>
                  </div>
                )}
                
                {!config.followChannelNames && (
                  <p className="text-xs text-muted">
                    {t('speaker.triggerChannelsWillUseThe')}
                  </p>
                )}
              </div>
              
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: maxChannels }, (_, i) => {
                  const channel = i + 1;
                  const isSelected = config.triggerChannels.includes(channel);
                  const channelName = channelNames[channel];
                  return (
                    <button
                      key={channel}
                      onClick={() => handleChannelToggle(channel)}
                      className={`p-3 text-sm rounded border transition-colors ${
                        isSelected
                          ? 'bg-bad border-bad text-on-fill'
                          : 'bg-raise border-rule text-ink-2 hover:bg-raise-2'
                      }`}
                    >
                      {t('speaker.ch', { channel })}
                      {channelName && (
                        <div className="text-xs opacity-75 truncate">
                          {channelName}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              
              {config.triggerChannels.length > 0 && (
                <div className="text-sm text-muted">
                  {config.followChannelNames ? (
                    <div className="space-y-1">
                      <div>{t('speaker.channelPositions', { value: config.triggerChannels.join(', ') })}</div>
                      <div>{t('speaker.followingNames')}{' '}{config.triggerChannelNames?.join(', ') || t('speaker.noneNamed')}</div>
                    </div>
                  ) : (
                    <div>{t('speaker.selectedChannels', { value: config.triggerChannels.join(', ') })}</div>
                  )}
                </div>
              )}
            </div>

            {/* Threshold */}
            <div className="space-y-2">
              <Label className="text-ink">{t('speaker.triggerThreshold')}</Label>
              <Input
                type="number"
                min="1"
                max="100"
                value={config.threshold}
                onChange={(e) => handleConfigChange('threshold', parseInt(e.target.value) || 10)}
                className="bg-raise border-rule text-ink"
              />
              <p className="text-xs text-muted">
                {t('speaker.speakersWillBeMutedWhen')}
              </p>
            </div>

            {/* Mute Type */}
            <div className="space-y-2">
              <Label className="text-ink">{t('speaker.muteMethod')}</Label>
              <Select
                value={config.muteType}
                onValueChange={(value: 'bus' | 'muteGroup' | 'none') => handleConfigChange('muteType', value)}
              >
                <SelectTrigger className="bg-raise border-rule text-ink">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-raise border-rule">
                  <SelectItem value="bus" className="text-ink hover:bg-raise-2">
                    {t('speaker.busMuteRecommended')}
                  </SelectItem>
                  <SelectItem value="muteGroup" className="text-ink hover:bg-raise-2">
                    {t('speaker.muteGroup2')}
                  </SelectItem>
                  <SelectItem value="none" className="text-ink hover:bg-raise-2">
                    {t('speaker.noneIndicatorOnly')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Bus/Mute Group Number */}
            {config.muteType !== 'none' && (
            <div className="space-y-2">
              <Label className="text-ink">
                {config.muteType === 'bus' ? t('speaker.busNumber') : t('speaker.muteGroupNumber')}
              </Label>
              <Select
                value={(config.muteType === 'bus' ? config.busNumber : config.muteGroupNumber)?.toString() || '1'}
                onValueChange={(value) => {
                  const num = parseInt(value);
                  if (config.muteType === 'bus') {
                    handleConfigChange('busNumber', num);
                  } else {
                    handleConfigChange('muteGroupNumber', num);
                  }
                }}
              >
                <SelectTrigger className="bg-raise border-rule text-ink">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-raise border-rule">
                  {Array.from({ length: 6 }, (_, i) => i + 1).map(num => (
                    <SelectItem key={num} value={num.toString()} className="text-ink hover:bg-raise-2">
                      {config.muteType === 'bus' ? t('speaker.bus', { num }) : t('speaker.muteGroup3', { num })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted">
                {config.muteType === 'bus' 
                  ? t('speaker.selectWhichBusOutputTo')
                  : t('speaker.selectWhichMuteGroupTo')
                }
              </p>
            </div>
            )}

            {/* Description */}
            <div className="space-y-2">
              <Label className="text-ink">{t('ui.description')}</Label>
              <Textarea
                value={config.description}
                onChange={(e) => handleConfigChange('description', e.target.value)}
                placeholder={t('speaker.eGMuteMainSpeakers')}
                rows={2}
                className="bg-raise border-rule text-ink"
              />
            </div>

            {/* OSC Command Preview */}
            <Card className="bg-paper-3 border-rule">
              <CardContent className="p-4">
                <div className="space-y-2">
                  <Label className="text-ink-2 font-medium">{t('speaker.oscCommandPreview')}</Label>
                  <div className="text-xs font-mono text-muted bg-paper-2 p-2 rounded">
                    {config.muteType === 'none'
                      ? t('speaker.noOscCommandIndicatorOnly')
                      : config.muteType === 'bus' 
                        ? `/bus/${config.busNumber || 1}/mix/on 0` 
                        : `/config/mute/${config.muteGroupNumber || 1} 1`
                    }
                  </div>
                  <p className="text-xs text-muted">
                    {config.muteType === 'none'
                      ? t('speaker.talkingIndicatorWillStillBe')
                      : t('speaker.thisCommandWillBeSent')
                    }
                  </p>
                </div>
              </CardContent>
            </Card>

            <Button onClick={handleSave} className="w-full bg-bad hover:bg-bad/85">
              <Settings size={16} className="mr-2" />
              {t('speaker.saveSpeakerMuteConfiguration')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};
