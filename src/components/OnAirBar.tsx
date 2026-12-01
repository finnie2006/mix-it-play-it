import React, { useEffect, useState } from 'react';
import { Mic, MicOff, VolumeX, Volume2 } from 'lucide-react';
import { formatDuration, nextOnAirSince } from '@/lib/broadcastStatus';
import { useT } from '@/i18n/useT';

interface OnAirBarProps {
  /** Names of the microphones that are open right now. */
  openMics: string[];
  /** False when no microphone channels are set up at all. */
  configured: boolean;
  /** Speaker mute state, or undefined when speaker mute is not in use. */
  speakersMuted?: boolean;
  size?: 'normal' | 'large';
  /** Extra controls on the right (e.g. the fullscreen button). */
  children?: React.ReactNode;
}

/**
 * The most important thing in a studio: is a microphone live, which one, and for how long.
 * Red with the open mics and a running timer while on air; quiet grey otherwise.
 */
export const OnAirBar: React.FC<OnAirBarProps> = ({ openMics, configured, speakersMuted, size = 'normal', children }) => {
  const t = useT();
  const onAir = openMics.length > 0;
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Start/stop the timer with the on-air state (adjust-state-during-render pattern)
  const nextSince = nextOnAirSince(since, onAir, now);
  if (nextSince !== since) setSince(nextSince);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  const large = size === 'large';
  const elapsed = since !== null ? (now - since) / 1000 : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-4 rounded-lg border transition-colors ${
        onAir ? 'bg-bad border-bad text-on-fill' : 'bg-paper-2 border-rule text-ink-2'
      } ${large ? 'px-6 py-4' : 'px-4 py-3'}`}
    >
      <div className="flex items-center gap-3 shrink-0">
        {onAir ? <Mic size={large ? 32 : 22} /> : <MicOff size={large ? 32 : 22} className="text-muted" />}
        <span className={`font-bold tracking-widest ${large ? 'text-4xl' : 'text-2xl'}`}>
          {onAir ? t('onAir.onAir') : t('onAir.offAir')}
        </span>
      </div>

      <div className={`min-w-0 flex-1 truncate ${large ? 'text-2xl' : 'text-lg'} ${onAir ? 'font-semibold' : 'text-muted'}`}>
        {onAir ? openMics.join(' · ') : configured ? t('onAir.allClosed') : t('onAir.noMics')}
      </div>

      {onAir && (
        <div className="shrink-0 text-right">
          <div className={`font-mono font-bold tabular-nums ${large ? 'text-4xl' : 'text-2xl'}`}>{formatDuration(elapsed)}</div>
          <div className="text-xs uppercase tracking-wide opacity-80">{t('onAir.micOpen')}</div>
        </div>
      )}

      {speakersMuted !== undefined && (
        <div
          className={`shrink-0 flex items-center gap-2 rounded px-2 py-1 text-sm ${
            onAir ? 'bg-on-fill/15' : speakersMuted ? 'bg-bad-soft text-bad' : 'bg-ok-soft text-ok'
          }`}
          title={t('onAir.studioSpeakers')}
        >
          {speakersMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          {speakersMuted ? t('onAir.speakersMuted') : t('onAir.speakersOn')}
        </div>
      )}

      {children && <div className="shrink-0 flex items-center gap-2">{children}</div>}
    </div>
  );
};
