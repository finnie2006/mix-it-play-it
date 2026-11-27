import React from 'react';

interface DynamicsMeterStripProps {
  channelNumber: number;
  channelName?: string;
  gateReduction: number; // dB of gain reduction (0 to -60)
  compReduction: number; // dB of gain reduction (0 to -60)
}

export const DynamicsMeterStrip: React.FC<DynamicsMeterStripProps> = ({
  channelNumber,
  channelName,
  gateReduction,
  compReduction,
}) => {
  // Convert dB reduction to percentage for display (0dB = 0%, -60dB = 100%)
  const gatePercent = Math.min(100, Math.max(0, Math.abs(gateReduction) / 60 * 100));
  const compPercent = Math.min(100, Math.max(0, Math.abs(compReduction) / 60 * 100));

  return (
    <div className="flex flex-col items-center gap-2 p-2 bg-paper-2 rounded border border-rule">
      {/* Channel Label */}
      <div className="text-center">
        <div className="text-xs font-semibold text-ink-2">
          {channelName || `Ch ${channelNumber}`}
        </div>
      </div>

      <div className="flex gap-3">
        {/* Gate Meter */}
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] text-muted font-medium">GATE</span>
          <div className="relative w-8 h-24 bg-paper-3 rounded border border-rule">
            {/* Gate reduction bar (fills from bottom) */}
            <div
              className="absolute bottom-0 w-full rounded transition-colors duration-75"
              style={{
                height: `${gatePercent}%`,
                backgroundColor:
                  gatePercent > 75
                    ? 'var(--color-bad)' // red for heavy gating
                    : gatePercent > 50
                    ? 'var(--color-warn)' // amber for moderate
                    : gatePercent > 25
                    ? 'var(--color-warn)' // yellow for light
                    : 'var(--color-ok)', // green for minimal
              }}
            />
            {/* Scale markers */}
            <div className="absolute inset-0 flex flex-col justify-between py-1 pointer-events-none">
              <div className="h-px bg-raise-2 mx-1" title="0dB" />
              <div className="h-px bg-raise mx-1" title="-15dB" />
              <div className="h-px bg-raise-2 mx-1" title="-30dB" />
              <div className="h-px bg-raise mx-1" title="-45dB" />
              <div className="h-px bg-raise-2 mx-1" title="-60dB" />
            </div>
          </div>
          <span className="text-[10px] text-muted font-mono">
            {gateReduction > -1 ? '0' : gateReduction.toFixed(0)}
          </span>
        </div>

        {/* Compressor Meter */}
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] text-muted font-medium">COMP</span>
          <div className="relative w-8 h-24 bg-paper-3 rounded border border-rule">
            {/* Compression reduction bar (fills from bottom) */}
            <div
              className="absolute bottom-0 w-full rounded transition-colors duration-75"
              style={{
                height: `${compPercent}%`,
                backgroundColor:
                  compPercent > 75
                    ? 'var(--color-bad)' // red for heavy compression
                    : compPercent > 50
                    ? 'var(--color-warn)' // amber for moderate
                    : compPercent > 25
                    ? 'var(--color-info)' // blue for light
                    : 'var(--color-ok)', // green for minimal
              }}
            />
            {/* Scale markers */}
            <div className="absolute inset-0 flex flex-col justify-between py-1 pointer-events-none">
              <div className="h-px bg-raise-2 mx-1" title="0dB" />
              <div className="h-px bg-raise mx-1" title="-15dB" />
              <div className="h-px bg-raise-2 mx-1" title="-30dB" />
              <div className="h-px bg-raise mx-1" title="-45dB" />
              <div className="h-px bg-raise-2 mx-1" title="-60dB" />
            </div>
          </div>
          <span className="text-[10px] text-muted font-mono">
            {compReduction > -1 ? '0' : compReduction.toFixed(0)}
          </span>
        </div>
      </div>
    </div>
  );
};
