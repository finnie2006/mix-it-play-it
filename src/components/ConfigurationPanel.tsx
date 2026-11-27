import React, { useRef } from 'react';
import { SettingsService, ChannelNameMap } from '@/services/settingsService';
import { Button } from '@/components/ui/button';
import { Download, Upload } from 'lucide-react';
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
  initialTab = 'radio'
}) => {

  // Backup logic
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleBackup = () => {
    // Gather ALL settings from localStorage
    const comprehensiveBackup = {
      // Core settings from SettingsService
      coreSettings: SettingsService.loadSettings(),
      
      // Additional settings from other services
      silenceDetection: JSON.parse(localStorage.getItem('silence-detection-config') || 'null'),
      colorScheme: localStorage.getItem('color-scheme'),
      channelNames: JSON.parse(localStorage.getItem('channel-names') || 'null'),
      cloudSyncSettings: JSON.parse(localStorage.getItem('cloud-sync-settings') || 'null'),
      advancedSettings: JSON.parse(localStorage.getItem('advancedSettings') || 'null'),
      
      // Scene configurations
      scenes: JSON.parse(localStorage.getItem('mixer-scenes') || 'null'),
      
      // Backup metadata
      backupDate: new Date().toISOString(),
      backupVersion: '2.0', // Version to track backup format changes
    };

    const blob = new Blob([JSON.stringify(comprehensiveBackup, null, 2)], { type: 'application/json' });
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

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        
        // Check if this is a comprehensive backup (v2.0+) or legacy backup
        if (imported.backupVersion && imported.coreSettings) {
          // New comprehensive backup format
          console.log('📦 Restoring comprehensive backup from', imported.backupDate);
          
          // Restore core settings
          if (imported.coreSettings) {
            SettingsService.saveSettings(imported.coreSettings);
          }
          
          // Restore additional settings
          if (imported.silenceDetection) {
            localStorage.setItem('silence-detection-config', JSON.stringify(imported.silenceDetection));
          }
          if (imported.colorScheme) {
            localStorage.setItem('color-scheme', imported.colorScheme);
          }
          if (imported.channelNames) {
            localStorage.setItem('channel-names', JSON.stringify(imported.channelNames));
          }
          if (imported.cloudSyncSettings) {
            localStorage.setItem('cloud-sync-settings', JSON.stringify(imported.cloudSyncSettings));
          }
          if (imported.advancedSettings) {
            localStorage.setItem('advancedSettings', JSON.stringify(imported.advancedSettings));
          }
          if (imported.scenes) {
            localStorage.setItem('mixer-scenes', JSON.stringify(imported.scenes));
          }
          
          alert('✅ Complete backup restored successfully! Page will reload.');
        } else {
          // Legacy backup format (just core settings)
          console.log('📦 Restoring legacy backup');
          SettingsService.saveSettings(imported);
          alert('✅ Settings restored successfully! Page will reload.');
        }
        
        if (onSettingsUpdate) onSettingsUpdate();
        
        // Reload to apply all changes
        setTimeout(() => {
          window.location.reload();
        }, 500);
      } catch (err) {
        alert('❌ Failed to import settings: ' + err);
        console.error('Import error:', err);
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-imported if needed
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-ink mb-2 flex items-center gap-3">
            <Settings className="text-muted" size={28} />
            Configuration
          </h2>
          <p className="text-ink-2">Configure radio software integration, fader mappings, and speaker mute</p>
        </div>
        <div className="flex gap-2 items-center">
          <Button variant="outline" className="flex items-center gap-2" onClick={handleBackup} title="Download complete backup (all settings, scenes, and configurations)">
            <Download size={16} />
            Backup All Settings
          </Button>
          <Button variant="outline" className="flex items-center gap-2" onClick={handleImportClick} title="Import settings backup (supports both new and legacy formats)">
            <Upload size={16} />
            Import Backup
          </Button>
          <input
            type="file"
            accept="application/json"
            ref={fileInputRef}
            onChange={handleImport}
            style={{ display: 'none' }}
          />
        </div>
      </div>

      <Tabs defaultValue={initialTab} className="w-full">
        <TabsList className="grid w-full grid-cols-8 bg-paper-2 border-rule">
          <TabsTrigger value="radio" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Radio size={16} />
            Radio Software
          </TabsTrigger>
          <TabsTrigger value="faders" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Volume2 size={16} />
            Fader Mappings
          </TabsTrigger>
          <TabsTrigger value="speakers" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <VolumeX size={16} />
            Speaker Mute
          </TabsTrigger>
          <TabsTrigger value="channels" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Tag size={16} />
            Channel Names
          </TabsTrigger>
          <TabsTrigger value="processing" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Sliders size={16} />
            Processing
          </TabsTrigger>
          <TabsTrigger value="monitor" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Headphones size={16} />
            Monitor
          </TabsTrigger>
          <TabsTrigger value="scenes" className="flex items-center gap-2 text-ink-2 data-[state=active]:bg-raise data-[state=active]:text-ink">
            <Film size={16} />
            Scenes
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
