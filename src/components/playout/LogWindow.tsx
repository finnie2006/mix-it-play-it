import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, Disc3, FolderOpen, Grid3x3, Info, Search, Trash2 } from 'lucide-react';
import { LogEntry, LogFilter, matchesFilter } from '@/lib/eventLog';
import { eventLog, useEventLog } from '@/services/eventLogService';
import { useT } from '@/i18n/useT';
import { locale, type MessageKey } from '@/i18n/i18n';
import { PopoutFrame } from './PopoutFrame';

const FILTERS: Array<[LogFilter, MessageKey]> = [
  ['all', 'log.filter.all'],
  ['air', 'log.filter.air'],
  ['alerts', 'log.filter.alerts'],
  ['auto', 'log.filter.auto'],
];

const ICON_SIZE = 14;

const entryIcon = (entry: LogEntry) => {
  if (entry.level === 'bad' || entry.level === 'warn') return <AlertTriangle size={ICON_SIZE} className={entry.level === 'bad' ? 'text-bad' : 'text-warn'} />;
  if (entry.level === 'ok') return <CheckCircle2 size={ICON_SIZE} className="text-ok" />;
  if (entry.kind === 'air') return <Disc3 size={ICON_SIZE} className="text-muted" />;
  if (entry.kind === 'cart') return <Grid3x3 size={ICON_SIZE} className="text-muted" />;
  if (entry.kind === 'auto') return <Bot size={ICON_SIZE} className="text-muted" />;
  return <Info size={ICON_SIZE} className="text-muted" />;
};

const dayOf = (at: number) => new Date(at).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
const timeOf = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/**
 * The log: what went on air and what happened around it, newest first. Kept on this
 * computer for the last 500 entries; the as-run files are the record for reports.
 */
export const LogWindow: React.FC<{ popout: Window }> = ({ popout }) => {
  const t = useT();
  const entries = useEventLog();
  const [filter, setFilter] = useState<LogFilter>('all');
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const api = window.electronAPI?.broadcast;

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter(entry => matchesFilter(entry, filter))
      .map(entry => ({ entry, text: t(entry.key, entry.params) }))
      .filter(({ text }) => !needle || text.toLowerCase().includes(needle));
  }, [entries, filter, query, t]);

  return (
    <PopoutFrame popout={popout} title={t('log.title')}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule bg-paper-2 px-3 py-2">
        <div className="inline-flex gap-0.5 rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('log.filter')}>
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded px-2.5 py-1 text-sm ${filter === id ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <label className="flex h-8 min-w-48 flex-1 items-center gap-2 rounded-md border border-rule bg-raise px-2 text-sm">
          <Search size={14} className="shrink-0 text-muted" />
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('log.search')}
            aria-label={t('log.search')}
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-muted"
          />
        </label>
        {api && (
          <button
            type="button"
            onClick={() => void api.asRunOpenFolder()}
            className="flex h-8 items-center gap-1.5 rounded-md border border-rule bg-raise px-2.5 text-sm text-ink hover:bg-raise-2"
            title={t('log.asRunFolderTitle')}
          >
            <FolderOpen size={14} /> {t('log.asRunFolder')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (!confirmClear) {
              setConfirmClear(true);
              return;
            }
            eventLog.clear();
            setConfirmClear(false);
          }}
          onBlur={() => setConfirmClear(false)}
          disabled={entries.length === 0}
          className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm disabled:opacity-40 ${confirmClear ? 'border-bad bg-bad text-on-fill' : 'border-rule bg-raise text-ink hover:bg-raise-2'}`}
        >
          <Trash2 size={14} /> {confirmClear ? t('log.clearConfirm') : t('log.clear')}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">{entries.length === 0 ? t('log.empty') : t('log.noMatch')}</p>
        ) : (
          <ol className="text-sm" aria-label={t('log.title')}>
            {shown.map(({ entry, text }, index) => {
              const day = dayOf(entry.at);
              const newDay = index === 0 || dayOf(shown[index - 1].entry.at) !== day;
              return (
                <React.Fragment key={entry.id}>
                  {newDay && (
                    <li className="sticky top-0 z-10 border-b border-rule bg-paper-3 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted">{day}</li>
                  )}
                  <li className={`flex items-start gap-3 border-b border-rule/60 px-3 py-1.5 ${entry.level === 'bad' ? 'bg-bad-soft' : entry.level === 'warn' ? 'bg-warn-soft' : ''}`}>
                    <span className="shrink-0 font-mono text-xs leading-5 tabular-nums text-ink-2">{timeOf(entry.at)}</span>
                    <span className="mt-0.5 shrink-0">{entryIcon(entry)}</span>
                    <span className="min-w-0 flex-1 break-words">{text}</span>
                  </li>
                </React.Fragment>
              );
            })}
          </ol>
        )}
      </div>
      <div className="shrink-0 border-t border-rule bg-paper-2 px-3 py-1.5 text-xs text-muted">{t('log.footer', { count: entries.length })}</div>
    </PopoutFrame>
  );
};
