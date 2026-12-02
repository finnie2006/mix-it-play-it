import React, { useState, useEffect, useRef } from 'react';
import { usePeakHold } from '@/hooks/usePeakHold';
import { CLIP_DB, ChannelStatus, channelLabelClass } from '@/lib/broadcastStatus';
import { useT } from '@/i18n/useT';

interface VUMeterProps {
  level: number;
  label: string;
  className?: string;
  /** 'fill' stretches the meter to the height of its parent (which needs a height). */
  height?: 'normal' | 'tall' | 'extra-tall' | 'fill';
  width?: 'normal' | 'wide';
  showScale?: boolean;
  /** Live state of the channel behind the meter; highlights the label when open. */
  status?: ChannelStatus;
  /** Colour of the label when the channel is open: red for mics, green for players. */
  tone?: 'mic' | 'player';
  /** Hide the label row (e.g. L/R meters under a shared stereo label). */
  hideLabel?: boolean;
  /** Dim the meter and show MUTE without colouring the label (stereo L/R under a shared label). */
  muted?: boolean;
}

// Convert dB level to percentage for display.
// Professional broadcast range: -50dB to +5dB
const MIN_DB = -50;
const MAX_DB = 5;
const normalizeLevel = (db: number) =>
  Math.max(0, Math.min(100, ((db - MIN_DB) / (MAX_DB - MIN_DB)) * 100));

const SCALE_MARKS = [5, 0, -5, -10, -15, -20, -25, -30, -40, -50];
// Below this height every mark would collide with the next one, so only the main marks are shown
const COMPACT_SCALE_PX = 220;
const COMPACT_SCALE_MARKS = [0, -10, -20, -30, -40, -50];
const READOUT_INTERVAL_MS = 250;

