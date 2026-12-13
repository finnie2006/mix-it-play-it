import React, { useState } from 'react';
import { CalendarRange, Clock, FileText, Megaphone, Settings2, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MAX_AD_BLOCKS, MAX_BLOCK_ITEMS, AdSettings } from '@/lib/playout/ads';
import { adsService } from '@/services/playout/adsService';
import { useAds } from '@/hooks/useAds';
import { useT } from '@/i18n/useT';
import { AdvertisersTab } from './AdvertisersTab';
import { BlocksTab } from './BlocksTab';
import { CampaignsTab } from './CampaignsTab';
import { OverviewTab } from './OverviewTab';
import { ReportsTab } from './ReportsTab';
import { FIELD, whole } from './format';

/** Commercials: advertisers, campaigns, the blocks they go in, the schedule and the reports. */
interface AdsDialogProps {
  entries: LibraryEntry[];
  className?: string;
  /** Opened from elsewhere (a menu): no button of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const AdsDialog: React.FC<AdsDialogProps> = React.memo(({ entries, className, open: openFromOutside, onOpenChange }) => {
  const t = useT();
  const [openHere, setOpenHere] = useState(false);
  if (!window.electronAPI?.ads) return null;
  const controlled = openFromOutside !== undefined;
  const open = controlled ? openFromOutside : openHere;
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOpenHere;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && (
      <DialogTrigger asChild>
        <button type="button" className={className} title={t('ads.buttonTitle')}>
          <Megaphone size={16} /> {t('ads.button')}
        </button>
      </DialogTrigger>
      )}
      <DialogContent className="flex h-[92vh] max-w-[96rem] flex-col border-rule bg-paper-2 text-ink sm:w-[96vw]">
        <DialogHeader>
          <DialogTitle>{t('ads.title')}</DialogTitle>
          <DialogDescription className="text-ink-2">{t('ads.description')}</DialogDescription>
        </DialogHeader>
        {open && <AdsBody entries={entries} />}
      </DialogContent>
    </Dialog>
  );
});
AdsDialog.displayName = 'AdsDialog';

const AdsBody: React.FC<{ entries: LibraryEntry[] }> = ({ entries }) => {
  const t = useT();
  const { ads, ready, error, planning, reports } = useAds();
  const [tab, setTab] = useState('campaigns');
  const [advertiserId, setAdvertiserId] = useState<string | null>(null);
  return (
    <>
      {error && <p role="alert" className="rounded border border-bad bg-bad-soft px-3 py-2 text-sm">{t('ads.error', { message: error })}</p>}
      {ready && (
        <Tabs value={tab} onValueChange={value => {
          setTab(value);
          if (value !== 'campaigns') setAdvertiserId(null);
        }} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="shrink-0 justify-start bg-raise">
            <TabsTrigger value="campaigns" className="gap-2"><Megaphone size={14} /> {t('ads.tab.campaigns')}</TabsTrigger>
            <TabsTrigger value="advertisers" className="gap-2"><Users size={14} /> {t('ads.tab.advertisers')}</TabsTrigger>
            <TabsTrigger value="overview" className="gap-2"><CalendarRange size={14} /> {t('ads.tab.overview')}</TabsTrigger>
            <TabsTrigger value="blocks" className="gap-2"><Clock size={14} /> {t('ads.tab.blocks')}</TabsTrigger>
            <TabsTrigger value="reports" className="gap-2"><FileText size={14} /> {t('ads.tab.reports')}</TabsTrigger>
            <TabsTrigger value="settings" className="gap-2"><Settings2 size={14} /> {t('ads.tab.settings')}</TabsTrigger>
          </TabsList>
          <TabsContent value="campaigns" className="min-h-0 flex-1 data-[state=active]:flex">
            <CampaignsTab ads={ads} entries={entries} reports={reports} planning={planning} advertiserId={advertiserId} onShowAdvertisers={() => setTab('advertisers')} />
          </TabsContent>
          <TabsContent value="advertisers" className="min-h-0 flex-1 data-[state=active]:flex">
            <AdvertisersTab ads={ads} onShowCampaigns={id => {
              setAdvertiserId(id);
              setTab('campaigns');
            }} />
          </TabsContent>
          <TabsContent value="overview" className="min-h-0 flex-1 data-[state=active]:flex">
            <OverviewTab ads={ads} planning={planning} />
          </TabsContent>
          <TabsContent value="blocks" className="min-h-0 flex-1 data-[state=active]:flex">
            <BlocksTab ads={ads} entries={entries} />
          </TabsContent>
          <TabsContent value="reports" className="min-h-0 flex-1 data-[state=active]:flex">
            <ReportsTab ads={ads} />
          </TabsContent>
          <TabsContent value="settings" className="min-h-0 flex-1 overflow-y-auto">
            <SettingsTab settings={ads.settings} />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
};

const SettingsTab: React.FC<{ settings: AdSettings }> = ({ settings }) => {
  const t = useT();
  const update = (change: Partial<AdSettings>) => adsService.setSettings({ ...settings, ...change });
  const most = MAX_AD_BLOCKS * MAX_BLOCK_ITEMS;
  return (
    <div className="max-w-3xl space-y-4 py-2 text-sm">
      <label className="grid grid-cols-[20rem_auto] items-center gap-2">
        <span className="text-ink-2">{t('ads.settings.maxPerHour')}</span>
        <input type="number" min={1} max={most} className={`${FIELD} w-24`} value={settings.maxPerHour} onChange={event => update({ maxPerHour: whole(event.target.value, 1, most) })} />
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={settings.sectorConflicts} onChange={event => update({ sectorConflicts: event.target.checked })} />
        <span><span className="block">{t('ads.settings.sectorConflicts')}</span><span className="text-xs text-muted">{t('ads.settings.sectorConflictsHelp')}</span></span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={settings.voiceConflicts} onChange={event => update({ voiceConflicts: event.target.checked })} />
        <span><span className="block">{t('ads.settings.voiceConflicts')}</span><span className="text-xs text-muted">{t('ads.settings.voiceConflictsHelp')}</span></span>
      </label>
      <p className="text-muted">{t('ads.settings.help')}</p>
    </div>
  );
};
