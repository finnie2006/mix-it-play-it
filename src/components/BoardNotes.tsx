import React from 'react';
import { NotebookPen, Pin } from 'lucide-react';
import { useT } from '@/i18n/useT';

/** The presenter notes on the dashboard: the pinned note and this hour's run sheet. */
export const BoardNotes: React.FC<{ notes: { pinned: string; hour: string }; large: boolean }> = ({ notes, large }) => {
  const t = useT();
  return (
    <div className={`grid gap-3 rounded-lg border border-rule bg-paper-2 ${large ? 'px-6 py-4 text-xl' : 'px-4 py-3 text-base'} ${notes.pinned && notes.hour ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : ''}`}>
      {notes.pinned && (
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warn">
            <Pin size={13} /> {t('notes.pinned')}
          </div>
          <p className="line-clamp-4 whitespace-pre-line text-ink">{notes.pinned}</p>
        </div>
      )}
      {notes.hour && (
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <NotebookPen size={13} /> {t('notes.thisHour')}
          </div>
          <p className="line-clamp-4 whitespace-pre-line text-ink">{notes.hour}</p>
        </div>
      )}
    </div>
  );
};
