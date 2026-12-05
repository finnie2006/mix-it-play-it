import { locale } from '@/i18n/i18n';

export const FIELD = 'h-8 rounded border border-rule bg-raise px-2 text-sm text-ink';
export const OUTLINE = 'h-8 gap-1 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2 hover:text-ink';
export const SMALL = 'flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';
export const LIST_ITEM = (current: boolean) =>
  `flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${current ? 'bg-raise-2 text-ink' : 'text-ink-2 hover:bg-raise'}`;

export const whole = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(value)) || 0));

/** "29:00" for seconds past the hour; "60:00" is the top of the next hour. */
export const offsetText = (offset: number) => `${String(Math.floor(offset / 60)).padStart(2, '0')}:${String(offset % 60).padStart(2, '0')}`;
export const parseOffset = (text: string): number | null => {
  const match = /^(\d{1,2})(?::(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2] ?? 0);
  return Number(match[2] ?? 0) < 60 && seconds <= 3600 ? seconds : null;
};

const dateFormat = () => new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = () => new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });
export const showDate = (date: string) => dateFormat().format(new Date(`${date}T12:00`));
export const showTime = (at: number) => timeFormat().format(at);

/** Prints a page (or saves it as PDF from the print dialog) without leaving the window. */
export const printHtml = (html: string) => {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };
  document.body.appendChild(frame);
};
