import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, Link2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { LabelColumn, MAX_NAME, Row, labelColor } from '@/lib/playout/catalog';
import { moveItem, newId } from '@/lib/playout/model';
import {
  FormatLine, HourFormat, MAX_LINES, MAX_SECONDS, Mark, SHUFFLE_GROUPS, ShuffleGroup, countMatches, cycleMark, describeMarks,
} from '@/lib/playout/planner';
import { plannerService } from '@/services/playout/plannerService';
import { useAds } from '@/hooks/useAds';
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';
import { PlanHour } from './PlanHour';

const FIELD = 'h-8 rounded border border-rule bg-raise px-2 text-sm text-ink';
const SMALL = 'flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';
const TYPES: Array<[FormatLine['type'], MessageKey]> = [
  ['criteria', 'planner.type.criteria'], ['track', 'planner.type.track'], ['stream', 'planner.type.stream'], ['break', 'planner.type.break'],
];
const MARK_LOOK: Record<Mark, [symbol: string, className: string, label: MessageKey]> = {
  yes: ['✓', 'border-ok text-ok', 'planner.mark.yes'],
  alt: ['●', 'border-warn text-warn', 'planner.mark.alt'],
  no: ['✗', 'border-bad text-bad', 'planner.mark.no'],
};
const numberOf = (value: string, max: number) => Math.min(max, Math.max(0, Math.round(Number(value)) || 0));

interface Props {
  format: HourFormat;
  rows: Row[];
  columns: LabelColumn[];
  onPlanned: () => void;
}

