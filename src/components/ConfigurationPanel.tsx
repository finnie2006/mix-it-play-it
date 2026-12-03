import React from 'react';
import type { ChannelNameMap } from '@/services/settingsService';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';
import { BackupActions } from '@/components/BackupActions';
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
}

export const ConfigurationPanel: React.FC<ConfigurationPanelProps> = ({
  mixerModel,
  channelNames = {},
  onSettingsUpdate,
  isConnected = false,
  initialTab = 'radio',
}) => {

  const t = useT();
  const { toast } = useToast();

  return (
    <div className="space-y-6">
      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-ink mb-2 flex items-center gap-3">
            <Settings className="text-muted" size={28} />
            {t('ui.configuration')}
          </h2>
          <p className="text-ink-2">{t('config.configureRadioSoftwareIntegrationFad')}</p>
        </div>
        <BackupActions notify={toast} onRestored={onSettingsUpdate} />
      </div>

      <Tabs defaultValue={initialTab} className="w-full">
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
      </Tabs>
    </div>
  );
};
