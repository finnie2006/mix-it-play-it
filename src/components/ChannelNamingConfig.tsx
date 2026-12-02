import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tag, Save, RefreshCw, Trash2, Download, Upload, ArrowRightLeft, Copy } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { bridgeClient } from '@/services/bridgeClient';
import { channelNamingService, ChannelName } from '@/services/channelNamingService';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/i18n/useT';
import { t as tr } from '@/i18n/i18n';

interface ChannelNamingConfigProps {
  mixerModel: 'X-Air 16' | 'X-Air 18';
  isConnected: boolean;
}

// X-Air color mapping: OSC values 0-15
const COLOR_OPTIONS = [
  { value: 0, label: 'OFF', hex: '#64748b' },
  { value: 1, get label() { return tr('naming.red'); }, hex: '#ef4444' },
  { value: 2, get label() { return tr('naming.green'); }, hex: '#10b981' },
  { value: 3, get label() { return tr('naming.yellow'); }, hex: '#eab308' },
  { value: 4, get label() { return tr('naming.blue'); }, hex: '#3b82f6' },
  { value: 5, get label() { return tr('naming.magenta'); }, hex: '#d946ef' },
  { value: 6, get label() { return tr('naming.cyan'); }, hex: '#06b6d4' },
  { value: 7, get label() { return tr('naming.white'); }, hex: '#f1f5f9' },
  { value: 8, get label() { return tr('naming.offInv'); }, hex: '#475569' },
  { value: 9, get label() { return tr('naming.redInv'); }, hex: '#991b1b' },
  { value: 10, get label() { return tr('naming.greenInv'); }, hex: '#065f46' },
  { value: 11, get label() { return tr('naming.yellowInv'); }, hex: '#854d0e' },
  { value: 12, get label() { return tr('naming.blueInv'); }, hex: '#1e3a8a' },
  { value: 13, get label() { return tr('naming.magentaInv'); }, hex: '#701a75' },
  { value: 14, get label() { return tr('naming.cyanInv'); }, hex: '#164e63' },
  { value: 15, get label() { return tr('naming.whiteInv'); }, hex: '#cbd5e1' },
];

