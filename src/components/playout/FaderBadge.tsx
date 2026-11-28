import React from 'react';
import { SlidersVertical } from 'lucide-react';

interface FaderBadgeProps {
  /** Linked mixer channel, or null when fader start is off. */
  channel: number | null;
  open: boolean;
  label: (channel: number) => string;
}

/** Shows which fader drives a source and whether that fader is open right now. */
export const FaderBadge: React.FC<FaderBadgeProps> = ({ channel, open, label }) => {
  if (channel === null) {
    return <span className="text-xs text-muted">Fader start off</span>;
  }
  return (
    <span
      className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium ${
        open ? 'bg-ok-soft text-ok' : 'bg-raise text-ink-2'
      }`}
      title={`Fader start on ${label(channel)}`}
    >
      <SlidersVertical size={12} />
      <span className="max-w-[10rem] truncate">{label(channel)}</span>
      <span className="font-mono uppercase">{open ? 'open' : 'closed'}</span>
    </span>
  );
};
