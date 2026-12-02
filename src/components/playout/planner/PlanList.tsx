import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { formatTime } from '@/lib/playout/model';
import type { PlannedItem, SkippedLine } from '@/lib/playout/planner';
import { locale } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';


/** What was planned: the skipped lines, then the items. A click shows the line of the format. */
export const PlanList: React.FC<{ items: PlannedItem[]; skipped: SkippedLine[]; onShow: (lineId: string) => void }> = ({ items, skipped, onShow }) => {
  const t = useT();
  // One formatter for all rows: making one is slow
  const format = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const clock = (at: number) => format.format(at);
  return (
    <>
      {skipped.map(line => (
        <button key={line.lineId} type="button" onClick={() => onShow(line.lineId)} className="flex w-full items-center gap-2 border-b border-rule bg-warn-soft px-2 py-1 text-left hover:opacity-90">
          <AlertTriangle size={14} className="shrink-0 text-warn" />
          {t(line.reason === 'none' ? 'planner.skippedNone' : 'planner.skippedMissing', { line: line.lineNumber, time: clock(line.at) })}
        </button>
      ))}
      <ol>
        {items.map(planned => (
          <li key={planned.item.id}>
            <button type="button" onClick={() => onShow(planned.lineId)} className="flex w-full items-center gap-3 border-b border-rule px-2 py-1 text-left hover:bg-raise">
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{clock(planned.at)}</span>
              <span className="w-6 shrink-0 text-right font-mono text-xs text-muted" title={t('planner.lineNumber')}>{planned.lineNumber}</span>
              <span className="min-w-0 flex-1 truncate">{[planned.item.artist, planned.item.title].filter(Boolean).join(' – ')}</span>
              {planned.choice?.alternative && <span className="shrink-0 text-xs text-info">{t('planner.alternative')}</span>}
              {!!planned.choice?.relaxed.length && <span className="shrink-0 text-xs text-warn">{planned.choice.relaxed.map(rule => t(`planner.rule.${rule}`)).join(', ')}</span>}
              {planned.choice && <span className="w-10 shrink-0 text-right font-mono text-xs text-muted" title={t('planner.choiceCount')}>{planned.choice.count}</span>}
              <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums">{formatTime(planned.length)}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
};
