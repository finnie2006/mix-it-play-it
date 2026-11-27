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

interface ChannelNamingConfigProps {
  mixerModel: 'X-Air 16' | 'X-Air 18';
  isConnected: boolean;
}

// X-Air color mapping: OSC values 0-15
const COLOR_OPTIONS = [
  { value: 0, label: 'OFF', hex: '#64748b' },
  { value: 1, label: 'Red', hex: '#ef4444' },
  { value: 2, label: 'Green', hex: '#10b981' },
  { value: 3, label: 'Yellow', hex: '#eab308' },
  { value: 4, label: 'Blue', hex: '#3b82f6' },
  { value: 5, label: 'Magenta', hex: '#d946ef' },
  { value: 6, label: 'Cyan', hex: '#06b6d4' },
  { value: 7, label: 'White', hex: '#f1f5f9' },
  { value: 8, label: 'OFF Inv', hex: '#475569' },
  { value: 9, label: 'Red Inv', hex: '#991b1b' },
  { value: 10, label: 'Green Inv', hex: '#065f46' },
  { value: 11, label: 'Yellow Inv', hex: '#854d0e' },
  { value: 12, label: 'Blue Inv', hex: '#1e3a8a' },
  { value: 13, label: 'Magenta Inv', hex: '#701a75' },
  { value: 14, label: 'Cyan Inv', hex: '#164e63' },
  { value: 15, label: 'White Inv', hex: '#cbd5e1' },
];

export const ChannelNamingConfig: React.FC<ChannelNamingConfigProps> = ({ mixerModel, isConnected }) => {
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
        title: 'Channel Name Saved',
        description: `Channel ${editingChannel} is now "${tempName}"`,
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
      title: 'Channel Name Cleared',
      description: `Channel ${channel} reset to default`,
    });
  };

  const handleSyncFromMixer = async () => {
    if (!isConnected) {
      toast({
        title: 'Not Connected',
        description: 'Connect to mixer first to sync channel names',
        variant: 'destructive',
      });
      return;
    }

    setIsSyncing(true);
    await channelNamingService.syncFromMixer();
    
    setTimeout(() => {
      setIsSyncing(false);
      toast({
        title: 'Sync Requested',
        description: 'Requesting channel names from mixer...',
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
      title: 'Exported',
      description: 'Channel names exported successfully',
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
          title: 'Imported',
          description: `Imported ${data.length} channel names`,
        });
      } catch (_error) {
        toast({
          title: 'Import Failed',
          description: 'Invalid channel names file',
          variant: 'destructive',
        });
      }
    };
    reader.readAsText(file);
  };

  const handleSwapChannels = async () => {
    if (!swapSourceChannel || !swapTargetChannel) {
      toast({
        title: 'Error',
        description: 'Please select both source and target channels',
        variant: 'destructive',
      });
      return;
    }

    if (swapSourceChannel === swapTargetChannel) {
      toast({
        title: 'Error',
        description: 'Source and target channels must be different',
        variant: 'destructive',
      });
      return;
    }

    if (!isConnected) {
      toast({
        title: 'Not Connected',
        description: 'Connect to mixer first to swap/copy channels',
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
          if (message.type === 'channel_operation_error') throw new Error(message.error || 'Operation failed');
          return message.type === 'channel_operation_complete';
        },
        15000,
      );

      toast({
        title: swapMode === 'swap' ? 'Channels Swapped' : 'Channel Copied',
        description: `Successfully ${swapMode === 'swap' ? 'swapped' : 'copied'} Channel ${swapSourceChannel} ${swapMode === 'swap' ? '↔' : '→'} Channel ${swapTargetChannel}`,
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
        title: 'Operation Failed',
        description: error instanceof Error ? error.message : 'Failed to perform channel operation',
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
          <h3 className="text-lg font-semibold text-ink">Channel Labels</h3>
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
                Swap/Copy Channels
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
                Sync from Mixer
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
            Export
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
                Import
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
                  <Label className="text-xs text-muted">Channel {channel}</Label>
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
                      Save
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleCancelEdit}
                      variant="outline"
                      className="flex-1 border-rule text-ink-2"
                    >
                      Cancel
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
                        title="Clear name"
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
        <p className="font-medium mb-1 text-ink-2">Channel Naming:</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li>Click any channel to set a custom label</li>
          <li>Names sync with the mixer in real-time when connected</li>
          <li>Color coding helps organize channels visually</li>
          <li>Export/Import to share setups between computers</li>
          <li>Use Swap/Copy to rearrange channels with all their properties (EQ, dynamics, routing, etc.)</li>
        </ul>
      </div>

      {/* Swap/Copy Channel Dialog */}
      <Dialog open={isSwapDialogOpen} onOpenChange={setIsSwapDialogOpen}>
        <DialogContent className="bg-paper-2 border-rule text-ink max-w-md">
          <DialogHeader>
            <DialogTitle className="text-ink flex items-center gap-2">
              <ArrowRightLeft className="text-muted" size={20} />
              Swap or Copy Channels
            </DialogTitle>
            <DialogDescription className="text-ink-2">
              Move channels with all their properties: name, color, EQ, dynamics, routing, sends, and more.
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
                Swap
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
                Copy
              </button>
            </div>

            <div className="bg-raise p-3 rounded-lg border border-rule">
              <p className="text-sm text-ink-2 mb-2">
                {swapMode === 'swap' 
                  ? '🔄 Swap exchanges all properties between two channels'
                  : '📋 Copy overwrites target channel with source channel properties'}
              </p>
            </div>

            {/* Source Channel */}
            <div className="space-y-2">
              <Label className="text-ink">Source Channel</Label>
              <select
                value={swapSourceChannel || ''}
                onChange={(e) => setSwapSourceChannel(Number(e.target.value) || null)}
                className="w-full bg-raise border border-rule rounded px-3 py-2 text-ink"
              >
                <option value="">Select source channel...</option>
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
              <Label className="text-ink">Target Channel</Label>
              <select
                value={swapTargetChannel || ''}
                onChange={(e) => setSwapTargetChannel(Number(e.target.value) || null)}
                className="w-full bg-raise border border-rule rounded px-3 py-2 text-ink"
              >
                <option value="">Select target channel...</option>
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
                ⚠️ This operation will modify channel settings on your mixer. Make sure to save your mixer state before proceeding.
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
              Cancel
            </Button>
            <Button
              onClick={handleSwapChannels}
              disabled={isSwapping || !swapSourceChannel || !swapTargetChannel}
              className="bg-primary hover:bg-primary/85 text-on-fill"
            >
              {isSwapping ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  {swapMode === 'swap' ? <ArrowRightLeft size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
                  {swapMode === 'swap' ? 'Swap Channels' : 'Copy Channel'}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