/** The number under the meter: the held peak, refreshed a few times per second so it is readable. */
function useSteadyReadout(value: number) {
  const latest = useRef(value);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  useEffect(() => {
    const timer = setInterval(() => setShown(latest.current), READOUT_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  return shown;
}

export const VUMeter: React.FC<VUMeterProps> = ({
  level,
  label,
  className = '',
  height = 'normal',
  width = 'normal',
  showScale = true,
  status,
  tone = 'player',
  hideLabel = false,
  muted = false,
}) => {
  const t = useT();
  const [isClassicMode, setIsClassicMode] = useState(false);
  const [clipped, setClipped] = useState(false);
  const [compactScale, setCompactScale] = useState(false);
  const meterRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef<HTMLDivElement>(null);

  // 'fill' meters can be any height: thin out the scale when it gets short
  useEffect(() => {
    const element = scaleRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setCompactScale(entry.contentRect.height < COMPACT_SCALE_PX));
    observer.observe(element);
    return () => observer.disconnect();
  }, [showScale]);

  // Latch the clip indicator until someone clicks it (adjust-state-during-render pattern)
  if (level >= CLIP_DB && !clipped) setClipped(true);

  // Detect if we're in the Windows classic mode
  useEffect(() => {
    const checkClassicMode = () => {
      const htmlElement = document.documentElement;
      const colorScheme = htmlElement.getAttribute('data-color-scheme');
      setIsClassicMode(colorScheme === 'winclassic' || colorScheme === 'classic-broadcast');
    };

    checkClassicMode();

    // Watch for changes to the data-color-scheme attribute
    const observer = new MutationObserver(() => {
      checkClassicMode();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme']
    });

    return () => observer.disconnect();
  }, []);

  const { peak: peakHold, isHolding: isShowingPeak } = usePeakHold(level, 2000, normalizeLevel);
  const percentage = normalizeLevel(level);
  const peakPercentage = normalizeLevel(peakHold);
  const readout = useSteadyReadout(Math.max(level, peakHold));

  // Determine color based on level
  const getBarColor = (position: number) => {
    if (position > 85) return 'bg-bad'; // Peak/danger zone
    if (position > 70) return 'bg-warn'; // Warning zone
    return 'bg-ok'; // Safe zone
  };

  // Segments share the meter height (flex-1), so the bar always lines up with the scale
  const getHeightConfig = () => {
    switch (height) {
      case 'tall':
        return { segments: 30, heightClass: 'h-72' };
      case 'extra-tall':
        return { segments: 40, heightClass: 'h-96' };
      case 'fill':
        return { segments: 30, heightClass: 'h-full' };
      default:
        return { segments: 20, heightClass: 'h-48' };
    }
  };

  const { segments: segmentCount, heightClass } = getHeightConfig();
  const fill = height === 'fill';

  // Create meter segments
  const segments = Array.from({ length: segmentCount }, (_, index) => {
    const segmentPosition = ((index + 1) / segmentCount) * 100; // Each segment represents a percentage
    const isActive = percentage >= segmentPosition;

    // Check if this segment should show the peak hold
    // We want to light up the segment that corresponds to the peak level
    const segmentThreshold = (index / segmentCount) * 100;
    const nextSegmentThreshold = ((index + 1) / segmentCount) * 100;
    const isPeakHold = isShowingPeak &&
                       peakPercentage > segmentThreshold &&
                       peakPercentage <= nextSegmentThreshold &&
                       peakHold > -50 &&
                       !isActive; // Only show peak hold if segment is not already active

    let colorClass;
    if (isPeakHold) {
      // Peak hold indicator - subtle but visible styling
      const baseColor = getBarColor(peakPercentage);
      colorClass = `${baseColor} ring-1 ring-ink/60 brightness-125 transition-colors duration-500 ease-out`;
    } else if (isActive) {
      colorClass = getBarColor(segmentPosition);
    } else {
      // Inactive segment - different colors for classic vs normal mode
      colorClass = isClassicMode ? 'bg-ink-2' : 'bg-raise';
    }

    return (
      <div
        key={index}
        className={`min-h-px flex-1 w-full rounded-[1px] transition-colors duration-300 ease-out ${colorClass}`}
      />
    );
  });

  // Get background and border styles based on mode
  const meterBackgroundClass = isClassicMode
    ? 'bg-ink border-2'
    : 'bg-paper-2 border';

  const meterBorderClass = isClassicMode
    ? 'border-rule-2'
    : 'border-rule';

  const labelColorClass = isClassicMode
    ? 'text-paper-3'
    : 'text-ink-2';

  const valueColorClass = isClassicMode
    ? 'text-paper-3'
    : 'text-muted';

  // Centre the label and value over the bar, not over scale + bar (scale w-7 + gap-1)
  const labelOffset = showScale ? 'pl-8' : '';
  const statusLabelClass = channelLabelClass(status, tone);
  const isMuted = muted || status === 'muted';
  const barWidth = width === 'wide' ? 'w-10' : 'w-6';

  return (
    <div
      className={`flex min-w-0 flex-col items-center gap-1.5 vu-meter-container ${fill ? 'h-full min-h-0' : ''} ${isMuted ? 'opacity-60' : ''} ${className}`}
      ref={meterRef}
    >
      {!hideLabel && (
        <div className={`min-h-7 flex max-w-full items-center ${labelOffset}`}>
          <span
            className={`max-w-[8rem] truncate text-xs font-mono text-center font-semibold rounded px-1.5 py-0.5 transition-colors ${statusLabelClass || labelColorClass}`}
            title={label}
          >
            {label}
          </span>
        </div>
      )}

      {/* Clip latch and mute flag: a fixed-height row so meters stay aligned */}
      <div className={`h-4 flex items-center gap-1 ${labelOffset}`}>
        {clipped && (
          <button
            type="button"
            onClick={() => setClipped(false)}
            className="h-4 px-1 rounded-sm bg-bad text-on-fill text-[9px] font-bold leading-none"
            title={t('vu.clippedClickToReset')}
          >
            CLIP
          </button>
        )}
        {isMuted && (
          <span className="h-4 px-1 rounded-sm bg-bad-soft text-bad text-[9px] font-bold leading-none flex items-center">
            MUTE
          </span>
        )}
      </div>

      <div className={`flex items-stretch gap-1 ${fill ? 'flex-1 min-h-0' : ''}`}>
        {/* dB scale: takes up its own width so it never overlaps a neighbouring meter.
            The vertical padding matches the meter's border + padding, so marks line up with the bar. */}
        {showScale && (
          <div
            ref={scaleRef}
            aria-hidden="true"
            className={`${heightClass} w-7 shrink-0 ${isClassicMode ? 'py-1.5' : 'py-[5px]'} pointer-events-none`}
          >
            <div className={`relative h-full text-[10px] leading-none font-mono ${isClassicMode ? 'text-paper-3' : 'text-muted'}`}>
              {(compactScale ? COMPACT_SCALE_MARKS : SCALE_MARKS).map(db => (
                <div
                  key={db}
                  className="absolute right-0"
                  style={{ top: `${100 - normalizeLevel(db)}%`, transform: 'translateY(-50%)' }}
                >
                  {db > 0 ? `+${db}` : db}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={`flex flex-col-reverse gap-[2px] ${heightClass} ${barWidth} p-1 rounded vu-meter-segment ${meterBackgroundClass} ${meterBorderClass}`}>
          {segments}
        </div>
      </div>

      <div className={`text-xs font-mono text-center tabular-nums ${labelOffset} ${valueColorClass}`} title={t('vu.peakHeld2S')}>
        {readout > MIN_DB ? readout.toFixed(1) : '-∞'}
      </div>
    </div>
  );
};
