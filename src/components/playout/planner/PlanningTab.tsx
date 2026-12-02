import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, Loader2, Square, Trash2, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { formatTime } from '@/lib/playout/model';
import { addDays, calendarWeeks, datesBetween } from '@/lib/playout/planCalendar';
import { DayFormat, DayPlan, HourFormat, PlannedBlock, PlannerData, dateKey, dayFormatOf, dayStart, shortOf } from '@/lib/playout/planner';
import { planRunner } from '@/services/playout/planRunner';
import { plannerService } from '@/services/playout/plannerService';
import { usePlanner } from '@/hooks/usePlanner';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import { DayStrip } from './DayStrip';
import { PlanCalendar } from './PlanCalendar';
import { PlanList } from './PlanList';
import { formatColor } from './formatColor';

const FIELD = 'h-7 rounded border border-rule bg-raise px-1 text-xs text-ink';
/** Less than this too short is not worth a warning, seconds. */
const SHORT_LIMIT = 60;
const dayLabel = (key: string) => new Date(dayStart(key)!).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
const longDayLabel = (key: string) => new Date(dayStart(key)!).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });

const planOne = (date: string, day: DayFormat, plannedBefore: boolean) => {
  const at = Date.now();
  const keepUntil = planRunner.keepUntil(at);
  return plannerService.planDay({
    ...planRunner.context(at),
    date,
    day,
    // What already went into the playlist stays: today, or the first hours of tomorrow
    after: date === dateKey(at) || (plannedBefore && date === dateKey(keepUntil)) ? keepUntil : undefined,
  });
};

