/**
 * Notes for the presenter: a pinned message, a run sheet per hour that comes back every
 * week, and notes for one date and hour (an interview at 10:20 today). Shown in the notes
 * window and, when switched on, on the broadcast dashboard.
 */

export interface PresenterNotes {
  /** Always shown, until cleared (a broken microphone, a phone number to call back). */
  pinned: string;
  /** Every week: key `weekday-hour`, weekday 0 = Sunday. */
  weekly: Record<string, string>;
  /** One date only: key `YYYY-MM-DD-hour`. */
  dated: Record<string, string>;
}

export const EMPTY_NOTES: PresenterNotes = { pinned: '', weekly: {}, dated: {} };

/** Notes for a date are kept this long after it. */
const KEEP_DATED_DAYS = 60;
const MAX_TEXT = 4000;

/** YYYY-MM-DD in local time. */
export const localDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const weeklyKey = (date: Date, hour: number) => `${date.getDay()}-${hour}`;
export const datedKey = (date: Date, hour: number) => `${localDate(date)}-${hour}`;

const textRecord = (raw: unknown): Record<string, string> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
};

export function readNotes(raw: unknown): PresenterNotes {
  if (!raw || typeof raw !== 'object') return EMPTY_NOTES;
  const stored = raw as Record<string, unknown>;
  return {
    pinned: typeof stored.pinned === 'string' ? stored.pinned : '',
    weekly: textRecord(stored.weekly),
    dated: textRecord(stored.dated),
  };
}

/** The notes of one hour of a date. */
export const hourNotes = (notes: PresenterNotes, date: Date, hour: number) => ({
  weekly: notes.weekly[weeklyKey(date, hour)] ?? '',
  dated: notes.dated[datedKey(date, hour)] ?? '',
});

/** Sets (or, when empty, removes) one note; old dated notes go at the same time. */
export function setHourNote(notes: PresenterNotes, scope: 'weekly' | 'dated', date: Date, hour: number, text: string, now = new Date()): PresenterNotes {
  const key = scope === 'weekly' ? weeklyKey(date, hour) : datedKey(date, hour);
  const record = { ...notes[scope] };
  const value = text.slice(0, MAX_TEXT);
  if (value.trim()) record[key] = value;
  else delete record[key];
  const oldest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP_DATED_DAYS);
  const dated = scope === 'dated' ? record : notes.dated;
  return {
    ...notes,
    [scope]: record,
    dated: Object.fromEntries(Object.entries(dated).filter(([k]) => k.slice(0, 10) >= localDate(oldest))),
  };
}

/** What the dashboard shows now: the pinned note and this hour's notes (this date first). */
export function currentNotes(notes: PresenterNotes, now: Date): { pinned: string; hour: string } | null {
  const { weekly, dated } = hourNotes(notes, now, now.getHours());
  const hour = [dated, weekly].map(text => text.trim()).filter(Boolean).join('\n');
  const pinned = notes.pinned.trim();
  return pinned || hour ? { pinned, hour } : null;
}

/** Hours of a date that have a note, to mark them in the list. */
export const hoursWithNotes = (notes: PresenterNotes, date: Date) =>
  new Set(Array.from({ length: 24 }, (_, hour) => hour).filter(hour => {
    const { weekly, dated } = hourNotes(notes, date, hour);
    return weekly !== '' || dated !== '';
  }));