export const ChannelNamingConfig: React.FC<ChannelNamingConfigProps> = ({ mixerModel, isConnected }) => {
  const t = useT();
  const maxChannels = mixerModel === 'X-Air 18' ? 16 : 16; // Both have 16 channels
  const [channelNames, setChannelNames] = useState<Map<number, ChannelName>>(
    () => new Map(channelNamingService.getAllChannelNames())
  );
  const [editingChannel, setEditingChannel] = useState<number | null>(null);
  const [tempName, setTempName] = useState('');
  const [tempColor, setTempColor] = useState<number | undefined>();
  const [isSyncing, setIsSyncing] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [isSwapDialogOpen, setIsSwapDialogOpen] = useState(false);
  const [swapSourceChannel, setSwapSourceChannel] = useState<number | null>(null);
  const [swapTargetChannel, setSwapTargetChannel] = useState<number | null>(null);
  const [swapMode, setSwapMode] = useState<'swap' | 'copy'>('swap');
  const [isSwapping, setIsSwapping] = useState(false);
  const { toast } = useToast();

  // Listen on the shared bridge connection
  useEffect(() => {
    const stopListening = channelNamingService.connectToMixer();
    const stopStatus = bridgeClient.onStatus(setWsConnected);
    return () => {
      stopListening();
      stopStatus();
    };
  }, []);

  // Fetch channel names when mixer connection status changes
  useEffect(() => {
    if (isConnected && wsConnected) {
      setTimeout(() => {
        channelNamingService.syncFromMixer();
        console.log('🏷️ Fetching channel names from mixer on connection...');
      }, 1000);
    }
  }, [isConnected, wsConnected]);

  useEffect(() => {
    const unsubscribe = channelNamingService.onChange((names) => {
      setChannelNames(new Map(names));
    });

    return unsubscribe;
  }, []);

  const handleEditChannel = (channel: number) => {
    const existing = channelNames.get(channel);
    setEditingChannel(channel);
    setTempName(existing?.name || '');
    setTempColor(existing?.color);
  };

  const handleSaveChannel = () => {
    if (editingChannel && tempName.trim()) {
      channelNamingService.setChannelName(editingChannel, tempName.trim(), tempColor);
      
      toast({
        title: t('naming.channelNameSaved'),
        description: t('naming.channelIsNow', { editingChannel, tempName }),
      });

      setEditingChannel(null);
      setTempName('');
      setTempColor(undefined);
    }
  };

  const handleCancelEdit = () => {
    setEditingChannel(null);
    setTempName('');
    setTempColor(undefined);
  };

  const handleClearChannel = (channel: number) => {
    channelNamingService.clearChannelName(channel);
    
    toast({
      title: t('naming.channelNameCleared'),
      description: t('naming.channelResetToDefault', { channel }),
    });
  };

  const handleSyncFromMixer = async () => {
    if (!isConnected) {
      toast({
        title: t('naming.notConnected'),
        description: t('naming.connectToMixerFirstTo'),
        variant: 'destructive',
      });
      return;
    }

    setIsSyncing(true);
    await channelNamingService.syncFromMixer();
    
    setTimeout(() => {
      setIsSyncing(false);
      toast({
        title: t('naming.syncRequested'),
        description: t('naming.requestingChannelNamesFromMixer'),
      });
    }, 1000);
  };

  const handleExport = () => {
    const data = channelNamingService.exportChannelNames();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `channel-names-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);

    toast({
      title: t('naming.exported'),
      description: t('naming.channelNamesExportedSuccessfully'),
    });
  };

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target?.result as string) as ChannelName[];
        channelNamingService.importChannelNames(data);
        
        toast({
          title: t('naming.imported'),
          description: t('naming.importedChannelNames', { length: data.length }),
        });
      } catch (_error) {
        toast({
          title: t('naming.importFailed'),
          description: t('naming.invalidChannelNamesFile'),
          variant: 'destructive',
        });
      }
    };
    reader.readAsText(file);
  };

  const handleSwapChannels = async () => {
    if (!swapSourceChannel || !swapTargetChannel) {
      toast({
        title: t('ui.error'),
        description: t('naming.pleaseSelectBothSourceAnd'),
        variant: 'destructive',
      });
      return;
    }

    if (swapSourceChannel === swapTargetChannel) {
      toast({
        title: t('ui.error'),
        description: t('naming.sourceAndTargetChannelsMust'),
        variant: 'destructive',
      });
      return;
    }

    if (!isConnected) {
      toast({
        title: t('naming.notConnected'),
        description: t('naming.connectToMixerFirstTo2'),
        variant: 'destructive',
      });
      return;
    }

    setIsSwapping(true);

    try {
      // Send swap/copy request to bridge server
      await bridgeClient.request(
        {
          type: swapMode === 'swap' ? 'swap_channels' : 'copy_channel',
          sourceChannel: swapSourceChannel - 1, // Convert to 0-based
          targetChannel: swapTargetChannel - 1, // Convert to 0-based
        },
        (message) => {
          if (message.type === 'channel_operation_error') throw new Error(message.error || t('naming.operationFailed'));
          return message.type === 'channel_operation_complete';
        },
        15000,
      );

      toast({
        title: swapMode === 'swap' ? t('naming.channelsSwapped') : t('naming.channelCopied'),
        description: t(swapMode === 'swap' ? 'naming.swapped' : 'naming.copied', { from: swapSourceChannel, to: swapTargetChannel }),
      });

      setIsSwapDialogOpen(false);
      setSwapSourceChannel(null);
      setSwapTargetChannel(null);

      // Refresh channel names after operation
      setTimeout(() => {
        channelNamingService.syncFromMixer();
      }, 1000);
    } catch (error) {
      toast({
        title: t('naming.operationFailed2'),
        description: error instanceof Error ? error.message : t('naming.failedToPerformChannelOperation'),
        variant: 'destructive',
      });
    } finally {
      setIsSwapping(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Tag size={20} className="text-ok" />
          <h3 className="text-lg font-semibold text-ink">{t('naming.channelLabels')}</h3>
        </div>

        <div className="flex gap-2">
          {isConnected && (
            <>
              <Button
                size="sm"
                onClick={() => setIsSwapDialogOpen(true)}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <ArrowRightLeft size={14} className="mr-2" />
                {t('naming.swapCopyChannels')}
              </Button>
              <Button
                size="sm"
                onClick={handleSyncFromMixer}
                disabled={isSyncing}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                {isSyncing ? (
                  <RefreshCw size={14} className="mr-2 animate-spin" />
                ) : (
                  <RefreshCw size={14} className="mr-2" />
                )}
                {t('naming.syncFromMixer')}
              </Button>
            </>
          )}

          <Button
            size="sm"
            onClick={handleExport}
            variant="outline"
            className="border-rule text-ink-2 hover:bg-raise-2"
          >
            <Download size={14} className="mr-2" />
            {t('naming.export')}
          </Button>

          <label>
            <Button
              size="sm"
              variant="outline"
              className="border-rule text-ink-2 hover:bg-raise-2"
              asChild
            >
              <span>
                <Upload size={14} className="mr-2" />
                {t('naming.import')}
              </span>
            </Button>
            <input
              type="file"
              accept=".json"
              onChange={handleImport}
              className="hidden"
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: maxChannels }, (_, i) => i + 1).map((channel) => {
          const channelData = channelNames.get(channel);
          const isEditing = editingChannel === channel;

          return (
            <Card
              key={channel}
              className="p-3 bg-paper-2 border-rule"
              style={channelData?.color !== undefined ? {
                borderLeftColor: COLOR_OPTIONS.find(c => c.value === channelData.color)?.hex || '#64748b',
                borderLeftWidth: '4px'
              } : {}}
            >
              {isEditing ? (
                <div className="space-y-2">
                  <Label className="text-xs text-muted">{t('ui.channel', { channel })}</Label>
                  <Input
                    value={tempName}
                    onChange={(e) => setTempName(e.target.value)}
                    placeholder={`Ch ${channel}`}
                    className="bg-raise border-rule text-ink text-sm"
                    autoFocus
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') handleSaveChannel();
                      if (e.key === 'Escape') handleCancelEdit();
                    }}
                  />

                  <div className="flex flex-wrap gap-1">
                    {COLOR_OPTIONS.map((color) => (
                      <button
                        key={color.value}
                        onClick={() => setTempColor(color.value)}
                        className={`w-6 h-6 rounded-full border-2 ${
                          tempColor === color.value ? 'border-ink' : 'border-rule'
                        }`}
                        style={{ backgroundColor: color.hex }}
                        title={color.label}
                      />
                    ))}
                  </div>

                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      onClick={handleSaveChannel}
                      className="flex-1 bg-primary hover:bg-primary/85 text-on-fill"
                    >
                      <Save size={12} className="mr-1" />
                      {t('ui.save')}
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleCancelEdit}
                      variant="outline"
                      className="flex-1 border-rule text-ink-2"
                    >
                      {t('ui.cancel')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="text-xs border-rule text-muted">
                      Ch {channel}
                    </Badge>
                    {channelData && (
                      <button
                        onClick={() => handleClearChannel(channel)}
                        className="text-bad hover:text-bad"
                        title={t('naming.clearName')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => handleEditChannel(channel)}
                    className="w-full text-left p-2 bg-raise hover:bg-raise-2 rounded border border-rule transition-colors"
                  >
                    <div className="text-sm text-ink font-medium truncate">
                      {channelData?.name || `Ch ${channel}`}
                    </div>
                  </button>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <div className="text-xs text-muted bg-paper-2 p-3 rounded border border-rule">
        <p className="font-medium mb-1 text-ink-2">{t('naming.channelNaming')}</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>{t('naming.clickAnyChannelToSet')}</li>
          <li>{t('naming.namesSyncWithTheMixer')}</li>
          <li>{t('naming.colorCodingHelpsOrganizeChannels')}</li>
          <li>{t('naming.exportImportToShareSetups')}</li>
          <li>{t('naming.useSwapCopyToRearrange')}</li>
        </ul>
      </div>

      {/* Swap/Copy Channel Dialog */}
      <Dialog open={isSwapDialogOpen} onOpenChange={setIsSwapDialogOpen}>
        <DialogContent className="bg-paper-2 border-rule text-ink max-w-md">
          <DialogHeader>
            <DialogTitle className="text-ink flex items-center gap-2">
              <ArrowRightLeft className="text-muted" size={20} />
              {t('naming.swapOrCopyChannels')}
            </DialogTitle>
            <DialogDescription className="text-ink-2">
              {t('naming.moveChannelsWithAllTheir')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Mode Selection */}
            <div className="flex gap-2 p-1 bg-raise rounded-lg">
              <button
                onClick={() => setSwapMode('swap')}
                className={`flex-1 py-2 px-3 rounded flex items-center justify-center gap-2 transition-colors ${
                  swapMode === 'swap'
                    ? 'bg-primary text-on-fill'
                    : 'text-ink-2 hover:bg-raise-2'
                }`}
              >
                <ArrowRightLeft size={16} />
                {t('naming.swap')}
              </button>
              <button
                onClick={() => setSwapMode('copy')}
                className={`flex-1 py-2 px-3 rounded flex items-center justify-center gap-2 transition-colors ${
                  swapMode === 'copy'
                    ? 'bg-primary text-on-fill'
                    : 'text-ink-2 hover:bg-raise-2'
                }`}
              >
                <Copy size={16} />
                {t('ui.copy')}
              </button>
            </div>

            <div className="bg-raise p-3 rounded-lg border border-rule">
              <p className="text-sm text-ink-2 mb-2">
                {swapMode === 'swap' 
                  ? t('naming.swapExchangesAllPropertiesBetween')
                  : t('naming.copyOverwritesTargetChannelWith')}
              </p>
            </div>

            {/* Source Channel */}
            <div className="space-y-2">
              <Label className="text-ink">{t('naming.sourceChannel')}</Label>
              <select
                value={swapSourceChannel || ''}
                onChange={(e) => setSwapSourceChannel(Number(e.target.value) || null)}
                className="w-full bg-raise border border-rule rounded px-3 py-2 text-ink"
              >
                <option value="">{t('naming.selectSourceChannel')}</option>
                {Array.from({ length: maxChannels }, (_, i) => i + 1).map((ch) => {
                  const channelData = channelNames.get(ch);
                  return (
                    <option key={ch} value={ch}>
                      Ch {ch} {channelData?.name ? `- ${channelData.name}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Arrow */}
            <div className="flex justify-center">
              <div className="text-info text-2xl">
                {swapMode === 'swap' ? '⇅' : '↓'}
              </div>
            </div>

            {/* Target Channel */}
            <div className="space-y-2">
              <Label className="text-ink">{t('naming.targetChannel')}</Label>
              <select
                value={swapTargetChannel || ''}
                onChange={(e) => setSwapTargetChannel(Number(e.target.value) || null)}
                className="w-full bg-raise border border-rule rounded px-3 py-2 text-ink"
              >
                <option value="">{t('naming.selectTargetChannel')}</option>
                {Array.from({ length: maxChannels }, (_, i) => i + 1).map((ch) => {
                  const channelData = channelNames.get(ch);
                  return (
                    <option key={ch} value={ch}>
                      Ch {ch} {channelData?.name ? `- ${channelData.name}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="bg-warn-soft border border-warn/50 rounded-lg p-3">
              <p className="text-xs text-warn">
                {t('naming.thisOperationWillModifyChannel')}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setIsSwapDialogOpen(false);
                setSwapSourceChannel(null);
                setSwapTargetChannel(null);
              }}
              variant="outline"
              className="border-rule text-ink-2 hover:bg-raise"
              disabled={isSwapping}
            >
              {t('ui.cancel')}
            </Button>
            <Button
              onClick={handleSwapChannels}
              disabled={isSwapping || !swapSourceChannel || !swapTargetChannel}
              className="bg-primary hover:bg-primary/85 text-on-fill"
            >
              {isSwapping ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" />
                  {t('naming.processing')}
                </>
              ) : (
                <>
                  {swapMode === 'swap' ? <ArrowRightLeft size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
                  {swapMode === 'swap' ? t('naming.swapChannels') : t('naming.copyChannel')}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
