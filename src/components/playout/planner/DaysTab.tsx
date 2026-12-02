import React, { useRef, useState } from 'react';
import { Copy, Lock, MoveRight, Plus, Timer, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MAX_NAME } from '@/lib/playout/catalog';
import { formatTimeOfDay, newId, parseTimeOfDay } from '@/lib/playout/model';
import { BLOCK_MODES, BlockMode, DayEntry, DayFormat, HourFormat, MAX_ENTRIES, MAX_FORMATS, PlannerData, blocksOf } from '@/lib/playout/planner';
import { plannerService } from '@/services/playout/plannerService';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';
import { DayStrip } from './DayStrip';
import { formatColor } from './formatColor';

const FIELD = 'h-8 rounded border border-rule bg-raise px-2 text-sm text-ink';
const OUTLINE = 'h-8 gap-1 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2 hover:text-ink';
/** Monday first; 1 January 2024 was a Monday. */
const weekdayName = (i: number, style: 'short' | 'long' = 'short') => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: style });
/** Any day will do, as long as the clock does not change on it. */
const SOME_DAY = '2024-01-01';
const MIDNIGHT = new Date(2024, 0, 1).getTime();
const secondsOf = (at: number) => Math.round((at - MIDNIGHT) / 1000);
const MODE_ICON: Record<BlockMode, typeof Lock> = { slide: MoveRight, soft: Timer, hard: Lock };

/** A day format as blocks of a strip. */
const stripOf = (day: DayFormat, formats: HourFormat[], none: string) =>
  blocksOf(day, SOME_DAY).map(block => {
    const label = formats.find(format => format.id === block.formatId)?.name ?? none;
    const [from, to] = [secondsOf(block.start), secondsOf(block.until)];
    return {
      key: String(from), from: from / 86_400, to: to / 86_400, color: formatColor(formats, block.formatId), label, seconds: from,
      title: `${formatTimeOfDay(from)}–${to === 86_400 ? '24:00' : formatTimeOfDay(to)} ${label}`,
    };
  });
const byTime = (entries: DayEntry[]) => [...entries].sort((a, b) => (parseTimeOfDay(a.time) ?? 0) - (parseTimeOfDay(b.time) ?? 0));

const COLUMNS = 'grid grid-cols-[0.5rem_6.5rem_10rem_minmax(0,1fr)_1.75rem] items-center gap-3 px-2';

const ModeIcon: React.FC<{ mode: BlockMode }> = ({ mode }) => {
  const Icon = MODE_ICON[mode];
  return <Icon size={14} className={`shrink-0 ${mode === 'hard' ? 'text-warn' : 'text-muted'}`} />;
};

/** Day formats: which hour format starts when, and on which weekdays. */
export const DaysTab: React.FC<{ planner: PlannerData; formats: HourFormat[] }> = ({ planner, formats }) => {
  const t = useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const days = [...planner.days].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const day = days.find(d => d.id === chosen) ?? days[0];
  const full = days.length >= MAX_FORMATS;
  const save = (next: DayFormat) => {
    plannerService.saveDayFormat(next);
    setChosen(next.id);
  };
  const withNewIds = (entries: DayEntry[]) => entries.map(entry => ({ ...entry, id: newId('block') }));

  return (
    <>
      <div className="flex w-48 shrink-0 flex-col gap-2 border-r border-rule pr-3">
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t('planner.tab.days')}>
          {days.map(d => (
            <li key={d.id}>
              <button
                type="button"
                aria-current={d.id === day?.id}
                onClick={() => setChosen(d.id)}
                className={`w-full rounded px-2 py-1.5 text-left text-sm ${d.id === day?.id ? 'bg-raise-2 text-ink' : 'text-ink-2 hover:bg-raise'}`}
              >
                <span className="block truncate">{d.name}</span>
                <DayStrip small label={d.name} blocks={stripOf(d, planner.formats, t('planner.noFormat'))} />
                <span className="block text-xs text-muted">{planner.weekdays.flatMap((id, i) => (id === d.id ? [weekdayName(i)] : [])).join(' ')}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-1">
          <Button type="button" variant="outline" className={OUTLINE} disabled={full} onClick={() => save({ id: newId('day'), name: t('planner.newDay'), entries: [] })}><Plus size={14} /> {t('planner.add')}</Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!day || full} title={t('planner.copy')} aria-label={t('planner.copy')} onClick={() => save({ id: newId('day'), name: t('planner.copyName', { name: day.name }).slice(0, MAX_NAME), entries: withNewIds(day.entries) })}><Copy size={14} /></Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!day} title={t('planner.remove')} aria-label={t('planner.remove')} onClick={() => setRemoving(true)}><Trash2 size={14} /></Button>
        </div>
      </div>
      {day
        ? <DayEditor key={day.id} day={day} planner={planner} formats={formats} />
        : <p className="flex-1 p-8 text-center text-sm text-muted">{t('planner.emptyDays')}</p>}
      <ConfirmDialog
        open={removing && !!day}
        title={t('planner.removeTitle')}
        description={<p>{t('planner.removeText', { name: day?.name ?? '' })}</p>}
        confirmLabel={t('planner.remove')}
        onConfirm={() => {
          if (day) plannerService.removeDayFormat(day.id);
          setRemoving(false);
        }}
        onCancel={() => setRemoving(false)}
      />
    </>
  );
};

