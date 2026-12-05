import React, { useMemo, useState } from 'react';
import { FileDown, Printer, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import type { AdsData } from '@/lib/playout/ads';
import { ReportTable, airedOf, airedWhole, plannedSpots, proofSummary, reportCsvRows, reportHtml } from '@/lib/playout/adsReport';
import { formatTime } from '@/lib/playout/model';
import { dateKey } from '@/lib/playout/planner';
import { adsService } from '@/services/playout/adsService';
import { getLanguage } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import { FIELD, OUTLINE, printHtml, showDate, showTime } from './format';

type Kind = 'proof' | 'plan';

/** Reports for advertisers: proof of broadcast from the as-run log, or what is planned for a campaign. */
export const ReportsTab: React.FC<{ ads: AdsData }> = ({ ads }) => {
  const t = useT();
  const { toast } = useToast();
  const [today] = useState(() => dateKey(Date.now()));
  const [kind, setKind] = useState<Kind>('proof');
  const [advertiserId, setAdvertiserId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [from, setFrom] = useState(() => `${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [table, setTable] = useState<ReportTable | null>(null);
  const [busy, setBusy] = useState(false);
  const advertisers = useMemo(() => [...ads.advertisers].sort((a, b) => a.name.localeCompare(b.name)), [ads.advertisers]);
  const campaigns = useMemo(
    () => ads.campaigns.filter(c => !advertiserId || c.advertiserId === advertiserId).sort((a, b) => a.name.localeCompare(b.name)),
    [ads.campaigns, advertiserId],
  );
  const campaign = ads.campaigns.find(c => c.id === campaignId);
  const advertiser = ads.advertisers.find(a => a.id === (campaign?.advertiserId ?? advertiserId));
  const yes = t('ads.report.yes');
  const no = t('ads.report.no');

  const make = async () => {
    setBusy(true);
    try {
      if (kind === 'plan') {
        if (!campaign) return;
        const spots = plannedSpots(campaign, await adsService.daysOf(campaign), ads);
        setTable({
          title: t('ads.report.planTitle', { name: campaign.name }),
          lines: [
            t('ads.report.advertiser', { name: advertiser?.name ?? '' }),
            t('ads.report.period', { from: showDate(campaign.from), to: showDate(campaign.until) }),
            t('ads.report.plannedCount', { count: spots.length, total: campaign.total }),
          ],
          columns: [t('ads.report.date'), t('ads.report.time'), t('ads.report.block'), t('ads.report.spot'), t('ads.report.seconds')],
          rows: spots.map(s => [showDate(s.date), showTime(s.at), s.block, s.title, s.seconds]),
        });
      } else {
        const all = await adsService.aired(from <= to ? from : to, from <= to ? to : from);
        const lines = airedOf(all, { campaign, advertiser: campaign ? undefined : advertiser?.name });
        setTable({
          title: t('ads.report.proofTitle'),
          lines: [
            ...(advertiser ? [t('ads.report.advertiser', { name: advertiser.name })] : []),
            ...(campaign ? [t('ads.report.campaign', { name: campaign.name })] : []),
            t('ads.report.period', { from: showDate(from), to: showDate(to) }),
            ...proofSummary(lines).map(s => t('ads.report.summary', { name: s.campaign || '?', count: s.aired, whole: s.whole, time: formatTime(s.seconds) })),
          ],
          columns: [t('ads.report.date'), t('ads.report.time'), t('ads.report.campaignColumn'), t('ads.report.spot'), t('ads.report.block'), t('ads.report.length'), t('ads.report.played'), t('ads.report.whole')],
          rows: lines.map(line => [
            showDate(dateKey(line.at)), showTime(line.at), line.campaign, `${line.title}${line.kind === 'reminder' ? ` (${t('ads.overview.reminder')})` : ''}`,
            line.block, line.length ?? '', line.played, airedWhole(line) ? yes : no,
          ]),
        });
      }
    } catch (error) {
      toast({ title: t('ads.report.failed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    if (!table) return;
    const saved = await window.electronAPI?.catalog?.exportCsv(table.title, reportCsvRows(table)).catch(() => false);
    if (saved) toast({ title: t('ads.report.saved') });
  };
  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setTable(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">{t('ads.report.kind')}
          <select className={FIELD} value={kind} onChange={event => reset(setKind)(event.target.value as Kind)}>
            <option value="proof">{t('ads.report.proof')}</option>
            <option value="plan">{t('ads.report.plan')}</option>
          </select>
        </label>
        <label className="grid gap-1">{t('ads.campaign.advertiser')}
          <select className={FIELD} value={advertiserId} onChange={event => {
            reset(setAdvertiserId)(event.target.value);
            setCampaignId('');
          }}>
            <option value="">{t('ads.report.all')}</option>
            {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t('ads.report.campaignColumn')}
          <select className={FIELD} value={campaignId} onChange={event => reset(setCampaignId)(event.target.value)}>
            {kind === 'proof' ? <option value="">{t('ads.report.all')}</option> : <option value="">{t('ads.overview.chooseCampaign')}</option>}
            {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {kind === 'proof' && (
          <>
            <label className="grid gap-1">{t('ads.campaign.from')}<input type="date" className={FIELD} value={from} onChange={event => event.target.value && reset(setFrom)(event.target.value)} /></label>
            <label className="grid gap-1">{t('ads.campaign.until')}<input type="date" className={FIELD} value={to} onChange={event => event.target.value && reset(setTo)(event.target.value)} /></label>
          </>
        )}
        <Button type="button" className="h-8 gap-1" disabled={busy || (kind === 'plan' && !campaign)} onClick={() => void make()}><Search size={14} /> {t('ads.report.make')}</Button>
        {table && (
          <span className="ml-auto flex gap-1">
            <Button type="button" variant="outline" className={OUTLINE} onClick={() => void exportCsv()}><FileDown size={14} /> CSV</Button>
            <Button type="button" variant="outline" className={OUTLINE} onClick={() => printHtml(reportHtml(table, getLanguage()))} title={t('ads.report.printHelp')}><Printer size={14} /> {t('ads.report.print')}</Button>
          </span>
        )}
      </div>
      <p className="text-xs text-muted">{t(kind === 'proof' ? 'ads.report.proofHelp' : 'ads.report.planHelp')}</p>
      {table && (
        <div className="min-h-0 flex-1 overflow-y-auto rounded border border-rule p-3">
          <h3 className="text-base font-medium">{table.title}</h3>
          {table.lines.map((line, i) => <p key={i} className="text-ink-2">{line}</p>)}
          {table.rows.length ? (
            <table className="mt-3 w-full">
              <thead>
                <tr className="border-b border-rule text-left text-xs text-muted">{table.columns.map(c => <th key={c} className="px-2 py-1 font-normal">{c}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i} className="border-b border-rule">
                    {row.map((cell, j) => <td key={j} className={`px-2 py-1 ${typeof cell === 'number' ? 'text-right font-mono tabular-nums' : ''}`}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="mt-3 text-muted">{t('ads.report.none')}</p>}
        </div>
      )}
    </div>
  );
};
