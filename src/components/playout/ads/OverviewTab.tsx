import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { AdSchedule, AdsData, AdsDay, breakSeconds, campaignOn, dateSlots, emptyAdsDay, orderBlock } from '@/lib/playout/ads';
import { formatTime } from '@/lib/playout/model';
import { addDays } from '@/lib/playout/planCalendar';
import { dateKey } from '@/lib/playout/planner';
import { adsService } from '@/services/playout/adsService';
import { planRunner } from '@/services/playout/planRunner';
import { useT } from '@/i18n/useT';
import { Fill } from './shared';
import { FIELD, OUTLINE, SMALL, offsetText, showDate, showTime } from './format';

/** One day of the schedule: every block with how full it is, and what is in it; put commercials in or take them out by hand. */
export const OverviewTab: React.FC<{ ads: AdsData; planning: boolean }> = ({ ads, planning }) => {
  const t = useT();
  const { toast } = useToast();
  const [date, setDate] = useState(() => dateKey(Date.now()));
  const [day, setDay] = useState<AdsDay | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState('');

  // Again after planning
  useEffect(() => {
    if (planning) return;
    let current = true;
    void adsService.loadDay(date).then(loaded => current && setDay(loaded ?? emptyAdsDay(date)));
    return () => {
      current = false;
    };
  }, [date, planning]);

  const campaigns = useMemo(() => new Map(ads.campaigns.map(c => [c.id, c])), [ads.campaigns]);
  const blocks = useMemo(() => new Map(ads.blocks.map(b => [b.id, b])), [ads.blocks]);
  const advertisers = useMemo(() => new Map(ads.advertisers.map(a => [a.id, a.name])), [ads.advertisers]);
  const slots = useMemo(() => dateSlots(ads.blocks, date), [ads.blocks, date]);
  const [locked] = useState(() => planRunner.keepUntil());
  const total = day?.blocks.reduce((sum, b) => sum + b.items.length, 0) ?? 0;

  const change = async (next: AdsDay) => {
    setDay(next);
    await adsService.saveDay(next);
  };
  const remove = (blockId: string, hour: number, index: number) => {
    if (!day) return;
    void change({ ...day, blocks: day.blocks.map(b => (b.blockId === blockId && b.hour === hour ? { ...b, items: b.items.filter((_, i) => i !== index) } : b)).filter(b => b.items.length) });
  };
  const add = (key: string) => {
    if (!day) return;
    const slot = slots.find(s => `${s.blockId}@${s.hour}` === key);
    const campaign = campaigns.get(campaignId);
    if (!slot || !campaign) return;
    const copy: AdsDay = JSON.parse(JSON.stringify(day));
    const schedule = new AdSchedule(new Map([[date, copy]]), ads);
    const conflict = schedule.conflict(campaign, slot);
    if (conflict) {
      toast({ title: t('ads.overview.cannot'), description: t(`ads.conflict.${conflict}`), variant: 'destructive' });
      return;
    }
    // The spot that is next in turn on this day
    const turn = copy.blocks.flatMap(b => b.items).filter(i => i.campaignId === campaign.id).length;
    schedule.add(slot, { campaignId: campaign.id, spot: campaign.spots.length ? turn % campaign.spots.length : 0, manual: true });
    const block = schedule.block(slot)!;
    block.items = orderBlock(block.items, campaigns, Math.random);
    setAdding(null);
    void change(copy);
  };
  const choosable = (hour: number) => ads.campaigns
    .filter(c => c.spots.length && campaignOn(c, date, hour))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className={OUTLINE} onClick={() => setDate(addDays(date, -1))} title={t('ads.overview.previous')} aria-label={t('ads.overview.previous')}><ChevronLeft size={14} /></Button>
        <input type="date" className={FIELD} value={date} onChange={event => event.target.value && setDate(event.target.value)} aria-label={t('ads.overview.date')} />
        <Button type="button" variant="outline" className={OUTLINE} onClick={() => setDate(addDays(date, 1))} title={t('ads.overview.next')} aria-label={t('ads.overview.next')}><ChevronRight size={14} /></Button>
        <span className="font-medium">{showDate(date)}</span>
        <span className="text-muted">{t('ads.overview.count', { count: total })}</span>
      </div>
      {!slots.length && <p className="p-8 text-center text-muted">{ads.blocks.length ? t('ads.overview.noBlocks') : t('ads.block.empty')}</p>}
      <ol className="min-h-0 flex-1 overflow-y-auto rounded border border-rule">
        {slots.map(slot => {
          const key = `${slot.blockId}@${slot.hour}`;
          const definition = blocks.get(slot.blockId)!;
          const scheduled = day?.blocks.find(b => b.blockId === slot.blockId && b.hour === slot.hour);
          const items = scheduled?.items ?? [];
          const seconds = scheduled ? breakSeconds(scheduled, definition, campaigns) : 0;
          const past = slot.at <= locked;
          return (
            <li key={key} className={`border-b border-rule px-3 py-2 ${past ? 'opacity-60' : ''}`}>
              <div className="flex items-center gap-3">
                <span className="w-12 shrink-0 font-mono tabular-nums">{showTime(slot.at)}</span>
                <span className="w-40 shrink-0 truncate">{definition.name} <span className="text-xs text-muted">:{offsetText(definition.offset)}</span></span>
                <Fill value={items.length} max={definition.maxItems} label={t('ads.overview.items', { count: items.length, max: definition.maxItems })} />
                <span className="w-16 shrink-0 font-mono text-xs tabular-nums text-muted">{items.length}/{definition.maxItems}</span>
                <span className={`w-28 shrink-0 whitespace-nowrap font-mono text-xs tabular-nums ${definition.maxSeconds && seconds > definition.maxSeconds ? 'text-bad' : 'text-muted'}`}>
                  {formatTime(seconds)}{definition.maxSeconds ? ` / ${formatTime(definition.maxSeconds)}` : ''}
                </span>
                {past
                  ? <span className="ml-auto flex items-center gap-1 text-xs text-muted" title={t('ads.overview.lockedHelp')}><Lock size={12} /> {t('ads.overview.locked')}</span>
                  : (
                    <button type="button" className={`${SMALL} ml-auto`} onClick={() => {
                      setAdding(adding === key ? null : key);
                      setCampaignId('');
                    }} title={t('ads.overview.add')} aria-label={t('ads.overview.add')}><Plus size={14} /></button>
                  )}
              </div>
              {items.length > 0 && (
                <ol className="ml-[3.75rem] mt-1 space-y-0.5">
                  {items.map((item, index) => {
                    const campaign = campaigns.get(item.campaignId);
                    const spot = campaign?.spots[item.spot] ?? campaign?.spots[0];
                    return (
                      <li key={index} className="flex items-center gap-2 text-ink-2">
                        <span className="min-w-0 flex-1 truncate">
                          {campaign ? `${campaign.name} · ${advertisers.get(campaign.advertiserId) ?? '?'}` : `[${item.campaignId}]`}
                          {campaign && campaign.spots.length > 1 && <span className="text-muted"> ({item.spot + 1})</span>}
                          {spot?.reminder && <span className="text-muted"> + {t('ads.overview.reminder')}</span>}
                          {item.manual && <span className="text-xs text-info"> · {t('ads.overview.manual')}</span>}
                        </span>
                        {campaign?.position && campaign.position !== 'none' && <span className="text-xs text-muted">{t(`ads.position.${campaign.position}`)}</span>}
                        <span className="w-12 text-right font-mono text-xs tabular-nums text-muted">{formatTime(spot?.duration ?? 0)}</span>
                        {!past && <button type="button" className={SMALL} onClick={() => remove(slot.blockId, slot.hour, index)} title={t('ads.overview.takeOut')} aria-label={t('ads.overview.takeOut')}><X size={12} /></button>}
                      </li>
                    );
                  })}
                </ol>
              )}
              {adding === key && (
                <div className="ml-[3.75rem] mt-2 flex items-center gap-2">
                  <select className={`${FIELD} min-w-0 flex-1`} value={campaignId} onChange={event => setCampaignId(event.target.value)} aria-label={t('ads.overview.chooseCampaign')}>
                    <option value="">{t('ads.overview.chooseCampaign')}</option>
                    {choosable(slot.hour).map(c => <option key={c.id} value={c.id}>{c.name} · {advertisers.get(c.advertiserId) ?? '?'}</option>)}
                  </select>
                  <Button type="button" className="h-8 px-3 text-xs" disabled={!campaignId} onClick={() => add(key)}>{t('ads.overview.put')}</Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted">{t('ads.overview.help')}</p>
    </div>
  );
};