/** Plans days ahead, and shows what was planned. */
export const PlanningTab: React.FC<{ planner: PlannerData; formats: HourFormat[]; onShowFormat: (formatId: string) => void; onShowDays: () => void }> = ({ planner, formats, onShowFormat, onShowDays }) => {
  const t = useT();
  const { toast } = useToast();
  const { dates, auto } = usePlanner();
  const [now, setNow] = useState(() => Date.now());
  const today = dateKey(now);
  const weeks = useMemo(() => calendarWeeks(today), [today]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set([today]));
  const [other, setOther] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(today);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  /** The day that is being planned, and how many are done. */
  const [busy, setBusy] = useState<{ date: string; done: number; total: number } | null>(null);
  const stop = useRef(false);
  const blockRefs = useRef(new Map<number, HTMLElement>());
  const [shownBlock, setShownBlock] = useState<{ start: number } | null>(null);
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

  // Once the block has been drawn open
  useEffect(() => {
    if (shownBlock) blockRefs.current.get(shownBlock.start)?.scrollIntoView({ block: 'start' });
  }, [shownBlock]);

  const dayOf = (date: string) => planner.days.find(day => day.id === other[date]) ?? dayFormatOf(planner, date);
  const chosen = [...selected].filter(date => date >= today).sort();
  const ready = chosen.filter(date => dayOf(date));

  const problemText = (problem: string) => (problem === 'no-format' ? t('planner.noDayFormat') : problem === 'Nothing could be planned' ? t('planner.nothing') : problem);

  const run = async () => {
    const problems: string[] = [];
    const failed: string[] = [];
    let done = 0;
    stop.current = false;
    for (const [i, date] of ready.entries()) {
      if (stop.current) break;
      setBusy({ date, done: i, total: ready.length });
      try {
        await planOne(date, dayOf(date)!, planned.has(date));
        setOpen(date);
        done++;
      } catch (error) {
        failed.push(date);
        problems.push(`${dayLabel(date)}: ${problemText(error instanceof Error ? error.message : String(error))}`);
      }
    }
    setBusy(null);
    // What went wrong stays selected
    if (failed.length) setSelected(new Set(failed));
    if (problems.length) toast({ title: t('planner.failed'), description: problems.join(' · '), variant: 'destructive' });
    else toast({ title: t('planner.daysPlanned', { count: done }) });
  };

  const blocks = plan?.date === open ? plan.blocks : [];
  const midnight = dayStart(open)!;
  const share = (at: number) => (at - midnight) / (dayStart(open, 1)! - midnight);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
      <div className="flex shrink-0 flex-wrap gap-x-10 gap-y-2">
        <label className="flex items-center gap-3">
          <Switch checked={planner.play} onCheckedChange={play => plannerService.setOptions({ play })} aria-label={t('planner.play')} />
          <span>{t('planner.play')}<span className="block text-xs text-muted">{t('planner.playHelp')}</span></span>
        </label>
        <label className="flex items-center gap-3">
          <Switch checked={planner.autoPlan} onCheckedChange={autoPlan => plannerService.setOptions({ autoPlan })} aria-label={t('planner.autoPlan')} />
          <span>{t('planner.autoPlan')}<span className="block text-xs text-muted">{t('planner.autoPlanHelp')}</span></span>
        </label>
      </div>
      {auto?.problem && (
        <p role="alert" className="flex shrink-0 items-center gap-2 rounded border border-warn bg-warn-soft px-2 py-1 text-xs">
          <AlertTriangle size={14} className="shrink-0 text-warn" />
          {t('planner.autoFailed', { date: dayLabel(auto.date), message: problemText(auto.problem) })}
        </p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[20rem_minmax(0,1fr)] grid-rows-2 gap-4 xl:grid-cols-[20rem_22rem_minmax(0,1fr)] xl:grid-rows-1">
        <div className="flex min-h-0 flex-col gap-2">
          <PlanCalendar
            weeks={weeks}
            today={today}
            open={open}
            selected={selected}
            planned={planned}
            hasFormat={date => !!dayOf(date)}
            disabled={busy !== null}
            onOpen={setOpen}
            onSelect={setSelected}
          />
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1.5"><span className="h-1 w-4 rounded-full bg-ok" /> {t('planner.planned')}</span>
            <span className="flex items-center gap-1.5"><span className="h-1 w-4 rounded-full border border-rule-2" /> {t('planner.toPlan')}</span>
            <Button type="button" variant="outline" className="ml-auto h-7 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2" disabled={busy !== null} onClick={() => setSelected(new Set(datesBetween(addDays(today, 1), addDays(today, 7))))}>{t('planner.nextWeek')}</Button>
          </div>
        </div>

        <div className="col-start-1 row-start-2 flex min-h-0 flex-col gap-2 xl:col-start-2 xl:row-start-1">
          <div className="min-h-0 flex-1 overflow-y-auto rounded border border-rule">
            <table className="w-full table-fixed text-left">
              <thead className="sticky top-0 z-10 bg-paper-2 text-xs text-muted">
                <tr className="border-b border-rule">
                  <th scope="col" className="w-24 px-2 py-1.5 font-normal">{t('planner.date')}</th>
                  <th scope="col" className="px-1 py-1 font-normal">
                    {chosen.length > 1 && planner.days.length > 0 ? (
                      <select
                        className={`${FIELD} w-full`}
                        value=""
                        disabled={busy !== null}
                        aria-label={t('planner.dayForAll')}
                        onChange={event => setOther(all => ({ ...all, ...Object.fromEntries(chosen.map(date => [date, event.target.value])) }))}
                      >
                        <option value="" disabled>{t('planner.dayForAll')}</option>
                        {planner.days.map(day => <option key={day.id} value={day.id}>{day.name}</option>)}
                      </select>
                    ) : t('planner.dayFormat')}
                  </th>
                  <th scope="col" className="w-16 py-1"><span className="sr-only">{t('planner.status')}</span></th>
                </tr>
              </thead>
              <tbody>
                {chosen.map(date => (
                  <tr key={date} className={`border-b border-rule ${date === open ? 'bg-raise-2' : 'odd:bg-raise/40 hover:bg-raise'}`}>
                    <td className="p-0"><button type="button" aria-current={date === open} className="w-full px-2 py-1.5 text-left tabular-nums" onClick={() => setOpen(date)}>{dayLabel(date)}</button></td>
                    <td className="px-1">
                      <select
                        className={`${FIELD} w-full ${dayOf(date) ? '' : 'text-muted'}`}
                        value={dayOf(date)?.id ?? ''}
                        disabled={busy !== null}
                        aria-label={t('planner.dayFor', { date: dayLabel(date) })}
                        onChange={event => setOther(all => ({ ...all, [date]: event.target.value }))}
                      >
                        <option value="" disabled>{t('planner.noDayFormat')}</option>
                        {planner.days.map(day => <option key={day.id} value={day.id}>{day.name}</option>)}
                      </select>
                    </td>
                    <td className="pr-1">
                      <span className="flex items-center justify-end gap-1">
                        {busy?.date === date ? <Loader2 size={14} className="animate-spin" aria-label={t('planner.busy')} />
                          : planned.has(date) && <span title={t('planner.planned')}><Check size={14} className="text-ok" aria-label={t('planner.planned')} /></span>}
                        <button
                          type="button"
                          className="flex h-7 w-7 items-center justify-center rounded text-muted hover:text-ink disabled:opacity-40"
                          disabled={busy !== null}
                          title={t('planner.unselect', { date: dayLabel(date) })}
                          aria-label={t('planner.unselect', { date: dayLabel(date) })}
                          onClick={() => setSelected(new Set(chosen.filter(other => other !== date)))}
                        >
                          <X size={14} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {chosen.length === 0 && <p className="p-6 text-center text-muted">{t('planner.selectHint')}</p>}
            {planner.days.length === 0 && (
              <p className="p-4 text-center text-muted">
                {t('planner.emptyDays')}
                <Button type="button" variant="outline" className="mx-auto mt-3 flex h-8 border-rule bg-raise text-ink hover:bg-raise-2" onClick={onShowDays}>{t('planner.tab.days')}</Button>
              </p>
            )}
          </div>
          {busy ? (
            <div className="flex h-8 shrink-0 items-center gap-2" role="status">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs text-muted">{t('planner.progress', { date: dayLabel(busy.date), number: busy.done + 1, total: busy.total })}</div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-raise-2"><div className="h-full bg-ok" style={{ width: `${(busy.done / busy.total) * 100}%` }} /></div>
              </div>
              <Button type="button" variant="outline" className="h-8 gap-1 border-rule bg-raise px-2 text-ink hover:bg-raise-2" onClick={() => { stop.current = true; }}><Square size={12} /> {t('planner.stop')}</Button>
            </div>
          ) : (
            <div className="flex h-8 shrink-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{chosen.length > ready.length ? t('planner.someWithout') : ''}</span>
              <Button
                type="button"
                className="h-8 gap-1"
                disabled={!ready.length}
                onClick={() => (ready.some(date => planned.has(date)) ? setConfirm('again') : void run())}
              >
                <Wand2 size={14} /> {t('planner.planDays', { count: ready.length })}
              </Button>
            </div>
          )}
        </div>

        <div className="col-start-2 row-span-2 row-start-1 flex min-h-0 min-w-0 flex-col gap-2 xl:col-start-3 xl:row-span-1">
          <div className="flex min-h-8 shrink-0 items-center gap-3">
            <h3 className="shrink-0 font-medium">{longDayLabel(open)}</h3>
            {blocks.length > 0 && plan && (
              <>
                <span className="min-w-0 truncate text-muted">{t('planner.planInfo', { name: plan.dayName, count: blocks.reduce((sum, block) => sum + block.items.length, 0), date: new Date(plan.plannedAt).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) })}</span>
                <button type="button" className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink" disabled={busy !== null} title={t('planner.deleteDay')} aria-label={t('planner.deleteDay')} onClick={() => setConfirm('delete')}><Trash2 size={14} /></button>
              </>
            )}
          </div>
          {blocks.length > 0 && (
            <DayStrip
              label={longDayLabel(open)}
              now={open === today ? share(now) : undefined}
              blocks={blocks.map(block => ({
                key: String(block.start),
                from: share(block.start),
                to: share(block.until),
                color: formatColor(formats, block.formatId),
                label: block.formatName || t('planner.noFormat'),
                title: `${clock(block.start)}–${clock(block.until)} ${block.formatName || t('planner.noFormat')}`,
                warn: shortOf(block) > SHORT_LIMIT || block.skipped.length > 0,
                onClick: () => setShownBlock({ start: block.start }),
              }))}
            />
          )}
          <div className="min-h-0 flex-1 overflow-y-auto rounded border border-rule" aria-label={t('planner.tab.planning')}>
            {blocks.length === 0 && <p className="p-8 text-center text-muted">{t('planner.notPlanned')}</p>}
            {blocks.map(block => (
              <BlockView
                key={`${open} ${block.start} ${shownBlock?.start === block.start}`}
                ref={el => {
                  if (el) blockRefs.current.set(block.start, el);
                  else blockRefs.current.delete(block.start);
                }}
                block={block}
                color={formatColor(formats, block.formatId)}
                current={shownBlock?.start === block.start || (block.start <= now && block.until > now)}
                onShow={() => onShowFormat(block.formatId)}
              />
            ))}
          </div>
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
const BlockView: React.FC<{ ref: React.Ref<HTMLDivElement>; block: PlannedBlock; color: string | undefined; current: boolean; onShow: () => void }> = ({ ref, block, color, current, onShow }) => {
  const t = useT();
  const [open, setOpen] = useState(current || block.skipped.length > 0);
  const short = shortOf(block);
  return (
    <div ref={ref} className="border-b border-rule">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="sticky top-0 flex w-full items-center gap-3 border-l-4 border-l-rule-2 bg-raise px-2 py-1.5 text-left" style={{ borderLeftColor: color }}>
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
