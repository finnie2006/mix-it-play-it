import { dateKey, dayStart } from './planner';

/** The calendar of the planner: this week and the ones that follow, about six months. */
export const CALENDAR_WEEKS = 27;

export interface CalendarWeek {
  /** ISO week number. */
  number: number;
  /** Monday first. */
  dates: string[];
}

/** The week number a date is in (weeks start on Monday; week 1 has the first Thursday of the year). */
export const weekNumber = (key: string): number => {
  const start = dayStart(key);
  if (start === null) return 0;
  const thursday = new Date(start);
  thursday.setDate(thursday.getDate() - ((thursday.getDay() + 6) % 7) + 3);
  const first = new Date(thursday.getFullYear(), 0, 1);
  // Rounded: a day the clock changes is an hour longer or shorter
  return 1 + Math.floor(Math.round((thursday.getTime() - first.getTime()) / 86_400_000) / 7);
};

export const addDays = (key: string, days: number): string => {
  const at = dayStart(key, days);
  return at === null ? key : dateKey(at);
};

export const calendarWeeks = (today: string, weeks = CALENDAR_WEEKS): CalendarWeek[] => {
  const start = dayStart(today);
  if (start === null) return [];
  const monday = addDays(today, -((new Date(start).getDay() + 6) % 7));
  return Array.from({ length: weeks }, (_, i) => {
    const dates = Array.from({ length: 7 }, (_, day) => addDays(monday, i * 7 + day));
    return { number: weekNumber(dates[0]), dates };
  });
};

/** Every date from one to another, whichever comes first. */
export const datesBetween = (a: string, b: string): string[] => {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (dates.length > 400) break;
    dates.push(date);
  }
  return dates;
};