const DayEditor: React.FC<{ day: DayFormat; planner: PlannerData; formats: HourFormat[] }> = ({ day, planner, formats }) => {
  const t = useT();
  const [name, setName] = useState(day.name);
  const list = useRef<HTMLOListElement>(null);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(24);
  const [mode, setMode] = useState<BlockMode>('soft');
  const [formatId, setFormatId] = useState(formats[0]?.id ?? '');
  const update = (change: Partial<DayFormat>) => plannerService.saveDayFormat({ ...day, ...change });
  const setEntry = (id: string, change: Partial<DayEntry>) => update({ entries: byTime(day.entries.map(entry => (entry.id === id ? { ...entry, ...change } : entry))) });

  /** Every whole hour from one to another; what was there already is replaced. */
  const fillHours = () => {
    const added = Array.from({ length: Math.max(0, to - from) }, (_, i): DayEntry => ({ id: newId('block'), time: formatTimeOfDay((from + i) * 3600), mode, formatId }));
    const times = new Set(added.map(entry => entry.time));
    update({ entries: byTime([...day.entries.filter(entry => !times.has(entry.time)), ...added]).slice(0, MAX_ENTRIES) });
  };
  const add = () => {
    const last = day.entries.at(-1);
    const seconds = last ? Math.min(23 * 3600, (parseTimeOfDay(last.time) ?? 0) + 3600) : 0;
    update({ entries: byTime([...day.entries, { id: newId('block'), time: formatTimeOfDay(seconds), mode: last?.mode ?? 'soft', formatId: last?.formatId ?? formats[0]?.id ?? '' }]) });
  };
  const formatOptions = formats.map(format => <option key={format.id} value={format.id}>{format.name}</option>);
  const modeOptions = BLOCK_MODES.map(value => <option key={value} value={value}>{t(`planner.block.${value}`)}</option>);
  const times = day.entries.map(entry => parseTimeOfDay(entry.time));

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 pl-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          value={name}
          maxLength={MAX_NAME}
          aria-label={t('planner.dayName')}
          onChange={event => setName(event.target.value)}
          onBlur={() => (name.trim() ? update({ name: name.trim() }) : setName(day.name))}
          className="h-8 w-64 border-rule bg-raise text-ink"
        />
        <div className="flex gap-1" role="group" aria-label={t('planner.weekdays')}>
          {planner.weekdays.map((id, i) => {
            const other = id && id !== day.id ? planner.days.find(d => d.id === id)?.name : undefined;
            return (
              <button
                key={i}
                type="button"
                aria-pressed={id === day.id}
                aria-label={weekdayName(i, 'long')}
                title={other ? t('planner.weekdayOther', { day: weekdayName(i, 'long'), name: other }) : weekdayName(i, 'long')}
                onClick={() => plannerService.setWeekday(i, id === day.id ? null : day.id)}
                className={`h-8 rounded border px-2 ${id === day.id ? 'border-ok bg-ok text-on-fill' : id ? 'border-rule text-muted' : 'border-rule bg-raise text-ink'}`}
              >
                {weekdayName(i)}
              </button>
            );
          })}
        </div>
      </div>

      <DayStrip
        label={day.name}
        blocks={stripOf(day, planner.formats, t('planner.noFormat')).map(block => ({
          ...block,
          onClick: () => list.current?.querySelector(`[data-seconds="${block.seconds}"]`)?.scrollIntoView({ block: 'center' }),
        }))}
      />

      <div className="min-h-0 flex-1 overflow-y-auto rounded border border-rule">
        {day.entries.length > 0 && (
          <div aria-hidden className={`${COLUMNS} sticky top-0 z-10 border-b border-rule bg-paper-2 py-1.5 text-xs text-muted`}>
            <span />
            <span>{t('planner.time')}</span>
            <span>{t('planner.mode')}</span>
            <span>{t('planner.format')}</span>
          </div>
        )}
        {day.entries.length === 0 && <p className="p-6 text-center text-muted">{t('planner.emptyDay')}</p>}
        <ol ref={list} aria-label={t('planner.blocks')}>
          {day.entries.map((entry, i) => (
            <li key={entry.id} data-seconds={times[i] ?? undefined} className={`${COLUMNS} border-b border-rule py-1 odd:bg-raise/40`}>
              <span className="h-7 w-1.5 rounded-full bg-rule-2" style={{ backgroundColor: formatColor(planner.formats, entry.formatId) }} />
              <TimeField value={entry.time} twice={times.indexOf(times[i]) !== i} onChange={time => setEntry(entry.id, { time })} />
              <span className="flex items-center gap-2">
                <ModeIcon mode={entry.mode} />
                <select className={`${FIELD} min-w-0 flex-1`} value={entry.mode} aria-label={t('planner.mode')} onChange={event => setEntry(entry.id, { mode: event.target.value as BlockMode })}>{modeOptions}</select>
              </span>
              <select
                className={`${FIELD} min-w-0 flex-1 ${formats.some(f => f.id === entry.formatId) ? '' : 'border-bad text-bad'}`}
                value={formats.some(f => f.id === entry.formatId) ? entry.formatId : ''}
                aria-label={t('planner.format')}
                onChange={event => setEntry(entry.id, { formatId: event.target.value })}
              >
                <option value="" disabled>{t('planner.noFormat')}</option>
                {formatOptions}
              </select>
              <button type="button" className="flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink" title={t('planner.removeBlock')} aria-label={t('planner.removeBlock')} onClick={() => update({ entries: day.entries.filter(e => e.id !== entry.id) })}><Trash2 size={14} /></button>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
        <Button type="button" variant="outline" className={OUTLINE} disabled={day.entries.length >= MAX_ENTRIES} onClick={add}><Plus size={14} /> {t('planner.addBlock')}</Button>
        <span className="ml-4 text-ink-2">{t('planner.fillHours')}</span>
        <select className={FIELD} value={from} aria-label={t('planner.from')} onChange={event => setFrom(Number(event.target.value))}>
          {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{formatTimeOfDay(hour * 3600)}</option>)}
        </select>
        –
        <select className={FIELD} value={to} aria-label={t('planner.to')} onChange={event => setTo(Number(event.target.value))}>
          {Array.from({ length: 24 }, (_, i) => i + 1).map(hour => <option key={hour} value={hour}>{formatTimeOfDay(hour * 3600)}</option>)}
        </select>
        <select className={FIELD} value={mode} aria-label={t('planner.fillMode')} onChange={event => setMode(event.target.value as BlockMode)}>{modeOptions}</select>
        <select className={`${FIELD} max-w-56`} value={formatId} aria-label={t('planner.fillFormat')} onChange={event => setFormatId(event.target.value)}>{formatOptions}</select>
        <Button type="button" variant="outline" className={OUTLINE} disabled={to <= from || !formats.some(f => f.id === formatId)} onClick={fillHours}>{t('planner.fillIn')}</Button>
      </div>
    </div>
  );
};

/** A time of day, taken over when it is left. */
const TimeField: React.FC<{ value: string; twice: boolean; onChange: (time: string) => void }> = ({ value, twice, onChange }) => {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => {
    const seconds = parseTimeOfDay(draft ?? value);
    if (seconds !== null && formatTimeOfDay(seconds) !== value) onChange(formatTimeOfDay(seconds));
    setDraft(null);
  };
  return (
    <input
      type="text"
      maxLength={8}
      className={`${FIELD} w-24 font-mono ${twice ? 'border-bad' : ''}`}
      value={draft ?? value}
      aria-label={t('planner.time')}
      title={twice ? t('planner.twice') : undefined}
      onChange={event => setDraft(event.target.value)}
      onBlur={done}
      onKeyDown={event => event.key === 'Enter' && done()}
    />
  );
};
