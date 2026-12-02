import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Trash2, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { formatTime } from '@/lib/playout/model';
import { DayPlan, PlannedBlock, PlannerData, dateKey, dayFormatOf, dayStart, shortOf } from '@/lib/playout/planner';
import { planRunner } from '@/services/playout/planRunner';
import { plannerService } from '@/services/playout/plannerService';
import { usePlanner } from '@/hooks/usePlanner';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import { PlanList } from './PlanList';

const FIELD = 'h-7 rounded border border-rule bg-raise px-1 text-xs text-ink';
const DAYS_SHOWN = 28;
/** Less than this too short is not worth a warning, seconds. */
const SHORT_LIMIT = 60;
const dayLabel = (key: string) => new Date(dayStart(key)!).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });

/** Plans days ahead, and shows what was planned. */
export const PlanningTab: React.FC<{ planner: PlannerData; onShowFormat: (formatId: string) => void }> = ({ planner, onShowFormat }) => {
  const t = useT();
  const { toast } = useToast();
  const { dates, auto } = usePlanner();
  const [now, setNow] = useState(() => Date.now());
  const today = dateKey(now);
  const shown = useMemo(() => Array.from({ length: DAYS_SHOWN }, (_, i) => dateKey(dayStart(today, i)!)), [today]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [other, setOther] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(today);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'again' | 'delete' | null>(null);
  const planned = useMemo(() => new Set(dates ?? []), [dates]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let current = true;
    plannerService.loadDay(open).then(found => { if (current) setPlan(found); }, () => { if (current) setPlan(null); });
    return () => {
      current = false;
    };
  }, [open, dates]);

  const dayOf = (date: string) => planner.days.find(day => day.id === other[date]) ?? dayFormatOf(planner, date);
  const toggle = (date: string) => setSelected(list => {
    const next = new Set(list);
    if (!next.delete(date)) next.add(date);
    return next;
  });
  const chosen = shown.filter(date => selected.has(date));
  const ready = chosen.filter(date => dayOf(date));

  const problemText = (problem: string) => (problem === 'no-format' ? t('planner.noDayFormat') : problem === 'Nothing could be planned' ? t('planner.nothing') : problem);

  const run = async () => {
    const problems: string[] = [];
    for (const date of ready) {
      setBusy(date);
      try {
        const at = Date.now();
        const keepUntil = planRunner.keepUntil(at);
        await plannerService.planDay({
          ...planRunner.context(at),
          date,
          day: dayOf(date)!,
          // What already went into the playlist stays: today, or the first hours of tomorrow
          after: date === dateKey(at) || (planned.has(date) && date === dateKey(keepUntil)) ? keepUntil : undefined,
        });
        setOpen(date);
      } catch (error) {
        problems.push(`${dayLabel(date)}: ${problemText(error instanceof Error ? error.message : String(error))}`);
      }
    }
    setBusy(null);
    setSelected(new Set());
    if (problems.length) toast({ title: t('planner.failed'), description: problems.join(' · '), variant: 'destructive' });
    else toast({ title: t('planner.daysPlanned', { count: ready.length }) });
  };

  const blocks = plan?.blocks ?? [];
  return (
    <div className="flex min-w-0 flex-1 gap-4 text-sm">
      <div className="flex w-[26rem] shrink-0 flex-col gap-3">
        <label className="flex items-center gap-3">
          <Switch checked={planner.play} onCheckedChange={play => plannerService.setOptions({ play })} aria-label={t('planner.play')} />
          <span>{t('planner.play')}<span className="block text-xs text-muted">{t('planner.playHelp')}</span></span>
        </label>
        <label className="flex items-center gap-3">
          <Switch checked={planner.autoPlan} onCheckedChange={autoPlan => plannerService.setOptions({ autoPlan })} aria-label={t('planner.autoPlan')} />
          <span>{t('planner.autoPlan')}<span className="block text-xs text-muted">{t('planner.autoPlanHelp')}</span></span>
        </label>
        {auto?.problem && (
          <p role="alert" className="flex items-center gap-2 rounded border border-warn bg-warn-soft px-2 py-1 text-xs">
            <AlertTriangle size={14} className="shrink-0 text-warn" />
            {t('planner.autoFailed', { date: dayLabel(auto.date), message: problemText(auto.problem) })}
          </p>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto rounded border border-rule" aria-label={t('planner.dates')}>
          {shown.map(date => (
            <li key={date} className={`flex items-center gap-2 border-b border-rule px-2 py-1 ${date === open ? 'bg-raise-2' : 'hover:bg-raise'}`}>
              <input type="checkbox" checked={selected.has(date)} disabled={busy !== null} onChange={() => toggle(date)} aria-label={t('planner.selectDate', { date: dayLabel(date) })} />
              <button type="button" aria-current={date === open} className="w-24 shrink-0 text-left" onClick={() => setOpen(date)}>{dayLabel(date)}</button>
              <select
                className={`${FIELD} min-w-0 flex-1 ${dayOf(date) ? '' : 'text-muted'}`}
                value={dayOf(date)?.id ?? ''}
                aria-label={t('planner.dayFor', { date: dayLabel(date) })}
                onChange={event => setOther(all => ({ ...all, [date]: event.target.value }))}
              >
                <option value="" disabled>{t('planner.noDayFormat')}</option>
                {planner.days.map(day => <option key={day.id} value={day.id}>{day.name}</option>)}
              </select>
              <span className={`w-20 shrink-0 text-right text-xs ${planned.has(date) ? 'text-ok' : 'text-muted'}`}>
                {busy === date ? t('planner.busy') : planned.has(date) ? t('planner.planned') : '–'}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" className="h-8 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2" disabled={busy !== null} onClick={() => setSelected(new Set(shown.slice(1, 8)))}>{t('planner.nextWeek')}</Button>
          <Button
            type="button"
            className="ml-auto h-8 gap-1"
            disabled={busy !== null || !ready.length}
            title={chosen.length > ready.length ? t('planner.someWithout') : undefined}
            onClick={() => (ready.some(date => planned.has(date)) ? setConfirm('again') : void run())}
          >
            <Wand2 size={14} /> {t('planner.planDays', { count: ready.length })}
          </Button>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex h-8 items-center gap-3">
          <h3 className="font-medium">{dayLabel(open)}</h3>
          {plan && (
            <>
              <span className="text-muted">{t('planner.planInfo', { name: plan.dayName, count: blocks.reduce((sum, block) => sum + block.items.length, 0), date: new Date(plan.plannedAt).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) })}</span>
              <button type="button" className="ml-auto flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink" title={t('planner.deleteDay')} aria-label={t('planner.deleteDay')} onClick={() => setConfirm('delete')}><Trash2 size={14} /></button>
            </>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto rounded border border-rule" aria-label={t('planner.tab.planning')}>
          {!plan && <p className="p-8 text-center text-muted">{t('planner.notPlanned')}</p>}
          {blocks.map(block => (
            <BlockView
              key={`${plan?.date} ${block.start}`}
              block={block}
              current={block.start <= now && block.until > now}
              onShow={() => onShowFormat(block.formatId)}
            />
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'delete' ? t('planner.deleteDay') : t('planner.againTitle')}
        description={<p>{confirm === 'delete' ? t('planner.deleteDayText', { date: dayLabel(open) }) : t('planner.againText')}</p>}
        confirmLabel={confirm === 'delete' ? t('planner.deleteDay') : t('planner.again')}
        onConfirm={() => {
          if (confirm === 'delete') void plannerService.deleteDay(open).catch(error => toast({ title: t('planner.failed'), description: String(error), variant: 'destructive' }));
          else void run();
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
};

/** A block of a planned day; its items are only drawn while it is open. */
const BlockView: React.FC<{ block: PlannedBlock; current: boolean; onShow: () => void }> = ({ block, current, onShow }) => {
  const t = useT();
  const [open, setOpen] = useState(current || block.skipped.length > 0);
  const short = shortOf(block);
  return (
    <div className="border-b border-rule">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 bg-raise px-2 py-1.5 text-left">
        {open ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" />}
        <span className="font-mono tabular-nums">{clock(block.start)}</span>
        <span className="min-w-0 truncate font-medium">{block.formatName || t('planner.noFormat')}</span>
        <span className="text-xs text-muted">{t(`planner.block.${block.mode}`)}</span>
        <span className="ml-auto text-xs text-muted">{t('planner.blockItems', { count: block.items.length })}</span>
        {short > SHORT_LIMIT && <span className="text-xs text-warn">{t('planner.short', { time: formatTime(short) })}</span>}
      </button>
      {open && <PlanList items={block.items} skipped={block.skipped} onShow={onShow} />}
    </div>
  );
};
