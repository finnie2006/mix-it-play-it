import React from 'react';
import { SlidersVertical } from 'lucide-react';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';

interface FaderBadgeProps {
  /** Linked mixer channel, or null when fader start is off. */
  channel: number | null;
  open: boolean;
  label: (channel: number) => string;
}

/** Shows which fader drives a source and whether that fader is open right now. */
export const FaderBadge: React.FC<FaderBadgeProps> = ({ channel, open, label }) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  if (playoutOnly) return null;
  if (channel === null) {
    return <span className="text-xs text-muted">{t('fader.off')}</span>;
  }
  return (
    <span
      className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium ${
        open ? 'bg-ok-soft text-ok' : 'bg-raise text-ink-2'
      }`}
      title={t('fader.on', { channel: label(channel) })}
    >
      <SlidersVertical size={12} />
      {/* The mixer's channel name (often the player's own name) is in the tooltip, not repeated here */}
      <span>{t('fader.badge', { channel })}</span>
      <span aria-hidden className="opacity-50">·</span>
      <span className="font-semibold uppercase">{open ? t('fader.open') : t('fader.closed')}</span>
    </span>
  );
};
