import React, { useEffect, useRef } from 'react';
import { WeekHours, fullWeek, hourOn, setHours } from '@/lib/playout/catalog';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
// 1 January 2024 was a Monday
const dayName = (day: number) => new Date(2024, 0, 1 + day).toLocaleDateString(locale(), { weekday: 'short' });

/** The hours of the week a track may be planned: click or drag over the hours, or click a day or hour. */
export const WeekMatrix: React.FC<{ week: WeekHours; onChange: (week: WeekHours) => void }> = ({ week, onChange }) => {
  const t = useT();
  /** While dragging: whether hours are switched on or off. */
  const painting = useRef<boolean | null>(null);
  useEffect(() => {
    const stop = () => {
      painting.current = null;
    };
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const toggleAll = (cells: Array<[number, number]>) => onChange(setHours(week, cells, !cells.every(([day, hour]) => hourOn(week, day, hour))));

  return (
    <div className="grid select-none grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-px text-center font-mono text-[10px]">
      <button type="button" className="rounded text-muted hover:text-ink" onClick={() => toggleAll(DAYS.flatMap(day => HOURS.map((hour): [number, number] => [day, hour])))}>
        {t('db.week.all')}
      </button>
      {HOURS.map(hour => (
        <button key={hour} type="button" className="py-0.5 text-muted hover:text-ink" onClick={() => toggleAll(DAYS.map(day => [day, hour]))}>{hour}</button>
      ))}
      {DAYS.map(day => (
        <React.Fragment key={day}>
          <button type="button" className="text-left text-xs text-ink-2 hover:text-ink" onClick={() => toggleAll(HOURS.map(hour => [day, hour]))}>{dayName(day)}</button>
          {HOURS.map(hour => {
            const on = hourOn(week, day, hour);
            return (
              <button
                key={hour}
                type="button"
                aria-pressed={on}
                aria-label={`${dayName(day)} ${hour}:00`}
                className={`h-5 rounded-sm ${on ? 'bg-ok' : 'bg-raise-2'}`}
                onPointerDown={event => {
                  // Otherwise the first cell keeps the pointer and the others never see it
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  painting.current = !on;
                  onChange(setHours(week, [[day, hour]], !on));
                }}
                onPointerEnter={() => {
                  if (painting.current !== null && painting.current !== on) onChange(setHours(week, [[day, hour]], painting.current));
                }}
                onKeyDown={event => {
                  if (event.key !== ' ' && event.key !== 'Enter') return;
                  event.preventDefault();
                  onChange(setHours(week, [[day, hour]], !on));
                }}
              />
            );
          })}
        </React.Fragment>
      ))}
      <button type="button" className="col-span-full pt-1 text-left font-sans text-xs text-muted hover:text-ink" onClick={() => onChange(fullWeek())}>
        {t('db.week.reset')}
      </button>
    </div>
  );
};
