import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import {
  AD_PLACEMENTS, AD_POSITIONS, AdsData, Campaign, CampaignReport, CampaignSpot, Conflict, MAX_CAMPAIGNS, MAX_RUN_DAYS, MAX_SPOTS, availability, campaignDates,
} from '@/lib/playout/ads';
import { MAX_NAME, fullWeek } from '@/lib/playout/catalog';
import { formatTime, moveItem, newId } from '@/lib/playout/model';
import { addDays } from '@/lib/playout/planCalendar';
import { dateKey } from '@/lib/playout/planner';
import { adsService } from '@/services/playout/adsService';
import { planRunner } from '@/services/playout/planRunner';
import { useT } from '@/i18n/useT';
import { WeekMatrix } from '../databank/WeekMatrix';
import { AudioPicker } from './shared';
import { FIELD, LIST_ITEM, OUTLINE, SMALL, showDate, whole } from './format';

type Show = 'running' | 'ended' | 'all';
const CONFLICTS: Conflict[] = ['full', 'length', 'hour', 'sector', 'voice', 'position', 'campaign'];

/** Campaigns: what an advertiser booked, where it may go, and planning it. */
export const CampaignsTab: React.FC<{ ads: AdsData; entries: LibraryEntry[]; reports?: CampaignReport[]; planning: boolean; advertiserId: string | null; onShowAdvertisers: () => void }> = ({
  ads, entries, reports, planning, advertiserId, onShowAdvertisers,
}) => {
  const t = useT();
  const { toast } = useToast();
  const [now] = useState(() => Date.now());
  const today = dateKey(now);
  const [show, setShow] = useState<Show>('running');
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const names = useMemo(() => new Map(ads.advertisers.map(a => [a.id, a.name])), [ads.advertisers]);
  const list = useMemo(() => ads.campaigns
    .filter(c => (show === 'all' || (show === 'running' ? c.until >= today : c.until < today)) && (!advertiserId || c.advertiserId === advertiserId))
    .sort((a, b) => (a.until < b.until ? -1 : a.until > b.until ? 1 : a.name.localeCompare(b.name))), [ads.campaigns, show, today, advertiserId]);
  const campaign = ads.campaigns.find(c => c.id === chosen) ?? list[0];

  const plan = async (ids?: string[]) => {
    try {
      const done = await adsService.plan(ids, planRunner.keepUntil());
      const short = done.filter(r => r.planned < r.wanted).length;
      toast({ title: t('ads.planned', { count: done.length }), description: short ? t('ads.plannedShort', { count: short }) : undefined, variant: short ? 'destructive' : undefined });
    } catch (error) {
      toast({ title: t('ads.planFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };
  const add = (from?: Campaign) => {
    const advertiser = from?.advertiserId ?? advertiserId ?? ads.advertisers[0]?.id;
    if (!advertiser) {
      onShowAdvertisers();
      return;
    }
    const id = newId('cmp');
    adsService.saveCampaign(from
      ? { ...from, id, name: t('ads.copyName', { name: from.name }).slice(0, 120) }
      : {
        id, name: t('ads.campaign.newName'), advertiserId: advertiser, voices: [], position: 'none', placement: 'spread',
        from: today, until: addDays(today, 27), skip: [], total: 4 * 28, hours: fullWeek(), blocks: [], spots: [],
      });
    setShow('running');
    setChosen(id);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-72 shrink-0 flex-col gap-2 border-r border-rule pr-3">
        <div className="flex gap-1">
          <select className={`${FIELD} min-w-0 flex-1`} value={show} aria-label={t('ads.campaign.show')} onChange={event => setShow(event.target.value as Show)}>
            {(['running', 'ended', 'all'] as const).map(value => <option key={value} value={value}>{t(`ads.campaign.show.${value}`)}</option>)}
          </select>
        </div>
        {advertiserId && <p className="text-xs text-muted">{t('ads.campaign.of', { name: names.get(advertiserId) ?? '' })}</p>}
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t('ads.tab.campaigns')}>
          {list.map(c => {
            const report = reports?.find(r => r.campaignId === c.id);
            return (
              <li key={c.id}>
                <button type="button" aria-current={c.id === campaign?.id} onClick={() => setChosen(c.id)} className={`${LIST_ITEM(c.id === campaign?.id)} flex-col items-stretch gap-0`}>
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    {report && report.planned < report.wanted && <span className="shrink-0 text-xs text-warn" title={t('ads.campaign.short')}>−{report.wanted - report.planned}</span>}
                  </span>
                  <span className="truncate text-xs text-muted">{names.get(c.advertiserId) ?? '?'} · {showDate(c.from)} – {showDate(c.until)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" className={OUTLINE} disabled={ads.campaigns.length >= MAX_CAMPAIGNS} onClick={() => add()}><Plus size={14} /> {t('ads.add')}</Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!campaign || ads.campaigns.length >= MAX_CAMPAIGNS} onClick={() => add(campaign)} title={t('ads.copy')} aria-label={t('ads.copy')}><Copy size={14} /></Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!campaign} onClick={() => setRemoving(true)} title={t('ads.remove')} aria-label={t('ads.remove')}><Trash2 size={14} /></Button>
          <Button type="button" className="ml-auto h-8 gap-1 px-2 text-xs" disabled={planning || !ads.blocks.length} onClick={() => void plan()} title={t('ads.planAllHelp')}><Wand2 size={14} /> {t('ads.planAll')}</Button>
        </div>
      </div>
      {campaign
        ? <CampaignEditor key={campaign.id} now={now} campaign={campaign} ads={ads} entries={entries} report={reports?.find(r => r.campaignId === campaign.id)} planning={planning} onPlan={() => void plan([campaign.id])} />
        : <p className="flex-1 p-8 text-center text-sm text-muted">{ads.advertisers.length ? t('ads.campaign.empty') : t('ads.campaign.noAdvertisers')}</p>}
      <ConfirmDialog
        open={removing && !!campaign}
        title={t('ads.campaign.removeTitle')}
        description={<p>{t('ads.campaign.removeText', { name: campaign?.name ?? '' })}</p>}
        confirmLabel={t('ads.remove')}
        onConfirm={() => {
          if (campaign) void adsService.removeCampaign(campaign.id, planRunner.keepUntil());
          setRemoving(false);
        }}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
};

const CampaignEditor: React.FC<{ now: number; campaign: Campaign; ads: AdsData; entries: LibraryEntry[]; report?: CampaignReport; planning: boolean; onPlan: () => void }> = ({
  now, campaign, ads, entries, report, planning, onPlan,
}) => {
  const t = useT();
  const [name, setName] = useState(campaign.name);
  const [agency, setAgency] = useState(campaign.agency ?? '');
  const [voices, setVoices] = useState([campaign.voices[0] ?? '', campaign.voices[1] ?? '']);
  const [skip, setSkip] = useState('');
  const update = (change: Partial<Campaign>) => adsService.saveCampaign({ ...campaign, ...change });
  const days = campaignDates(campaign).length;
  const free = useMemo(() => availability(campaign, ads.blocks, now), [campaign, ads.blocks, now]);
  const perDay = days ? Math.round(campaign.total / days) : 0;
  const longest = Math.max(0, ...campaign.spots.map(s => s.duration + (s.reminder?.duration ?? 0)));
  const setPeriod = (from: string, until: string) => {
    if (!from || !until) return;
    const end = until < from ? from : until > addDays(from, MAX_RUN_DAYS - 1) ? addDays(from, MAX_RUN_DAYS - 1) : until;
    update({ from, until: end, skip: campaign.skip.filter(date => date >= from && date <= end) });
  };
  const setSpot = (i: number, spot: CampaignSpot | undefined) =>
    update({ spots: spot ? campaign.spots.map((s, j) => (j === i ? spot : s)) : campaign.spots.filter((_, j) => j !== i) });

  return (
    <div className="min-w-0 flex-1 space-y-5 overflow-y-auto pl-4 text-sm">
      <section className="grid max-w-4xl grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="col-span-2 grid gap-1">{t('ads.name')}
          <Input value={name} maxLength={120} onChange={event => setName(event.target.value)} onBlur={() => (name.trim() ? update({ name: name.trim() }) : setName(campaign.name))} className="h-8 border-rule bg-raise text-ink" />
        </label>
        <label className="grid gap-1">{t('ads.campaign.advertiser')}
          <select className={FIELD} value={campaign.advertiserId} onChange={event => update({ advertiserId: event.target.value })}>
            {!ads.advertisers.some(a => a.id === campaign.advertiserId) && <option value={campaign.advertiserId}>?</option>}
            {[...ads.advertisers].sort((a, b) => a.name.localeCompare(b.name)).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t('ads.campaign.agency')}
          <Input value={agency} maxLength={120} onChange={event => setAgency(event.target.value)} onBlur={() => update({ agency: agency.trim() || undefined })} className="h-8 border-rule bg-raise text-ink" />
        </label>
        {[0, 1].map(i => (
          <label key={i} className="grid gap-1" title={t('ads.campaign.voiceHelp')}>{t('ads.campaign.voice', { number: i + 1 })}
            <Input
              value={voices[i]}
              maxLength={MAX_NAME}
              onChange={event => setVoices(voices.map((v, j) => (j === i ? event.target.value : v)))}
              onBlur={() => update({ voices: voices.map(v => v.trim()).filter(Boolean) })}
              className="h-8 border-rule bg-raise text-ink"
            />
          </label>
        ))}
        <label className="grid gap-1">{t('ads.campaign.position')}
          <select className={FIELD} value={campaign.position} onChange={event => update({ position: event.target.value as Campaign['position'] })}>
            {AD_POSITIONS.map(p => <option key={p} value={p}>{t(`ads.position.${p}`)}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t('ads.campaign.placement')}
          <select className={FIELD} value={campaign.placement} onChange={event => update({ placement: event.target.value as Campaign['placement'] })}>
            {AD_PLACEMENTS.map(p => <option key={p} value={p}>{t(`ads.placement.${p}`)}</option>)}
          </select>
        </label>
        <p className="col-span-full text-xs text-muted">{t(`ads.placementHelp.${campaign.placement}`)}</p>
      </section>

      <section className="space-y-2">
        <h4 className="font-medium">{t('ads.campaign.period')}</h4>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1">{t('ads.campaign.from')}<input type="date" className={FIELD} value={campaign.from} onChange={event => setPeriod(event.target.value, campaign.until)} /></label>
          <label className="grid gap-1" title={t('ads.campaign.fromHourHelp')}>{t('ads.campaign.fromHour')}
            <select className={FIELD} value={campaign.fromHour ?? 0} onChange={event => update({ fromHour: Number(event.target.value) || undefined })}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </label>
          <label className="grid gap-1">{t('ads.campaign.until')}<input type="date" className={FIELD} value={campaign.until} onChange={event => setPeriod(campaign.from, event.target.value)} /></label>
          <label className="grid gap-1" title={t('ads.campaign.untilHourHelp')}>{t('ads.campaign.untilHour')}
            <select className={FIELD} value={campaign.untilHour ?? 24} onChange={event => update({ untilHour: Number(event.target.value) === 24 ? undefined : Number(event.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h + 1}>{String(h + 1).padStart(2, '0')}:00</option>)}
            </select>
          </label>
          <label className="grid gap-1">{t('ads.campaign.skip')}
            <span className="flex gap-1">
              <input type="date" className={FIELD} min={campaign.from} max={campaign.until} value={skip} onChange={event => setSkip(event.target.value)} />
              <Button type="button" variant="outline" className={OUTLINE} disabled={!skip || skip < campaign.from || skip > campaign.until} onClick={() => {
                update({ skip: [...new Set([...campaign.skip, skip])].sort() });
                setSkip('');
              }}><Plus size={14} /></Button>
            </span>
          </label>
        </div>
        {campaign.skip.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label={t('ads.campaign.skip')}>
            {campaign.skip.map(date => (
              <li key={date} className="flex items-center gap-1 rounded-full bg-raise-2 py-0.5 pl-2 text-xs">
                {showDate(date)}
                <button type="button" className={SMALL} onClick={() => update({ skip: campaign.skip.filter(d => d !== date) })} aria-label={t('ads.clear')}><X size={12} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">{t('ads.campaign.total')}
          <input type="number" min={0} max={100000} className={`${FIELD} w-28`} value={campaign.total} onChange={event => update({ total: whole(event.target.value, 0, 100000) })} />
        </label>
        <label className="grid gap-1" title={t('ads.campaign.perDayHelp')}>{t('ads.campaign.perDay')}
          <input type="number" min={0} max={1000} className={`${FIELD} w-24`} value={perDay} onChange={event => update({ total: whole(event.target.value, 0, 1000) * days })} />
        </label>
        <p className="pb-1.5 text-ink-2">
          {t('ads.campaign.available', { blocks: free.blocks, days: free.days })}
          {free.blocks < campaign.total && campaign.placement !== 'manual' && <span className="text-warn"> · {t('ads.campaign.tooFew')}</span>}
          {longest > 0 && <> · {t('ads.campaign.airtime', { time: formatTime(longest * campaign.total) })}</>}
        </p>
      </section>

      <section className="space-y-2">
        <h4 className="font-medium">{t('ads.campaign.blocks')}</h4>
        <div className="flex flex-wrap gap-3">
          {[...ads.blocks].sort((a, b) => a.offset - b.offset).map(b => (
            <label key={b.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={!campaign.blocks.length || campaign.blocks.includes(b.id)}
                onChange={event => {
                  const all = ads.blocks.map(x => x.id);
                  const now = campaign.blocks.length ? campaign.blocks : all;
                  const next = event.target.checked ? [...now, b.id] : now.filter(id => id !== b.id);
                  update({ blocks: next.length === all.length ? [] : next });
                }}
              />
              {b.name}
            </label>
          ))}
          {!ads.blocks.length && <span className="text-warn">{t('planner.noBreaks')}</span>}
        </div>
        <p className="text-xs text-muted">{t('ads.campaign.hoursHelp')}</p>
        <div className="max-w-4xl"><WeekMatrix week={campaign.hours} onChange={hours => update({ hours })} /></div>
      </section>

      <section className="space-y-2">
        <h4 className="font-medium">{t('ads.campaign.spots')}</h4>
        <p className="text-xs text-muted">{t('ads.campaign.spotsHelp')}</p>
        <ol className="space-y-2">
          {campaign.spots.map((spot, i) => (
            <li key={i} className="grid max-w-5xl grid-cols-[1.5rem_1fr_1fr_auto] items-start gap-2 rounded border border-rule p-2">
              <span className="pt-6 text-right font-mono text-xs text-muted">{i + 1}</span>
              <AudioPicker entries={entries} label={t('ads.campaign.spot')} value={spot} onChange={value => setSpot(i, value ? { ...value, ...(spot.reminder ? { reminder: spot.reminder } : {}) } : undefined)} />
              <AudioPicker entries={entries} label={t('ads.campaign.reminder')} value={spot.reminder} onChange={reminder => setSpot(i, { path: spot.path, title: spot.title, duration: spot.duration, ...(reminder ? { reminder } : {}) })} />
              <span className="flex pt-5">
                <button type="button" className={SMALL} disabled={i === 0} onClick={() => update({ spots: moveItem(campaign.spots, i, i - 1) })} title={t('planner.up')} aria-label={t('planner.up')}><ArrowUp size={14} /></button>
                <button type="button" className={SMALL} disabled={i === campaign.spots.length - 1} onClick={() => update({ spots: moveItem(campaign.spots, i, i + 1) })} title={t('planner.down')} aria-label={t('planner.down')}><ArrowDown size={14} /></button>
              </span>
            </li>
          ))}
        </ol>
        {campaign.spots.length < MAX_SPOTS && (
          <div className="max-w-md">
            <AudioPicker entries={entries} label={t('ads.campaign.addSpot')} onChange={value => value && update({ spots: [...campaign.spots, value] })} />
          </div>
        )}
      </section>

      <section className="flex flex-wrap items-center gap-3 border-t border-rule pt-3">
        <Button type="button" className="h-8 gap-1" disabled={planning || !ads.blocks.length || campaign.placement === 'manual'} onClick={onPlan}><Wand2 size={14} /> {t('ads.campaign.plan')}</Button>
        <span className="text-xs text-muted">{t('ads.campaign.planHelp')}</span>
        {report && (
          <p className={`w-full ${report.planned < report.wanted || report.problem ? 'text-warn' : 'text-ink-2'}`}>
            {report.problem ? t(`ads.problem.${report.problem}`) : t('ads.campaign.result', { planned: report.planned, wanted: report.wanted })}
            {CONFLICTS.filter(c => report.conflicts[c]).map(c => ` · ${t(`ads.conflict.${c}`)}: ${report.conflicts[c]}`).join('')}
          </p>
        )}
      </section>
    </div>
  );
};
