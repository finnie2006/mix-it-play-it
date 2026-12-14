/**
 * The log window: what went on air and what happened around it (automation, alarms, lost
 * outputs), newest first. Entries keep a message key and values, not a text, so they follow
 * a change of language. The as-run files stay the record for reports; this is the studio's view.
 */
import type { MessageKey } from '@/i18n/i18n';

export type LogKind = 'air' | 'cart' | 'auto' | 'alert' | 'system';
export type LogLevel = 'info' | 'ok' | 'warn' | 'bad';

export interface LogEntry {
  id: number;
  at: number;
  kind: LogKind;
  level: LogLevel;
  key: MessageKey;
  params?: Record<string, string | number>;
}

export type NewLogEntry = Omit<LogEntry, 'id' | 'at'>;

/** What the log compares between two looks at the playout. */
export interface WatchState {
  decks: Array<{ id: string; item: string | null; title: string; playing: boolean; error: string | null }>;
  carts: Array<{ id: string; label: string; playing: boolean }>;
  automation: boolean;
  outputsLost: string[];
  newsStale: string[];
  lastAction: { at: number; text: string } | null;
}

/** An item that is paused and played again, or moves to another player, is logged once. */
export class SeenItems {
  private ids: string[] = [];

  /** True the first time an id is seen. */
  first(id: string) {
    if (this.ids.includes(id)) return false;
    this.ids = [id, ...this.ids].slice(0, 200);
    return true;
  }
}

/** The entries for what changed from `prev` to `next`. */
export function diffWatch(prev: WatchState, next: WatchState, seen: SeenItems): NewLogEntry[] {
  const out: NewLogEntry[] = [];

  for (const deck of next.decks) {
    const before = prev.decks.find(d => d.id === deck.id);
    if (deck.playing && deck.item && (!before?.playing || before.item !== deck.item) && seen.first(deck.item)) {
      out.push({ kind: 'air', level: 'info', key: 'log.onAir', params: { player: deck.id, title: deck.title } });
    }
    if (deck.error && deck.error !== before?.error) {
      out.push({ kind: 'alert', level: 'warn', key: 'log.deckError', params: { player: deck.id, error: deck.error } });
    }
  }

  for (const cart of next.carts) {
    const before = prev.carts.find(c => c.id === cart.id);
    if (cart.playing && !before?.playing) out.push({ kind: 'cart', level: 'info', key: 'log.cart', params: { label: cart.label } });
  }

  if (next.automation !== prev.automation) {
    out.push({ kind: 'auto', level: 'info', key: next.automation ? 'log.automationOn' : 'log.automationOff' });
  }

  for (const output of next.outputsLost.filter(o => !prev.outputsLost.includes(o))) {
    out.push(output === 'cartwall'
      ? { kind: 'alert', level: 'bad', key: 'log.outputLostCartwall' }
      : { kind: 'alert', level: 'bad', key: 'log.outputLost', params: { player: output } });
  }
  for (const output of prev.outputsLost.filter(o => !next.outputsLost.includes(o))) {
    out.push(output === 'cartwall'
      ? { kind: 'alert', level: 'ok', key: 'log.outputBackCartwall' }
      : { kind: 'alert', level: 'ok', key: 'log.outputBack', params: { player: output } });
  }

  for (const name of next.newsStale.filter(n => !prev.newsStale.includes(n))) {
    out.push({ kind: 'alert', level: 'warn', key: 'log.newsStale', params: { name } });
  }

  if (next.lastAction && next.lastAction.at !== prev.lastAction?.at) {
    out.push({ kind: 'auto', level: 'info', key: 'log.action', params: { text: next.lastAction.text } });
  }

  return out;
}

/** Entries kept, also over a restart. */
export const LOG_LIMIT = 500;

/** Reads stored entries, dropping anything that is not one. */
export function readLog(raw: unknown): LogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is LogEntry => !!e && typeof e === 'object' && typeof e.id === 'number' && typeof e.at === 'number' && typeof e.key === 'string')
    .slice(0, LOG_LIMIT);
}

export type LogFilter = 'all' | 'air' | 'alerts' | 'auto';

export const matchesFilter = (entry: LogEntry, filter: LogFilter) =>
  filter === 'all'
  || (filter === 'air' && (entry.kind === 'air' || entry.kind === 'cart'))
  || (filter === 'alerts' && (entry.level === 'warn' || entry.level === 'bad' || entry.kind === 'alert'))
  || (filter === 'auto' && entry.kind === 'auto');
