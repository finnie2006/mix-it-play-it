import { useEffect, useState } from 'react';

const PEAK_FLOOR_DB = -90;
const PEAK_FADE_MS = 200;

/**
 * Holds the highest meter level for `holdMs`, then fades it out and resets.
 * `normalize` maps dB to the meter's display scale so peaks outside the
 * visible range don't trigger a hold.
 */
export function usePeakHold(level: number, holdMs: number, normalize: (db: number) => number) {
  const [peak, setPeak] = useState(PEAK_FLOOR_DB);
  const [isHolding, setIsHolding] = useState(false);

  // Raise the peak during render (React's "adjust state when props change" pattern)
  if (normalize(level) > normalize(peak)) {
    setPeak(level);
    setIsHolding(true);
  }

  // Every new peak restarts the hold timer
  useEffect(() => {
    if (peak <= PEAK_FLOOR_DB) return;
    const fadeTimer = setTimeout(() => setIsHolding(false), holdMs);
    const resetTimer = setTimeout(() => setPeak(PEAK_FLOOR_DB), holdMs + PEAK_FADE_MS);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(resetTimer);
    };
  }, [peak, holdMs]);

  return { peak, isHolding };
}
