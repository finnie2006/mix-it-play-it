import React, { useEffect, useRef } from 'react';
import { CalendarWeek, addDays, datesBetween } from '@/lib/playout/planCalendar';
import { dayStart } from '@/lib/playout/planner';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';

/** 1 January 2024 was a Monday. */
const weekdayName = (i: number) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' });
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

interface Props {
  weeks: CalendarWeek[];
  today: string;
  /** The day that is shown. */
  open: string;
  selected: ReadonlySet<string>;
  planned: ReadonlySet<string>;
  hasFormat: (date: string) => boolean;
  disabled: boolean;
  onOpen: (date: string) => void;
  onSelect: (dates: ReadonlySet<string>) => void;
}

/** Six months to choose days from: click, drag, Shift for a range, Ctrl to add, or a week number. */
export const PlanCalendar: React.FC<Props> = ({ weeks, today, open, selected, planned, hasFormat, disabled, onOpen, onSelect }) => {
  const t = useT();
  const grid = useRef<HTMLDivElement>(null);
  const anchor = useRef(open);
  /** While dragging: what was selected before and stays. */
  const drag = useRef<ReadonlySet<string> | null>(null);
  const last = weeks.at(-1)?.dates.at(-1) ?? today;

  useEffect(() => {
    const stop = () => {
      drag.current = null;
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const range = (to: string, keep: Iterable<string> = []) =>
    onSelect(new Set([...keep, ...datesBetween(anchor.current, to).filter(date => date >= today && date <= last)]));

  const press = (date: string, event: React.PointerEvent) => {
    if (disabled || event.button !== 0) return;
    onOpen(date);
    if (event.shiftKey) {
      range(date);
      return;
    }
    anchor.current = date;
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(selected);
      if (next.delete(date)) {
        onSelect(next);
        return;
      }
      drag.current = new Set(selected);
    } else {
      drag.current = new Set();
    }
    // A finger would keep every event on the day it started on
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    range(date, drag.current);
  };

  const key = (event: React.KeyboardEvent) => {
    const step = ARROWS[event.key];
    if (!step || disabled) return;
    event.preventDefault();
    const to = addDays(open, step);
    if (to < today || to > last) return;
    onOpen(to);
    if (event.shiftKey) range(to);
    else {
      anchor.current = to;
      onSelect(new Set([to]));
    }
    grid.current?.querySelector<HTMLElement>(`[data-date="${to}"]`)?.focus();
  };

  const week = (dates: string[], event: React.MouseEvent) =>
    onSelect(new Set([...(event.ctrlKey || event.metaKey ? selected : []), ...dates.filter(date => date >= today)]));

  return (
    <div ref={grid} role="group" aria-label={t('planner.calendar')} onKeyDown={key} className="min-h-0 select-none overflow-y-auto rounded border border-rule text-sm">
      <div className="sticky top-0 z-10 grid grid-cols-[2.25rem_repeat(7,1fr)] border-b border-rule bg-paper-2 py-1 text-center text-xs text-muted">
        <span />
        {Array.from({ length: 7 }, (_, i) => <span key={i}>{weekdayName(i)}</span>)}
      </div>
      {weeks.map(({ number, dates }) => (
        <div key={dates[0]} className="grid grid-cols-[2.25rem_repeat(7,1fr)]">
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={event => week(dates, event)}
            title={t('planner.selectWeek', { week: number })}
            aria-label={t('planner.selectWeek', { week: number })}
            className="border-r border-rule font-mono text-xs text-muted hover:bg-raise-2 hover:text-ink"
          >
            {number}
          </button>
          {dates.map(date => {
            const at = new Date(dayStart(date)!);
            const past = date < today;
            const chosen = selected.has(date);
            const state = planned.has(date) ? t('planner.planned') : hasFormat(date) ? t('planner.toPlan') : t('planner.noDayFormat');
            const name = `${at.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}: ${state}`;
            return (
              <button
                key={date}
                type="button"
                data-date={date}
                tabIndex={date === open ? 0 : -1}
                disabled={past}
                aria-pressed={chosen}
                aria-current={date === today ? 'date' : undefined}
                aria-label={name}
                title={name}
                onPointerDown={event => press(date, event)}
                onPointerEnter={() => drag.current && range(date, drag.current)}
                // Enter and Space; a pointer has been dealt with above
                onClick={event => {
                  if (event.detail !== 0 || disabled) return;
                  anchor.current = date;
                  onOpen(date);
                  onSelect(new Set([date]));
                }}
                className={`relative flex h-9 flex-col items-center justify-center pb-1.5 tabular-nums ${
                  chosen ? 'bg-primary text-on-fill' : past ? 'text-muted opacity-40' : `text-ink hover:bg-raise-2 ${at.getMonth() % 2 ? 'bg-raise/60' : ''}`
                } ${date === open ? 'outline-2 -outline-offset-2 outline-focus' : ''}`}
              >
                {at.getDate() === 1 && <span className={`text-[0.6rem] leading-none ${chosen ? '' : 'text-muted'}`}>{at.toLocaleDateString(locale(), { month: 'short' })}</span>}
                <span className={`leading-tight ${date === today ? 'font-bold underline underline-offset-2' : ''}`}>{at.getDate()}</span>
                {!past && (planned.has(date) || hasFormat(date)) && (
                  <span className={`absolute bottom-0.5 h-1 w-4 rounded-full ${planned.has(date) ? 'bg-ok' : chosen ? 'border border-on-fill' : 'border border-rule-2'}`} />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
};
