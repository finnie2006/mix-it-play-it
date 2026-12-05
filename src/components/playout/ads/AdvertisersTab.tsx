import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { AdsData, Advertiser, MAX_ADVERTISERS } from '@/lib/playout/ads';
import { newId } from '@/lib/playout/model';
import { adsService } from '@/services/playout/adsService';
import { useT } from '@/i18n/useT';
import { LIST_ITEM, OUTLINE } from './format';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** Advertisers: who they are, and the sectors that keep competitors out of one block. */
export const AdvertisersTab: React.FC<{ ads: AdsData; onShowCampaigns: (advertiserId: string) => void }> = ({ ads, onShowCampaigns }) => {
  const t = useT();
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const list = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return ads.advertisers.filter(a => words.every(word => `${a.name} ${a.contact ?? ''} ${a.sectors.join(' ')}`.toLowerCase().includes(word))).sort(byName);
  }, [ads.advertisers, query]);
  const advertiser = ads.advertisers.find(a => a.id === chosen) ?? list[0];
  const sectors = useMemo(() => [...new Set(ads.advertisers.flatMap(a => a.sectors))].sort(), [ads.advertisers]);

  const add = () => {
    const id = newId('adv');
    adsService.saveAdvertiser({ id, name: t('ads.advertiser.newName'), sectors: [] });
    setQuery('');
    setChosen(id);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-60 shrink-0 flex-col gap-2 border-r border-rule pr-3">
        <Input type="search" value={query} placeholder={t('ads.search')} aria-label={t('ads.search')} onChange={event => setQuery(event.target.value)} className="h-8 border-rule bg-raise text-ink" />
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t('ads.tab.advertisers')}>
          {list.map(a => (
            <li key={a.id}>
              <button type="button" aria-current={a.id === advertiser?.id} onClick={() => setChosen(a.id)} className={LIST_ITEM(a.id === advertiser?.id)}>
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="shrink-0 truncate text-xs text-muted">{a.sectors.join(', ')}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-1">
          <Button type="button" variant="outline" className={OUTLINE} disabled={ads.advertisers.length >= MAX_ADVERTISERS} onClick={add}><Plus size={14} /> {t('ads.add')}</Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!advertiser} onClick={() => setRemoving(true)} title={t('ads.remove')} aria-label={t('ads.remove')}><Trash2 size={14} /></Button>
        </div>
      </div>
      {advertiser
        ? <AdvertiserEditor key={advertiser.id} advertiser={advertiser} sectors={sectors} campaigns={ads.campaigns.filter(c => c.advertiserId === advertiser.id).length} onShowCampaigns={() => onShowCampaigns(advertiser.id)} />
        : <p className="flex-1 p-8 text-center text-sm text-muted">{t('ads.advertiser.empty')}</p>}
      <ConfirmDialog
        open={removing && !!advertiser}
        title={t('ads.advertiser.removeTitle')}
        description={<p>{t('ads.advertiser.removeText', { name: advertiser?.name ?? '' })}</p>}
        confirmLabel={t('ads.remove')}
        onConfirm={() => {
          if (advertiser && !adsService.removeAdvertiser(advertiser.id)) toast({ title: t('ads.advertiser.hasCampaigns'), variant: 'destructive' });
          setRemoving(false);
        }}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
};

const TEXT_FIELDS = [['name', 'ads.name'], ['contact', 'ads.advertiser.contact'], ['phone', 'ads.advertiser.phone'], ['email', 'ads.advertiser.email']] as const;

const AdvertiserEditor: React.FC<{ advertiser: Advertiser; sectors: string[]; campaigns: number; onShowCampaigns: () => void }> = ({ advertiser, sectors, campaigns, onShowCampaigns }) => {
  const t = useT();
  const [draft, setDraft] = useState(advertiser);
  const save = (next: Advertiser) => {
    const name = next.name.trim() || advertiser.name;
    const clean: Advertiser = { id: next.id, name, sectors: next.sectors.map(s => s.trim()).filter(Boolean).slice(0, 2) };
    for (const key of ['contact', 'phone', 'email', 'notes'] as const) {
      const value = next[key]?.trim();
      if (value) clean[key] = value;
    }
    setDraft({ ...next, name });
    adsService.saveAdvertiser(clean);
  };
  const sectorAt = (i: number) => draft.sectors[i] ?? '';
  return (
    <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pl-4 text-sm">
      <div className="grid max-w-2xl grid-cols-2 gap-3">
        {TEXT_FIELDS.map(([key, label]) => (
          <label key={key} className="grid gap-1">{t(label)}
            <Input value={draft[key] ?? ''} maxLength={120} onChange={event => setDraft({ ...draft, [key]: event.target.value })} onBlur={() => save(draft)} className="h-8 border-rule bg-raise text-ink" />
          </label>
        ))}
        {[0, 1].map(i => (
          <label key={i} className="grid gap-1" title={t('ads.advertiser.sectorHelp')}>{t('ads.advertiser.sector', { number: i + 1 })}
            <Input
              value={sectorAt(i)}
              list="ads-sectors"
              maxLength={60}
              onChange={event => {
                const next = [sectorAt(0), sectorAt(1)];
                next[i] = event.target.value;
                setDraft({ ...draft, sectors: next });
              }}
              onBlur={() => save(draft)}
              className="h-8 border-rule bg-raise text-ink"
            />
          </label>
        ))}
        <datalist id="ads-sectors">{sectors.map(sector => <option key={sector} value={sector} />)}</datalist>
        <label className="col-span-2 grid gap-1">{t('ads.advertiser.notes')}
          <Textarea value={draft.notes ?? ''} maxLength={2000} rows={4} onChange={event => setDraft({ ...draft, notes: event.target.value })} onBlur={() => save(draft)} className="border-rule bg-raise text-ink" />
        </label>
      </div>
      <p className="text-xs text-muted">{t('ads.advertiser.sectorHelp')}</p>
      <button type="button" className="text-info hover:underline" onClick={onShowCampaigns}>{t('ads.advertiser.campaigns', { count: campaigns })}</button>
    </div>
  );
};
