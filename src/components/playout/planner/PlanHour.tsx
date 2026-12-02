import React, { useState } from 'react';
import { ListPlus, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { FixedMode, fixedTimeAt, formatTime, parseTimeOfDay } from '@/lib/playout/model';
import { HourFormat, HourPlan } from '@/lib/playout/planner';
import { playoutService } from '@/services/playout/playoutService';
import { planRunner } from '@/services/playout/planRunner';
import { plannerService } from '@/services/playout/plannerService';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import { PlanList } from './PlanList';

const FIELD = 'h-8 rounded border border-rule bg-raise px-2 text-sm text-ink';
const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const nextHour = () => `${String((new Date().getHours() + 1) % 24).padStart(2, '0')}:00`;
const MODES = ['none', 'soft', 'hard'] as const;

/** Plans an hour with a format, shows what came out, and puts it in the playlist. */
export const PlanHour: React.FC<{ format: HourFormat; onShowLine: (id: string) => void; onPlanned: () => void }> = ({ format, onShowLine, onPlanned }) => {
  const t = useT();
  const { toast } = useToast();
  const [time, setTime] = useState(nextHour);
  const [minutes, setMinutes] = useState(60);
  const [mode, setMode] = useState<typeof MODES[number]>('none');
  const [plan, setPlan] = useState<{ result: HourPlan; format: HourFormat } | null>(null);
  const [busy, setBusy] = useState(false);
  const start = parseTimeOfDay(time);
  // Changed since: what is shown is no longer what the format says
  const outdated = plan !== null && plan.format !== format;

  const run = async () => {
    const start = fixedTimeAt(time, Date.now(), 0);
    if (start === null) return;
    setBusy(true);
    try {
      const result = await plannerService.plan({
        ...planRunner.context(),
        format,
        start,
        until: start + minutes * 60_000,
        fixed: mode === 'none' ? undefined : (mode as FixedMode),
      });
      setPlan({ result, format });
    } catch (error) {
      toast({ title: t('planner.failed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const insert = () => {
    if (!plan) return;
    playoutService.insertPlaylist(plan.result.items.map(planned => planned.item), 'append');
    toast({ title: t('playlists.added', { count: plan.result.items.length }) });
    setPlan(null);
    onPlanned();
  };

  const reset = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPlan(null);
  };
  const relaxed = plan?.result.items.filter(planned => planned.choice?.relaxed.length).length ?? 0;
  const gap = plan ? Math.round((plan.result.target - plan.result.end) / 1000) : 0;

  return (
    <section className="flex max-h-[38%] shrink-0 flex-col gap-2 border-t border-rule pt-3" aria-label={t('planner.planHour')}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 text-ink-2">{t('planner.start')}
          <input type="text" maxLength={8} placeholder="14:00" aria-invalid={start === null} className={`${FIELD} w-20 ${start === null ? 'border-bad' : ''}`} value={time} onChange={event => reset(setTime)(event.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-ink-2">{t('planner.minutes')}
          <input type="number" min={1} max={240} className={`${FIELD} w-20`} value={minutes} onChange={event => reset(setMinutes)(Math.min(240, Math.max(1, Math.round(Number(event.target.value)) || 1)))} />
        </label>
        <select className={FIELD} value={mode} aria-label={t('planner.mode')} onChange={event => reset(setMode)(event.target.value as typeof mode)}>
          {MODES.map(value => <option key={value} value={value}>{t(`planner.mode.${value}`)}</option>)}
        </select>
        <Button type="button" className="h-8 gap-1" disabled={busy || !format.lines.length || start === null} onClick={() => void run()}><Wand2 size={14} /> {plan ? t('planner.again') : t('planner.plan')}</Button>
        {plan && (
          <>
            <span className="text-muted">
              {t('planner.result', { count: plan.result.items.length, end: clock(plan.result.end) })}
              {gap > 0 && <span className="text-warn"> · {t('planner.short', { time: formatTime(gap) })}</span>}
              {relaxed > 0 && <span className="text-warn"> · {t('planner.relaxedCount', { count: relaxed })}</span>}
            </span>
            <Button type="button" className="ml-auto h-8 gap-1" disabled={outdated || !plan.result.items.length} title={outdated ? t('planner.outdated') : undefined} onClick={insert}><ListPlus size={14} /> {t('planner.toPlaylist')}</Button>
          </>
        )}
      </div>
      {plan && (
        <div className={`min-h-0 flex-1 overflow-y-auto rounded border border-rule text-sm ${outdated ? 'opacity-50' : ''}`}>
          <PlanList items={plan.result.items} skipped={plan.result.skipped} onShow={onShowLine} />
        </div>
      )}
    </section>
  );
};
