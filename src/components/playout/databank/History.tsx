import React, { useEffect, useState } from 'react';
import { useT } from '@/i18n/useT';
import { formatDateTime } from './fields';

/** When a track or an artist was on air, from the as-run log. */
export const History: React.FC<{ query: { path: string } | { artist: string } }> = ({ query }) => {
  const t = useT();
  const [rows, setRows] = useState<PlayHistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const path = 'path' in query ? query.path : undefined;
  const artist = 'artist' in query ? query.artist : undefined;

  useEffect(() => {
    let current = true;
    window.electronAPI?.catalog?.history(path !== undefined ? { path } : { artist: artist ?? '' }).then(
      found => { if (current) setRows(found); },
      () => { if (current) setFailed(true); },
    );
    return () => {
      current = false;
    };
  }, [path, artist]);

  if (failed) return <p className="py-3 text-sm text-warn">{t('db.history.failed')}</p>;
  if (!rows) return <p className="py-3 text-sm text-muted">{t('db.history.loading')}</p>;
  if (!rows.length) return <p className="py-3 text-sm text-muted">{t('db.history.empty')}</p>;
  return (
    <ul className="max-h-72 divide-y divide-rule overflow-y-auto rounded-md border border-rule text-sm">
      {rows.map((row, i) => (
        <li key={i} className="flex gap-3 px-3 py-1.5">
          <span className="shrink-0 font-mono text-xs leading-5 tabular-nums text-ink-2">{formatDateTime(row.at)}</span>
          <span className="min-w-0 flex-1 truncate">{path === undefined ? row.title : [row.artist, row.title].filter(Boolean).join(' – ')}</span>
          <span className="shrink-0 text-xs leading-5 text-muted">{row.player || row.source}</span>
        </li>
      ))}
    </ul>
  );
};
