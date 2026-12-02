import React, { useRef } from 'react';
import type { ChannelNameMap } from '@/services/settingsService';
import { createBackup, restoreBackup } from '@/services/backupService';
import { isOnAir } from '@/services/onAirReporter';
import { playoutService } from '@/services/playout/playoutService';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';
import { Button } from '@/components/ui/button';
import { Download, FolderOpen, Upload } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioSoftwareConfig } from '@/components/RadioSoftwareConfig';
import { FaderMappingConfig } from '@/components/FaderMappingConfig';
import { SpeakerMuteConfig } from '@/components/SpeakerMuteConfig';
import { SceneManager } from '@/components/SceneManager';
import { ChannelNamingConfig } from '@/components/ChannelNamingConfig';
import { ChannelProcessingConfig } from '@/components/ChannelProcessingConfig';
import { MonitorConfig } from '@/components/MonitorConfig';
import { CompanionConfig } from '@/components/CompanionConfig';
import { Settings, Radio, Volume2, VolumeX, Film, Tag, Sliders, Headphones, Gamepad2 } from 'lucide-react';

interface ConfigurationPanelProps {
  mixerModel: 'X-Air 16' | 'X-Air 18';
  channelNames?: ChannelNameMap;
  onSettingsUpdate?: () => void;
  isConnected?: boolean;
  initialTab?: string;
  /** Only the playout: just the backups, the rest is about the mixer. */
  playoutOnly?: boolean;
}

export const ConfigurationPanel: React.FC<ConfigurationPanelProps> = ({
  mixerModel,
  channelNames = {},
  onSettingsUpdate,
  isConnected = false,
  initialTab = 'radio',
  playoutOnly = false
}) => {

  const t = useT();
  const { toast } = useToast();

  // Backup logic
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleBackup = async () => {
    const blob = new Blob([JSON.stringify(await createBackup(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xair-complete-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const json = await file.text();
      // Restoring reloads the window, which would stop the playout
      if (isOnAir(playoutService.getSnapshot())) throw new Error(t('backup.onAir'));
      await restoreBackup(json);
      toast({ title: t('backup.restored'), description: t('backup.reloading') });
      onSettingsUpdate?.();
      setTimeout(() => window.location.reload(), 1000);
    } catch (error) {
      toast({ title: t('backup.failed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
    // Reset input so same file can be re-imported if needed
    input.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-ink mb-2 flex items-center gap-3">
            <Settings className="text-muted" size={28} />
            {t('ui.configuration')}
          </h2>
          <p className="text-ink-2">{t(playoutOnly ? 'config.playoutOnly' : 'config.configureRadioSoftwareIntegrationFad')}</p>
        </div>
        <div className="flex gap-2 items-center">
          <Button variant="outline" className="flex items-center gap-2" onClick={() => void handleBackup()} title={t('config.downloadCompleteBackupAllSettings')}>
            <Download size={16} />
            {t('config.backupAllSettings')}
          </Button>
          <Button variant="outline" className="flex items-center gap-2" onClick={handleImportClick} title={t('config.importSettingsBackupSupportsBoth')}>
            <Upload size={16} />
            {t('config.importBackup')}
          </Button>
          {window.electronAPI?.backup && (
            <Button variant="outline" className="flex items-center gap-2" onClick={() => void window.electronAPI?.backup?.openFolder()} title={t('backup.openFolderTitle')}>
              <FolderOpen size={16} />
              {t('backup.openFolder')}
            </Button>
          )}
          <input
            type="file"
            accept="application/json"
            ref={fileInputRef}
            onChange={e => void handleImport(e)}
            style={{ display: 'none' }}
          />
        </div>
      </div>

      {!playoutOnly && <Tabs defaultValue={initialTab} className="w-full">
        <TabsList className="grid w-full grid-cols-8 bg-paper-2 border-rule">
          <TabsTrigger value="radio" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Radio size={16} />
            {t('config.radioSoftware')}
          </TabsTrigger>
          <TabsTrigger value="faders" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Volume2 size={16} />
            {t('ui.faderMappings')}
          </TabsTrigger>
          <TabsTrigger value="speakers" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <VolumeX size={16} />
            {t('config.speakerMute')}
          </TabsTrigger>
          <TabsTrigger value="channels" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Tag size={16} />
            {t('config.channelNames')}
          </TabsTrigger>
          <TabsTrigger value="processing" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Sliders size={16} />
            {t('config.processing')}
          </TabsTrigger>
          <TabsTrigger value="monitor" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Headphones size={16} />
            {t('config.monitor')}
          </TabsTrigger>
          <TabsTrigger value="scenes" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Film size={16} />
            {t('config.scenes')}
          </TabsTrigger>
          <TabsTrigger value="companion" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Gamepad2 size={16} />
            Companion
          </TabsTrigger>
        </TabsList>

        <TabsContent value="companion" className="mt-6">
          <CompanionConfig />
        </TabsContent>

        <TabsContent value="radio" className="mt-6">
          <RadioSoftwareConfig onSettingsUpdate={onSettingsUpdate} />
        </TabsContent>

        <TabsContent value="faders" className="mt-6">
          <FaderMappingConfig 
            mixerModel={mixerModel} 
            channelNames={channelNames}
            onSettingsUpdate={onSettingsUpdate} 
          />
        </TabsContent>

        <TabsContent value="speakers" className="mt-6">
          <SpeakerMuteConfig 
            mixerModel={mixerModel} 
            channelNames={channelNames}
            onSettingsUpdate={onSettingsUpdate} 
          />
        </TabsContent>

        <TabsContent value="channels" className="mt-6">
          <ChannelNamingConfig 
            mixerModel={mixerModel}
            isConnected={isConnected} 
          />
        </TabsContent>

        <TabsContent value="processing" className="mt-6">
          <ChannelProcessingConfig 
            mixerModel={mixerModel}
            isConnected={isConnected}
            channelNames={channelNames}
          />
        </TabsContent>

        <TabsContent value="monitor" className="mt-6">
          <MonitorConfig isConnected={isConnected} />
        </TabsContent>

        <TabsContent value="scenes" className="mt-6">
          <SceneManager isConnected={isConnected} />
        </TabsContent>
      </Tabs>}
    </div>
  );
};
