import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pin } from 'lucide-react';
import { hourNotes, hoursWithNotes, localDate } from '@/lib/presenterNotes';
import { presenterNotesService, usePresenterNotes } from '@/services/presenterNotesService';
import { useT } from '@/i18n/useT';
import { locale } from '@/i18n/i18n';
import { PopoutFrame } from './PopoutFrame';

const FIELD = 'field-sizing-content min-h-9 w-full resize-none rounded-md border border-rule bg-raise px-2.5 py-1.5 text-sm text-ink placeholder:text-muted focus:border-focus focus:outline-none';
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/**
 * Notes for the presenter: one pinned note, and per hour a run sheet that comes back every
 * week next to notes for one date only. The broadcast dashboard can show those of now.
 */
export const NotesWindow: React.FC<{ popout: Window }> = ({ popout }) => {
  const t = useT();
  const notes = usePresenterNotes();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [now, setNow] = useState(() => new Date());
  const currentRow = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const today = localDate(now) === localDate(day);
  const currentHour = today ? now.getHours() : -1;
  const marked = hoursWithNotes(notes, day);
  const weekday = day.toLocaleDateString(locale(), { weekday: 'long' });

  // Open at the hour of now
  useEffect(() => {
    currentRow.current?.scrollIntoView({ block: 'center' });
  }, [day]);

  return (
    <PopoutFrame popout={popout} title={t('notes.title')}>
      <div className="shrink-0 space-y-1.5 border-b border-rule bg-paper-2 p-3">
        <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warn" htmlFor="notes-pinned">
          <Pin size={13} /> {t('notes.pinned')}
        </label>
        <textarea
          id="notes-pinned"
          className={FIELD}
          value={notes.pinned}
          placeholder={t('notes.pinnedPlaceholder')}
          onChange={event => presenterNotesService.setPinned(event.target.value)}
        />
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b border-rule px-3 py-2">
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raise hover:text-ink" onClick={() => setDay(addDays(day, -1))} aria-label={t('notes.previousDay')} title={t('notes.previousDay')}>
          <ChevronLeft size={16} />
        </button>
        <span className="min-w-0 flex-1 truncate text-center font-medium">
          {day.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </span>
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raise hover:text-ink" onClick={() => setDay(addDays(day, 1))} aria-label={t('notes.nextDay')} title={t('notes.nextDay')}>
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          disabled={today}
          className="h-8 rounded-md border border-rule bg-raise px-2.5 text-sm text-ink hover:bg-raise-2 disabled:opacity-40"
          onClick={() => setDay(startOfDay(new Date()))}
        >
          {t('notes.today')}
        </button>
      </div>

      <div className="grid shrink-0 grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)] gap-2 border-b border-rule bg-paper-3 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted">
        <span />
        <span>{t('notes.thisDate')}</span>
        <span>{t('notes.everyWeekday', { weekday })}</span>
      </div>

      <ol className="min-h-0 flex-1 overflow-y-auto">
        {HOURS.map(hour => {
          const { weekly, dated } = hourNotes(notes, day, hour);
          const label = `${String(hour).padStart(2, '0')}:00`;
          const current = hour === currentHour;
          return (
            <li
              key={hour}
              ref={current || (currentHour < 0 && hour === 6) ? currentRow : undefined}
              className={`grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2 border-b border-rule/60 px-3 py-1.5 ${current ? 'bg-info-soft' : ''}`}
            >
              <span className={`pt-1.5 font-mono text-sm tabular-nums ${current ? 'font-semibold text-ink' : marked.has(hour) ? 'text-ink-2' : 'text-muted'}`}>
                {label}
              </span>
              <textarea
                className={FIELD}
                value={dated}
                aria-label={`${label} · ${t('notes.thisDate')}`}
                onChange={event => presenterNotesService.setHour('dated', day, hour, event.target.value)}
              />
              <textarea
                className={FIELD}
                value={weekly}
                aria-label={`${label} · ${t('notes.everyWeekday', { weekday })}`}
                onChange={event => presenterNotesService.setHour('weekly', day, hour, event.target.value)}
              />
            </li>
          );
        })}
      </ol>
      <div className="shrink-0 border-t border-rule bg-paper-2 px-3 py-1.5 text-xs text-muted">{t('notes.footer')}</div>
    </PopoutFrame>
  );
};
