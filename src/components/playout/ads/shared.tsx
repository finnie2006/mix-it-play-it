import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { AudioRef } from '@/lib/playout/ads';
import { formatTime } from '@/lib/playout/model';
import { useT } from '@/i18n/useT';
import { SMALL } from './format';

const MAX_FOUND = 20;

/** A file from the library: what is chosen, and a search to choose another. */
export const AudioPicker: React.FC<{
  entries: LibraryEntry[];
  value?: AudioRef;
  label: string;
  onChange: (value: AudioRef | undefined) => void;
}> = ({ entries, value, label, onChange }) => {
  const t = useT();
  const [query, setQuery] = useState('');
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return entries.filter(entry => words.every(word => `${entry.artist} ${entry.title} ${entry.path}`.toLowerCase().includes(word))).slice(0, MAX_FOUND);
  }, [entries, query]);
  return (
    <div className="grid gap-1 text-sm">
      <span className="text-ink-2">{label}</span>
      {value ? (
        <div className="flex items-center gap-2 rounded border border-rule bg-raise px-2 py-1">
          <span className="min-w-0 flex-1 truncate" title={value.path}>{value.title}</span>
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{formatTime(value.duration)}</span>
          <button type="button" className={SMALL} onClick={() => onChange(undefined)} title={t('ads.clear')} aria-label={t('ads.clear')}><X size={14} /></button>
        </div>
      ) : (
        <Input type="search" value={query} placeholder={t('ads.searchFile')} aria-label={label} onChange={event => setQuery(event.target.value)} className="h-8 border-rule bg-raise text-ink" />
      )}
      {!value && found.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded border border-rule">
          {found.map(entry => (
            <li key={entry.path}>
              <button
                type="button"
                className="flex w-full gap-2 px-2 py-1 text-left text-ink-2 hover:bg-raise"
                onClick={() => {
                  onChange({ path: entry.path, title: [entry.artist, entry.title].filter(Boolean).join(' – ') || entry.path, duration: entry.duration ?? 0 });
                  setQuery('');
                }}
              >
                <span className="min-w-0 flex-1 truncate">{[entry.artist, entry.title].filter(Boolean).join(' – ')}</span>
                <span className="shrink-0 font-mono text-xs text-muted">{formatTime(entry.duration ?? 0)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** A bar of how full something is: green, amber near full, red over. */
export const Fill: React.FC<{ value: number; max: number; label: string }> = ({ value, max, label }) => {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const color = value > max ? 'bg-bad' : share >= 0.85 ? 'bg-warn' : 'bg-ok';
  return (
    <span className="flex h-2 w-24 shrink-0 overflow-hidden rounded-full bg-raise-2" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label} title={label}>
      <span className={color} style={{ width: `${share * 100}%` }} />
    </span>
  );
};
