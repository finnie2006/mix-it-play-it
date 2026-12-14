import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, DatabaseBackup, Disc3, FileClock, FolderPlus, Gauge, LayoutDashboard, Library as LibraryIcon, ListMusic, Newspaper, Palette, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BackupActions } from '@/components/BackupActions';
import { hasCustomTitleBar } from '@/components/TitleBar';
import { playoutService } from '@/services/playout/playoutService';
import type { PlayoutSnapshot } from '@/services/playout/playoutService';
import type { ChannelNameMap } from '@/services/settingsService';
import { usePlayoutOnly } from '@/services/appModeService';
import { useT } from '@/i18n/useT';
import type { PlayoutLayout } from '../layout';
import { AppearanceSettings } from './AppearanceSettings';
import { BroadcastSettings } from './BroadcastSettings';
import { DashboardSettings } from './DashboardSettings';
import { LayoutSettings } from './LayoutSettings';
import { PlaylistSettings } from './PlaylistSettings';
import { OutputSettings, SoundSettings } from './OutputSettings';
import type { Notice, Notify } from './notice';

const NOTICE_MS = 6000;

type Tab = 'outputs' | 'sound' | 'playlist' | 'broadcast' | 'news' | 'logs' | 'library' | 'layout' | 'appearance' | 'dashboard' | 'backup';

interface SettingsWindowProps {
  popout: Window;
  playout: PlayoutSnapshot;
  maxChannels: number;
  channelNames: ChannelNameMap;
  layout: PlayoutLayout;
  onLayout: (change: Partial<PlayoutLayout>) => void;
  onLayoutReset: () => void;
}

/** All settings of the playout, in a window of its own: the playout stays in use next to it. */
export const SettingsWindow: React.FC<SettingsWindowProps> = ({ popout, playout, maxChannels, channelNames, layout, onLayout, onLayoutReset }) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  const [tab, setTab] = useState<Tab>('outputs');
  // Messages of these settings show here: toasts are in the main window
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify: Notify = setNotice;
  const { settings } = playout;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const tabs: Array<[Tab, typeof Disc3, string]> = [
    ['outputs', Disc3, t(playoutOnly ? 'outputs.outputsOnly' : 'outputs.outputsFaderStart')],
    ['sound', SlidersHorizontal, t('settings.sound')],
    ['playlist', ListMusic, t('playlist.title')],
    ['broadcast', Bot, t('broadcast.title')],
    ['news', Newspaper, t('settings.news')],
    ['logs', FileClock, t('settings.logs')],
    ['library', LibraryIcon, t('lib.title')],
    ['layout', LayoutDashboard, t('layout.button')],
    ['appearance', Palette, t('appearance.title')],
    ['dashboard', Gauge, t('dashboardSettings.title')],
    // With a mixer the backups have a place of their own in the app
    ...(playoutOnly ? [['backup', DatabaseBackup, t('settings.backups')]] as Array<[Tab, typeof Disc3, string]> : []),
  ];

  const broadcast = { settings: settings.broadcast, status: playout.broadcast, news: playout.news, automation: settings.automation, notify };

  return createPortal(
    <div className="flex h-screen flex-col bg-paper text-ink">
      {hasCustomTitleBar && (
        <div className="flex h-8 shrink-0 select-none items-center border-b border-rule bg-paper-2 [-webkit-app-region:drag]">
          <span className="flex-1 truncate px-3 text-xs text-muted">{t('settings.windowTitle')}</span>
          <button
            type="button"
            className="flex h-full w-11 items-center justify-center text-muted hover:bg-bad hover:text-on-fill [-webkit-app-region:no-drag]"
            title={t('common.close')}
            aria-label={t('common.close')}
            onClick={() => popout.close()}
          >
            <X size={15} />
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t('settings.windowTitle')} className="w-56 shrink-0 space-y-0.5 overflow-y-auto border-r border-rule bg-paper-2 p-2">
          {tabs.map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => {
                setTab(id);
                setNotice(null);
              }}
              className={`flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm ${tab === id ? 'bg-raise-2 text-ink' : 'text-ink-2 hover:bg-raise hover:text-ink'}`}
            >
              <Icon size={16} className="shrink-0 text-muted" /> {label}
            </button>
          ))}
        </nav>
        <main key={tab} className="min-w-0 flex-1 overflow-y-auto p-5">
          <div className="max-w-3xl space-y-4">
            <h2 className="text-lg font-medium">{tabs.find(([id]) => id === tab)?.[2]}</h2>
            {tab === 'outputs' && <OutputSettings settings={settings} maxChannels={maxChannels} channelNames={channelNames} notify={notify} />}
            {tab === 'playlist' && <PlaylistSettings settings={settings} />}
            {tab === 'sound' && <SoundSettings settings={settings} analysis={playout.analysis} notify={notify} />}
            {(tab === 'broadcast' || tab === 'news' || tab === 'logs') && <BroadcastSettings {...broadcast} part={tab} />}
            {tab === 'library' && <LibraryFolders folders={settings.libraryFolders} />}
            {tab === 'layout' && <LayoutSettings layout={layout} onChange={onLayout} onReset={onLayoutReset} />}
            {tab === 'appearance' && <AppearanceSettings />}
            {tab === 'dashboard' && <DashboardSettings mic={settings.dashboardMic} playoutOnly={playoutOnly} />}
            {tab === 'backup' && playoutOnly && (
              <>
                <p className="text-sm text-ink-2">{t('settings.backupsHelp')}</p>
                <BackupActions notify={notify} onRestored={() => popout.close()} className="gap-2 border-rule bg-raise text-ink hover:bg-raise-2" />
              </>
            )}
          </div>
        </main>
      </div>
      {notice && (
        <div
          role={notice.variant === 'destructive' ? 'alert' : 'status'}
          className={`flex shrink-0 items-center gap-2 border-t px-4 py-2 text-sm ${notice.variant === 'destructive' ? 'border-bad bg-bad-soft' : 'border-rule bg-info-soft'}`}
        >
          <span className="min-w-0 flex-1"><span className="font-medium">{notice.title}</span>{notice.description && ` · ${notice.description}`}</span>
          <button type="button" className="text-muted hover:text-ink" onClick={() => setNotice(null)} aria-label={t('common.close')}><X size={14} /></button>
        </div>
      )}
    </div>,
    popout.document.body,
  );
};

const LibraryFolders: React.FC<{ folders: string[] }> = ({ folders }) => {
  const t = useT();
  const desktop = !!window.electronAPI?.playout;
  return (
    <>
      <p className="text-sm text-ink-2">{desktop ? t('lib.foldersDescription') : t('lib.needsDesktop')}</p>
      <ul className="space-y-1">
        {folders.length === 0 && <li className="text-sm text-muted">{t('lib.noFolders')}</li>}
        {folders.map(folder => (
          <li key={folder} className="flex items-center gap-2 rounded-md border border-rule bg-raise px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-mono" title={folder}>{folder}</span>
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink"
              onClick={() => void playoutService.removeLibraryFolder(folder)}
              title={t('lib.removeFolder')}
              aria-label={t('lib.removeFolder')}
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="outline" disabled={!desktop} className="border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void playoutService.addLibraryFolder()}>
        <FolderPlus size={16} /> {t('lib.addFolder')}
      </Button>
    </>
  );
};
