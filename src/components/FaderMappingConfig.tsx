import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { FaderMapping, SettingsService, ChannelNameMap } from '@/services/settingsService';
import { Plus, Trash2, Volume2, Settings, HelpCircle, Copy, FileText } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';

interface FaderMappingConfigProps {
  mixerModel: 'X-Air 16' | 'X-Air 18';
  channelNames?: ChannelNameMap; // NEW: current channel names from mixer
  onSettingsUpdate?: () => void;
}

export const FaderMappingConfig: React.FC<FaderMappingConfigProps> = ({
  mixerModel,
  channelNames = {},
  onSettingsUpdate
}) => {
  const t = useT();
  const [mappings, setMappings] = useState<FaderMapping[]>(() =>
    SettingsService.loadSettings().faderMappings
  );
  const [editingMapping, setEditingMapping] = useState<Partial<FaderMapping> | null>(null);
  const [showCommandExamples, setShowCommandExamples] = useState(false);
  const { toast } = useToast();

  const maxChannels = mixerModel === 'X-Air 16' ? 12 : 16;
  const radioSoftwareType = SettingsService.loadSettings().radioSoftware.type;

  const handleSaveMappings = () => {
    SettingsService.updateFaderMappings(mappings);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }

    toast({
      title: t('ui.settingsSaved'),
      description: t('mapping.faderMappingsHaveBeenSaved'),
    });
  };

  const handleAddMapping = () => {
    setEditingMapping({
      channel: 1,
      isStereo: false,
      followChannelName: false,
      threshold: 10,
      command: 'PLAYER 1 PLAY',
      enabled: true,
      description: 'New Fader Mapping'
    });
  };

  const handleSaveMapping = () => {
    if (!editingMapping) return;

    let updatedMappings: FaderMapping[];

    if (editingMapping.id) {
      // Update existing
      updatedMappings = mappings.map(m =>
        m.id === editingMapping.id ? { ...m, ...editingMapping } as FaderMapping : m
      );
    } else {
      // Add new
      const newMapping: FaderMapping = {
        ...editingMapping as Omit<FaderMapping, 'id'>,
        id: `fader-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
      };
      updatedMappings = [...mappings, newMapping];
    }

    setMappings(updatedMappings);

    // Save to persistent storage immediately
    SettingsService.updateFaderMappings(updatedMappings);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }

    setEditingMapping(null);
    toast({
      title: t('mapping.mappingSaved'),
      description: t('mapping.faderMappingHasBeenConfigured'),
    });
  };

  const handleEditMapping = (mapping: FaderMapping) => {
    setEditingMapping({ ...mapping });
  };

  const handleDeleteMapping = (id: string) => {
    const updatedMappings = mappings.filter(m => m.id !== id);
    setMappings(updatedMappings);

    // Save to persistent storage immediately
    SettingsService.updateFaderMappings(updatedMappings);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }

    toast({
      title: t('mapping.mappingDeleted'),
      description: t('mapping.faderMappingHasBeenRemoved'),
      variant: "destructive",
    });
  };

  const handleToggleMapping = (id: string, enabled: boolean) => {
    const updatedMappings = mappings.map(m =>
      m.id === id ? { ...m, enabled } : m
    );
    setMappings(updatedMappings);

    // Save to persistent storage immediately
    SettingsService.updateFaderMappings(updatedMappings);

    // Trigger settings reload in fader mapping service
    if (onSettingsUpdate) {
      onSettingsUpdate();
    }
  };

  const handleCopyJSON = async () => {
    const currentSettings = SettingsService.loadSettings();

    const bridgeSettings = {
      mixer: {
        ip: "192.168.1.67",
        port: 10024
      },
      radioSoftware: currentSettings.radioSoftware,
      faderMappings: mappings,
      lastUpdated: new Date().toISOString()
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(bridgeSettings, null, 2));
      toast({
        title: t('mapping.jsonCopied'),
        description: t('mapping.configurationWithFaderMappingsCopied', { length: mappings.length }),
      });
    } catch (_error) {
      // Fallback for browsers that don't support clipboard API
      const textArea = document.createElement('textarea');
      textArea.value = JSON.stringify(bridgeSettings, null, 2);
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);

      toast({
        title: t('mapping.jsonCopied'),
        description: t('mapping.configurationWithFaderMappingsCopied', { length: mappings.length }),
      });
    }
  };

  // Check if channel is already used
  const isChannelUsed = (channel: number, isStereo: boolean, excludeId?: string) => {
    return mappings.some(m => {
      if (excludeId && m.id === excludeId) return false;

      if (m.isStereo) {
        // Stereo mapping uses current channel and next
        return channel === m.channel || channel === m.channel + 1 ||
               (isStereo && (channel + 1 === m.channel || channel + 1 === m.channel + 1));
      } else {
        // Mono mapping
        return channel === m.channel || (isStereo && channel + 1 === m.channel);
      }
    });
  };

  const getChannelDisplay = (mapping: FaderMapping) => {
    const channelPart = mapping.isStereo ? `${mapping.channel}-${mapping.channel + 1}` : mapping.channel.toString();
    
    // If mapping follows channel name, show the cached name
    if (mapping.followChannelName && mapping.channelName) {
      return `${channelPart} → "${mapping.channelName}"`;
    }
    
    // If no follow but we have current names, show current name for reference
    const currentName = channelNames[mapping.channel];
    if (currentName) {
      return `${channelPart} (${currentName})`;
    }
    
    return channelPart;
  };

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <Volume2 className="text-ok" size={20} />
          {t('ui.faderMappings')}
        </CardTitle>
        <CardDescription className="text-ink-2">
          {t('mapping.configureWhichFadersTriggerRadio')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex justify-between items-center">
          <span className="text-sm text-muted">
            {t('mapping.mappingSConfigured', { length: mappings.length })}
          </span>
          <div className="flex gap-2">
            {mappings.length > 0 && (
              <Button
                onClick={handleCopyJSON}
                size="sm"
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <Copy size={16} className="mr-2" />
                {t('mapping.copyJson')}
              </Button>
            )}
            <Button onClick={handleAddMapping} size="sm" className="bg-primary hover:bg-primary/85">
              <Plus size={16} className="mr-2" />
              {t('mapping.addMapping')}
            </Button>
          </div>
        </div>

        {/* Existing Mappings */}
        <div className="space-y-3">
          {mappings.map((mapping) => (
            <Card key={mapping.id} className="bg-raise border-rule">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={mapping.enabled}
                          onCheckedChange={(checked) => handleToggleMapping(mapping.id, checked)}
                        />
                        <span className="font-medium text-ink">
                          {t('mapping.ch', { value: getChannelDisplay(mapping) })}
                          {mapping.isStereo && " (Stereo)"}
                          {mapping.followChannelName && (
                            <span className="ml-2 text-xs bg-primary text-on-fill px-2 py-1 rounded">
                              {t('mapping.nameLinked')}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="text-sm text-ink-2">
                        {t('ui.threshold', { threshold: mapping.threshold })}
                      </div>
                      <div className="text-sm text-ink-2">
                        {mapping.description}
                      </div>
                    </div>
                    <div className="text-xs text-muted mt-1 font-mono">
                      {mapping.command}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => handleEditMapping(mapping)}
                      size="sm"
                      variant="outline"
                      className="border-rule text-ink-2 hover:bg-raise-2"
                    >
                      {t('mapping.edit')}
                    </Button>
                    <Button
                      onClick={() => handleDeleteMapping(mapping.id)}
                      size="sm"
                      variant="destructive"
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Bridge-Only Mode Instructions */}
        {mappings.length > 0 && (
          <Card className="bg-info-soft border-info/30">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <FileText size={20} className="text-info mt-1 shrink-0" />
                <div className="space-y-2">
                  <h4 className="font-medium text-info">{t('mapping.bridgeOnlyModeSetup')}</h4>
                  <p className="text-sm text-ink-2">
                    {t('mapping.toUseTheseFaderMappings')}
                  </p>
                  <ol className="text-sm text-ink-2 space-y-1 ml-4 list-decimal">
                    <li>{t('mapping.clickCopyJsonAboveTo')}</li>
                    <li>{t('mapping.saveItAs')}{' '}<code className="bg-raise px-1 rounded text-info">bridge-settings.json</code>{' '}{t('mapping.inYourProjectFolder')}</li>
                    <li>{t('mapping.run')}{' '}<code className="bg-raise px-1 rounded text-info">node start-bridge-only.js</code>{' '}{t('mapping.toStartHeadlessMode')}</li>
                    <li>{t('mapping.theBridgeWillAutomaticallyLoad')}</li>
                  </ol>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Edit/Add Mapping Form */}
        {editingMapping && (
          <Card className="bg-info-soft border-info/50">
            <CardHeader>
              <CardTitle className="text-lg text-ink">
                {editingMapping.id ? t('mapping.editTitle') : t('mapping.addTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-ink">{t('ui.channel2')}</Label>
                  <Select
                    value={editingMapping.channel?.toString()}
                    onValueChange={(value) => {
                      const newChannel = parseInt(value);
                      const newChannelName = channelNames[newChannel];
                      setEditingMapping(prev => prev && ({
                        ...prev,
                        channel: newChannel,
                        // Update channel name if following channel names
                        channelName: prev.followChannelName ? newChannelName : prev.channelName
                      }));
                    }}
                  >
                    <SelectTrigger className="bg-raise border-rule text-ink">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-raise border-rule">
                      {Array.from({ length: maxChannels }, (_, i) => {
                        const channel = i + 1;
                        const wouldBeUsed = isChannelUsed(channel, editingMapping.isStereo || false, editingMapping.id);
                        const isLastChannel = editingMapping.isStereo && channel === maxChannels;
                        const channelName = channelNames[channel];

                        return (
                          <SelectItem
                            key={channel}
                            value={channel.toString()}
                            disabled={wouldBeUsed || isLastChannel}
                            className="text-ink hover:bg-raise-2"
                          >
                            {t('ui.channel', { channel })}
                            {channelName && ` (${channelName})`}
                            {wouldBeUsed && t('mapping.used')}
                            {isLastChannel && t('mapping.cantBeStereo')}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-ink">{t('mapping.fadeUpThreshold')}</Label>
                  <Input
                    type="number"
                    min="1"
                    max="100"
                    value={editingMapping.threshold || 10}
                    onChange={(e) => setEditingMapping(prev => ({ ...prev, threshold: parseInt(e.target.value) }))}
                    className="bg-raise border-rule text-ink"
                  />
                </div>
              </div>

              {/* Channel Name Field */}
              <div className="space-y-2">
                <div className="flex items-center space-x-2">
                  <Switch
                    checked={editingMapping.followChannelName || false}
                    onCheckedChange={(checked) => {
                      const currentChannelName = checked ? channelNames[editingMapping.channel || 1] : undefined;
                      setEditingMapping(prev => ({ 
                        ...prev, 
                        followChannelName: checked,
                        channelName: currentChannelName
                      }));
                    }}
                  />
                  <Label className="text-ink">{t('mapping.followChannelNameInsteadOf')}</Label>
                </div>
                
                {editingMapping.followChannelName && (
                  <div className="ml-6 p-3 bg-raise rounded border border-rule">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-ink-2">{t('mapping.willFollowChannel')}</span>
                      <span className="font-medium text-ink">
                        {editingMapping.channelName || channelNames[editingMapping.channel || 1] || t('mapping.noNameSet')}
                      </span>
                    </div>
                    <p className="text-xs text-muted mt-1">
                      {t('mapping.thisMappingWillAutomaticallyFind')}
                    </p>
                  </div>
                )}
                
                {!editingMapping.followChannelName && (
                  <p className="text-xs text-muted">
                    {t('mapping.theMappingWillUseThe')}
                  </p>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <Switch
                  checked={editingMapping.isStereo || false}
                  onCheckedChange={(checked) => setEditingMapping(prev => ({ ...prev, isStereo: checked }))}
                />
                <Label className="text-ink">{t('mapping.stereoUsesThisChannelNext')}</Label>
              </div>

              {/* Listen to mute button */}
              <div className="flex items-center space-x-2">
                <Switch
                  checked={!!editingMapping.listenToMute}
                  onCheckedChange={(checked) => setEditingMapping(prev => ({ ...prev, listenToMute: checked }))
                  }
                />
                <Label className="text-ink">{t('mapping.listenToMuteButtonMute')}</Label>
              </div>
              
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label className="text-ink">{t('mapping.fadeUpCommand')}</Label>
                  <Dialog open={showCommandExamples} onOpenChange={setShowCommandExamples}>
                    <DialogTrigger asChild>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-rule-2 text-ink hover:bg-raise hover:text-ink h-6 px-2"
                      >
                        <HelpCircle size={14} className="mr-1" />
                        {t('mapping.examples')}
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-paper-2 border-rule text-ink max-w-2xl">
                      <DialogHeader>
                        <DialogTitle className="text-ink">{t('mapping.commandExamples')}</DialogTitle>
                        <DialogDescription className="text-ink-2">
                          {t('mapping.exampleCommandsFor')}{' '}{radioSoftwareType === 'radiodj' ? 'RadioDJ' : 'mAirList'} automation
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 max-h-96 overflow-y-auto">
                        {radioSoftwareType === 'radiodj' ? (
                          <div className="space-y-3">
                            <div>
                              <h4 className="font-semibold text-ok mb-2">{t('mapping.playerControls')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>PlayPlaylist</div>
                                <div>StopPlayer</div>
                                <div>PausePlayer</div>
                                <div>RestartPlayer</div>
                                <div>PlayFromIntro</div>
                                <div>RemovePlaylist</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-info mb-2">{t('mapping.playlistManagement')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>ClearPlaylist</div>
                                <div>Loop</div>
                                <div>Record</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-info mb-2">{t('mapping.automation')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>EnableAutomation</div>
                                <div>DisableAutomation</div>
                                <div>EnableAssisted</div>
                                <div>DisableAssisted</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-warn mb-2">{t('mapping.cartPlayers')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>LoadCart 1,1234</div>
                                <div>PlayCart 1</div>
                                <div>StopCart 1</div>
                                <div>PlayInstantCart 1234</div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div>
                              <h4 className="font-semibold text-ok mb-2">{t('mapping.playerControls')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>PLAYER 1-1 START</div>
                                <div>PLAYER 1-1 STOP</div>
                                <div>PLAYER 1-1 PAUSE</div>
                                <div>PLAYER 1-1 FADEOUT</div>
                                <div>PLAYER 1-2 START</div>
                                <div>ALL PLAYERS STOP</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-info mb-2">{t('mapping.automation')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>AUTOMATION 1 ON</div>
                                <div>AUTOMATION 1 OFF</div>
                                <div>AUTOMATION 1 PLAY</div>
                                <div>AUTOMATION 1 STOP</div>
                                <div>AUTOMATION 1 BREAK</div>
                                <div>AUTOMATION 1 NEXT</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-info mb-2">{t('mapping.playlistOperations')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>PLAYLIST 1 LOAD C:\music\playlist.mlp</div>
                                <div>PLAYLIST 1 CLEAR</div>
                                <div>PLAYLIST 1 NEXT</div>
                                <div>PLAYLIST 1 CURSOR DOWN</div>
                              </div>
                            </div>
                            <div>
                              <h4 className="font-semibold text-warn mb-2">{t('mapping.cartwallAudio')}</h4>
                              <div className="space-y-1 text-sm font-mono bg-paper-3 p-3 rounded">
                                <div>CARTWALL ALL CLICK</div>
                                <div>PLAYER 1-1 VOLUME -6</div>
                                <div>ON AIR</div>
                                <div>OFF AIR</div>
                              </div>
                            </div>
                          </div>
                        )}
                        <div className="text-xs text-muted border-t border-rule pt-3">
                          <p><strong>{t('mapping.tip')}</strong>{' '}{t('mapping.commandsAreCaseSensitiveCheck')}{' '}{radioSoftwareType === 'radiodj' ? 'RadioDJ' : 'mAirList'}{' '}{t('mapping.documentationForCompleteCommandRefer')}</p>
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
                <Textarea
                  value={editingMapping.command || ''}
                  onChange={(e) => setEditingMapping(prev => ({ ...prev, command: e.target.value }))}
                  placeholder={t('mapping.eGPlayer1Play')}
                  rows={2}
                  className="bg-raise border-rule text-ink"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-ink">{t('ui.description')}</Label>
                <Input
                  value={editingMapping.description || ''}
                  onChange={(e) => setEditingMapping(prev => ({ ...prev, description: e.target.value }))}
                  placeholder={t('mapping.eGMainMusicPlayer')}
                  className="bg-raise border-rule text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-ink">{t('mapping.fadeDownThresholdOptional')}</Label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    value={editingMapping.fadeDownThreshold || ''}
                    onChange={(e) => setEditingMapping(prev => ({ ...prev, fadeDownThreshold: e.target.value ? parseInt(e.target.value) : undefined }))}
                    placeholder="e.g., 5"
                    className="bg-raise border-rule text-ink"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-ink">{t('mapping.fadeDownCommandOptional')}</Label>
                  <Textarea
                    value={editingMapping.fadeDownCommand || ''}
                    onChange={(e) => setEditingMapping(prev => ({ ...prev, fadeDownCommand: e.target.value || undefined }))}
                    placeholder={t('mapping.eGPlayer1Stop')}
                    rows={2}
                    className="bg-raise border-rule text-ink"
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <Button onClick={handleSaveMapping} className="bg-primary hover:bg-primary/85">
                  {t('mapping.saveMapping')}
                </Button>
                <Button onClick={() => setEditingMapping(null)} variant="outline" className="border-rule text-ink-2 hover:bg-raise-2">
                  {t('ui.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {mappings.length > 0 && (
          <Button onClick={handleSaveMappings} className="w-full bg-primary hover:bg-primary/85">
            <Settings size={16} className="mr-2" />
            {t('mapping.saveAllMappings')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
};