/** One hour format: its lines, what each line asks for, and planning an hour with it. */
export const FormatEditor: React.FC<Props> = ({ format, rows, columns, onPlanned }) => {
  const t = useT();
  const { ads } = useAds();
  const [name, setName] = useState(format.name);
  const [active, setActive] = useState<string | null>(format.lines[0]?.id ?? null);
  const index = format.lines.findIndex(line => line.id === active);
  const line = format.lines[index];
  const update = (change: Partial<HourFormat>) => plannerService.saveFormat({ ...format, ...change });
  const setLine = (id: string, change: Partial<FormatLine>) =>
    update({ lines: format.lines.map(l => (l.id === id ? { ...l, ...change } as FormatLine : l)) });

  /** Tracks per line with criteria, whatever the time. */
  const counts = useMemo(
    () => new Map(format.lines.map(l => [l.id, l.type === 'criteria' ? countMatches(rows, l.marks) : null])),
    [format.lines, rows],
  );

  const add = () => {
    const added: FormatLine = { id: newId('line'), type: 'criteria', marks: {} };
    const lines = [...format.lines];
    lines.splice(index < 0 ? lines.length : index + 1, 0, added);
    update({ lines });
    setActive(added.id);
  };
  const remove = () => {
    const lines = format.lines.filter(l => l.id !== active);
    update({ lines });
    setActive(lines[Math.min(index, lines.length - 1)]?.id ?? null);
  };
  const setType = (id: string, type: FormatLine['type']) => {
    const old = format.lines.find(l => l.id === id)!;
    const options = { id, shuffle: old.shuffle, link: old.link, fill: old.fill, restart: old.restart };
    const next: FormatLine = type === 'criteria' ? { ...options, type, marks: {} }
      : type === 'track' ? { ...options, type, path: '', title: '' }
      : type === 'break' ? { ...options, type, blockId: ads.blocks.find(b => !format.lines.some(l => l.type === 'break' && l.blockId === b.id))?.id ?? '' }
      : { ...options, type, url: '', title: '', duration: 3600 };
    update({ lines: format.lines.map(l => (l.id === id ? next : l)) });
  };
  const info = (l: FormatLine) =>
    l.type === 'criteria' ? describeMarks(l.marks, columns) || t('planner.anyTrack')
      : l.type === 'track' ? (l.path ? [l.artist, l.title].filter(Boolean).join(' – ') : t('planner.chooseTrack'))
      : l.type === 'break' ? ads.blocks.find(b => b.id === l.blockId)?.name ?? t('planner.chooseBreak')
      : l.title || l.url || t('planner.chooseStream');

  const toggle = (l: FormatLine, key: 'link' | 'restart' | 'fill', label: MessageKey, icon: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={!!l[key]}
      title={t(label)}
      aria-label={t(label)}
      className={`${SMALL} ${l[key] ? 'bg-info-soft text-info' : 'text-muted'}`}
      onClick={() => update({
        lines: format.lines.map(other => {
          if (other.id === l.id) return { ...other, [key]: l[key] ? undefined : true };
          // Only one place to go on from
          return key === 'restart' && other.restart ? { ...other, restart: undefined } : other;
        }),
      })}
    >
      {icon}
    </button>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 pl-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Input
          value={name}
          maxLength={MAX_NAME}
          aria-label={t('planner.formatName')}
          onChange={event => setName(event.target.value)}
          onBlur={() => (name.trim() ? update({ name: name.trim() }) : setName(format.name))}
          className="h-8 w-64 border-rule bg-raise text-ink"
        />
        <label className="flex items-center gap-2 text-ink-2" title={t('planner.reserveHelp')}>
          {t('planner.reserve')}
          <input type="number" min={0} max={3600} className={`${FIELD} w-20`} value={format.reserve} onChange={event => update({ reserve: numberOf(event.target.value, 3600) })} />
          {t('planner.seconds')}
        </label>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex min-w-0 flex-[1.1] flex-col gap-2">
          <ol className="min-h-0 flex-1 overflow-y-auto rounded border border-rule" aria-label={t('planner.lines')}>
            {format.lines.map((l, i) => {
              const count = counts.get(l.id);
              return (
                <li
                  key={l.id}
                  aria-current={l.id === active}
                  onClick={() => setActive(l.id)}
                  className={`flex cursor-pointer items-center gap-2 border-b border-rule px-2 py-1 text-sm ${l.id === active ? 'bg-raise-2' : 'hover:bg-raise'}`}
                >
                  <span className="w-6 shrink-0 text-right font-mono text-xs text-muted">{i + 1}</span>
                  <select className={`${FIELD} h-7 shrink-0`} value={l.type} aria-label={t('planner.type')} onChange={event => setType(l.id, event.target.value as FormatLine['type'])}>
                    {TYPES.map(([type, label]) => <option key={type} value={type}>{t(label)}</option>)}
                  </select>
                  <button type="button" className="min-w-0 flex-1 truncate text-left" title={info(l)} onClick={() => setActive(l.id)}>{info(l)}</button>
                  {typeof count === 'number' && (
                    <span
                      className={`shrink-0 font-mono text-xs tabular-nums ${count === 0 ? 'font-bold text-bad' : count < 10 ? 'text-warn' : 'text-muted'}`}
                      title={t('planner.countTitle', { count })}
                    >
                      {count}
                    </span>
                  )}
                  <select
                    className={`${FIELD} h-7 w-14 shrink-0 px-1`}
                    value={l.shuffle ?? ''}
                    title={t('planner.shuffle')}
                    aria-label={t('planner.shuffle')}
                    onChange={event => setLine(l.id, { shuffle: event.target.value ? Number(event.target.value) as ShuffleGroup : undefined })}
                  >
                    <option value="">–</option>
                    {SHUFFLE_GROUPS.map(group => <option key={group} value={group}>⤮ {group}</option>)}
                  </select>
                  {toggle(l, 'link', 'planner.link', <Link2 size={14} />)}
                  {toggle(l, 'fill', 'planner.fill', <ArrowDownToLine size={14} />)}
                  {toggle(l, 'restart', 'planner.restart', <RotateCcw size={14} />)}
                </li>
              );
            })}
          </ol>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" disabled={format.lines.length >= MAX_LINES} className="h-8 gap-1 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2" onClick={add}><Plus size={14} /> {t('planner.addLine')}</Button>
            <button type="button" className={`${SMALL} text-muted`} disabled={index <= 0} onClick={() => update({ lines: moveItem(format.lines, index, index - 1) })} title={t('planner.up')} aria-label={t('planner.up')}><ArrowUp size={14} /></button>
            <button type="button" className={`${SMALL} text-muted`} disabled={index < 0 || index === format.lines.length - 1} onClick={() => update({ lines: moveItem(format.lines, index, index + 1) })} title={t('planner.down')} aria-label={t('planner.down')}><ArrowDown size={14} /></button>
            <button type="button" className={`${SMALL} text-muted`} disabled={!line} onClick={remove} title={t('planner.removeLine')} aria-label={t('planner.removeLine')}><Trash2 size={14} /></button>
          </div>
        </div>

        <div className="min-w-0 flex-1 overflow-y-auto rounded border border-rule p-3">
          {line?.type === 'criteria' && (
            <>
              <p className="mb-2 text-xs text-muted">{t('planner.marksHelp')}</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 xl:grid-cols-4">
                {columns.map(column => (
                  <div key={column.id}>
                    <h4 className="mb-1 text-sm font-medium">{column.name}</h4>
                    <ul>
                      {column.labels.map(label => {
                        const mark = line.marks[column.id]?.[label.id];
                        const look = mark && MARK_LOOK[mark];
                        return (
                          <li key={label.id}>
                            <button
                              type="button"
                              aria-label={look ? t('planner.marked', { label: label.name, mark: t(look[2]) }) : label.name}
                              onClick={() => setLine(line.id, { marks: cycleMark(line.marks, column.id, label.id) })}
                              className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-raise"
                            >
                              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border text-xs ${look ? look[1] : 'border-rule-2'}`}>{look?.[0]}</span>
                              <span className="min-w-0 truncate text-ink-2" style={{ color: column.id === 'kind' ? labelColor(label.color) : undefined }}>{label.name}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
          {line?.type === 'track' && <TrackFields key={line.id} line={line} rows={rows} onChange={change => setLine(line.id, change)} />}
          {line?.type === 'break' && (
            <div className="grid gap-3 text-sm">
              <p className="text-xs text-muted">{t('planner.breakHelp')}</p>
              <label className="grid gap-1">{t('planner.breakBlock')}
                <select className={FIELD} value={line.blockId} onChange={event => setLine(line.id, { blockId: event.target.value })}>
                  {!ads.blocks.some(b => b.id === line.blockId) && <option value={line.blockId}>{t('planner.chooseBreak')}</option>}
                  {ads.blocks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              {!ads.blocks.length && <p className="text-warn">{t('planner.noBreaks')}</p>}
            </div>
          )}
          {line?.type === 'stream' && (
            <div className="grid gap-3 text-sm">
              <label className="grid gap-1">{t('planner.streamName')}<Input value={line.title} maxLength={300} onChange={event => setLine(line.id, { title: event.target.value })} className="border-rule bg-raise text-ink" /></label>
              <label className="grid gap-1">{t('planner.streamUrl')}<Input value={line.url} placeholder="https://" onChange={event => setLine(line.id, { url: event.target.value })} className="border-rule bg-raise text-ink" /></label>
              <label className="grid gap-1">{t('planner.length')}<Input type="number" min={1} max={MAX_SECONDS} value={line.duration} onChange={event => setLine(line.id, { duration: numberOf(event.target.value, MAX_SECONDS) })} className="w-32 border-rule bg-raise text-ink" /></label>
            </div>
          )}
        </div>
      </div>

      <PlanHour format={format} onShowLine={setActive} onPlanned={onPlanned} />
    </div>
  );
};

const MAX_FOUND = 30;

const TrackFields: React.FC<{
  line: Extract<FormatLine, { type: 'track' }>;
  rows: Row[];
  onChange: (change: Partial<Extract<FormatLine, { type: 'track' }>>) => void;
}> = ({ line, rows, onChange }) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return rows.filter(({ entry }) => words.every(word => `${entry.artist} ${entry.title}`.toLowerCase().includes(word))).slice(0, MAX_FOUND);
  }, [rows, query]);
  return (
    <div className="grid gap-3 text-sm">
      <p>{line.path ? <><span className="font-medium">{[line.artist, line.title].filter(Boolean).join(' – ')}</span><span className="block break-all text-xs text-muted">{line.path}</span></> : t('planner.chooseTrack')}</p>
      <Input type="search" value={query} placeholder={t('planner.searchTrack')} aria-label={t('planner.searchTrack')} onChange={event => setQuery(event.target.value)} className="border-rule bg-raise text-ink" />
      <ul className="max-h-64 overflow-y-auto">
        {found.map(({ entry }) => (
          <li key={entry.path}>
            <button
              type="button"
              className="w-full truncate rounded px-2 py-1 text-left text-ink-2 hover:bg-raise"
              onClick={() => {
                onChange({ path: entry.path, title: entry.title, artist: entry.artist || undefined });
                setQuery('');
              }}
            >
              {[entry.artist, entry.title].filter(Boolean).join(' – ')}
            </button>
          </li>
        ))}
      </ul>
      <label className="grid gap-1">
        {t('planner.plannedLength')}
        <Input type="number" min={0} max={MAX_SECONDS} value={line.duration ?? ''} placeholder={t('planner.ownLength')} onChange={event => onChange({ duration: numberOf(event.target.value, MAX_SECONDS) || undefined })} className="w-40 border-rule bg-raise text-ink" />
      </label>
    </div>
  );
};
