import React from 'react';

export interface StripBlock {
  key: string;
  /** Share of the day (0–1). */
  from: number;
  to: number;
  /** Undefined: no format. */
  color: string | undefined;
  label: string;
  title: string;
  /** Not full, or with skipped lines. */
  warn?: boolean;
  onClick?: () => void;
}

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const percent = (share: number) => `${share * 100}%`;

/** Blocks with the same format after each other carry its name once. */
const runsOf = (blocks: StripBlock[]) => {
  const runs: StripBlock[] = [];
  for (const block of blocks) {
    const last = runs.at(-1);
    if (last && last.label === block.label && last.color === block.color && last.to === block.from) runs[runs.length - 1] = { ...last, to: block.to };
    else runs.push(block);
  }
  return runs;
};

/** A day on one line: which hour format is on when. */
export const DayStrip: React.FC<{ blocks: StripBlock[]; label: string; now?: number; small?: boolean }> = ({ blocks, label, now, small }) => (
  <div role="group" aria-label={label} className="shrink-0">
    <div className={`relative overflow-hidden rounded border border-rule bg-paper-3 ${small ? 'h-2' : 'h-9'}`}>
      {blocks.map(block => {
        const style: React.CSSProperties = {
          left: percent(block.from),
          width: percent(Math.max(0, block.to - block.from)),
          backgroundColor: block.color && `color-mix(in oklab, ${block.color} ${small ? 70 : 30}%, var(--color-paper-2))`,
          borderTopColor: block.color,
        };
        if (small) return <span key={block.key} className="absolute inset-y-0" style={style} />;
        return (
          <button
            key={block.key}
            type="button"
            title={block.title}
            aria-label={block.title}
            onClick={block.onClick}
            className={`absolute inset-y-0 border-r border-t-2 border-r-paper-3 hover:brightness-125 ${block.color ? '' : 'border-t-bad'}`}
            style={style}
          >
            {block.warn && <span className="absolute inset-x-0 bottom-0 h-1 bg-warn" />}
          </button>
        );
      })}
      {!small && runsOf(blocks).map(run => (
        <span
          key={run.key}
          aria-hidden
          className={`pointer-events-none absolute inset-y-0 flex items-center px-1.5 text-xs ${run.color ? 'text-ink' : 'text-bad'}`}
          style={{ left: percent(run.from), width: percent(run.to - run.from) }}
        >
          <span className="truncate">{run.label}</span>
        </span>
      ))}
      {now !== undefined && now >= 0 && now < 1 && <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink" style={{ left: percent(now) }} />}
    </div>
    {!small && (
      <div aria-hidden className="relative h-4 font-mono text-[0.65rem] tabular-nums text-muted">
        {HOURS.map(hour => (
          <span
            key={hour}
            className={`absolute top-0.5 ${hour === 0 ? '' : hour === 24 ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: percent(hour / 24) }}
          >
            {String(hour).padStart(2, '0')}
          </span>
        ))}
      </div>
    )}
  </div>
);
