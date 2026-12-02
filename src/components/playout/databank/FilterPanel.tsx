import React, { useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { CatalogFilter, ColumnId, FilterResult, LabelColumn, UNKNOWN, labelColor } from '@/lib/playout/catalog';
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';

const INPUT = 'h-8 w-full min-w-0 rounded border border-rule bg-raise px-2 text-sm text-ink placeholder:text-muted';

interface FilterPanelProps {
  filter: CatalogFilter;
  columns: LabelColumn[];
  counts: FilterResult['counts'];
  onChange: (change: Partial<CatalogFilter>) => void;
}

const numberOr = (value: string, fallback: number) => (value === '' || !Number.isFinite(Number(value)) ? fallback : Math.max(0, Math.round(Number(value))));

/** Narrows the library: labels per column with their counts, and searches on planning and air. */
export const FilterPanel: React.FC<FilterPanelProps> = ({ filter, columns, counts, onChange }) => {
  const t = useT();
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(['audience', 'rotation', 'decade', 'lineup']));
  const toggleSection = (id: string) =>
    setClosed(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const toggleLabel = (column: ColumnId, label: string) => {
    const current = filter.labels[column] ?? [];
    const next = current.includes(label) ? current.filter(id => id !== label) : [...current, label];
    onChange({ labels: { ...filter.labels, [column]: next } });
  };

  const select = <T extends string>(value: T, options: ReadonlyArray<readonly [T, MessageKey]>, label: MessageKey, change: (value: T) => void) => (
    <select className={INPUT} value={value} aria-label={t(label)} onChange={event => change(event.target.value as T)}>
      {options.map(([option, key]) => <option key={option} value={option}>{t(key)}</option>)}
    </select>
  );

  const { separation, played, year } = filter;

  return (
    <div className="flex h-full w-56 shrink-0 flex-col overflow-y-auto border-r border-rule text-sm">
      <Section id="search" title={t('db.filter.search')} closed={closed} onToggle={toggleSection}>
        <input className={INPUT} value={filter.title} onChange={e => onChange({ title: e.target.value })} placeholder={t('db.filter.title')} aria-label={t('db.filter.title')} />
        <input className={INPUT} value={filter.artist} onChange={e => onChange({ artist: e.target.value })} placeholder={t('db.filter.artist')} aria-label={t('db.filter.artist')} />
        {select(filter.show, [
          ['all', 'db.filter.showAll'], ['duplicates', 'db.filter.duplicates'], ['unlabelled', 'db.filter.unlabelled'], ['separation', 'db.filter.separationBelow'],
        ], 'db.filter.show', show => onChange({ show }))}
        <div className="flex items-center gap-1">
          <span className="w-12 shrink-0 text-xs text-muted">{t('lib.col.year')}</span>
          <input type="number" min={1} className={INPUT} value={year.from ?? ''} aria-label={t('db.filter.yearFrom')} onChange={e => onChange({ year: { ...year, from: numberOr(e.target.value, 0) || null } })} />
          <span className="text-muted">–</span>
          <input type="number" min={1} className={INPUT} value={year.to ?? ''} aria-label={t('db.filter.yearTo')} onChange={e => onChange({ year: { ...year, to: numberOr(e.target.value, 0) || null } })} />
        </div>
      </Section>

      {columns.map(column => {
        const chosen = filter.labels[column.id] ?? [];
        return (
          <Section
            key={column.id}
            id={column.id}
            title={column.name}
            closed={closed}
            onToggle={toggleSection}
            action={chosen.length > 0 && (
              <button
                type="button"
                className="flex items-center gap-0.5 rounded bg-info-soft px-1 text-xs text-info"
                onClick={() => onChange({ labels: { ...filter.labels, [column.id]: [] } })}
                title={t('db.filter.clearColumn', { column: column.name })}
              >
                {chosen.length} <X size={11} />
              </button>
            )}
          >
            <ul className="-mx-1">
              {[{ id: UNKNOWN, name: t('db.unknown'), color: undefined }, ...column.labels].map(label => {
                const count = counts[column.id].get(label.id) ?? 0;
                const on = chosen.includes(label.id);
                return (
                  <li key={label.id}>
                    <label className={`flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-raise ${count || on ? '' : 'opacity-45'}`}>
                      <input type="checkbox" checked={on} onChange={() => toggleLabel(column.id, label.id)} />
                      <span
                        className={`min-w-0 flex-1 truncate ${label.id === UNKNOWN ? 'italic text-muted' : 'text-ink-2'}`}
                        style={{ color: column.id === 'kind' ? labelColor(label.color) : undefined }}
                      >
                        {label.name}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-muted">{count}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </Section>
        );
      })}

      <Section id="planning" title={t('db.filter.planning')} closed={closed} onToggle={toggleSection}>
        {select(filter.planner, [['any', 'db.filter.plannerAny'], ['yes', 'db.filter.plannerYes'], ['no', 'db.filter.plannerNo']], 'db.field.planner', planner => onChange({ planner }))}
        {select(separation.op, [
          ['any', 'db.filter.sepAny'], ['none', 'db.filter.sepNone'], ['gte', 'db.filter.sepGte'], ['lte', 'db.filter.sepLte'], ['between', 'db.filter.sepBetween'],
        ], 'db.field.separation', op => onChange({ separation: { ...separation, op } }))}
        {separation.op !== 'any' && separation.op !== 'none' && (
          <div className="flex items-center gap-1">
            <input type="number" min={0} className={INPUT} value={separation.a} aria-label={t('db.hours')} onChange={e => onChange({ separation: { ...separation, a: numberOr(e.target.value, 0) } })} />
            {separation.op === 'between' && (
              <input type="number" min={0} className={INPUT} value={separation.b} aria-label={t('db.hours')} onChange={e => onChange({ separation: { ...separation, b: numberOr(e.target.value, 0) } })} />
            )}
            <span className="shrink-0 text-xs text-muted">{t('db.hours')}</span>
          </div>
        )}
      </Section>

      <Section id="played" title={t('db.filter.played')} closed={closed} onToggle={toggleSection}>
        {select(played.mode, [
          ['any', 'db.filter.playedAny'], ['never', 'db.filter.playedNever'], ['notSince', 'db.filter.playedNotSince'], ['since', 'db.filter.playedSince'], ['between', 'db.filter.playedBetween'],
        ], 'db.filter.played', mode => onChange({ played: { ...played, mode } }))}
        {(played.mode === 'since' || played.mode === 'notSince') && (
          <div className="flex items-center gap-1">
            <input type="number" min={1} className={INPUT} value={played.days} aria-label={t('db.days')} onChange={e => onChange({ played: { ...played, days: numberOr(e.target.value, 1) } })} />
            <span className="shrink-0 text-xs text-muted">{t('db.days')}</span>
          </div>
        )}
        {played.mode === 'between' && (
          <>
            <input type="date" className={INPUT} value={played.from} aria-label={t('db.filter.from')} onChange={e => onChange({ played: { ...played, from: e.target.value } })} />
            <input type="date" className={INPUT} value={played.to} aria-label={t('db.filter.to')} onChange={e => onChange({ played: { ...played, to: e.target.value } })} />
          </>
        )}
      </Section>
    </div>
  );
};

const Section: React.FC<{
  id: string;
  title: string;
  closed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, title, closed, onToggle, action, children }) => {
  const open = !closed.has(id);
  return (
    <section className="border-b border-rule px-3 py-2">
      <div className="flex items-center gap-1">
        <button type="button" aria-expanded={open} onClick={() => onToggle(id)} className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-ink">
          <ChevronRight size={13} className={`shrink-0 text-muted ${open ? 'rotate-90' : ''}`} />
          <span className="truncate">{title}</span>
        </button>
        {action}
      </div>
      {open && <div className="mt-1.5 space-y-1.5">{children}</div>}
    </section>
  );
};
