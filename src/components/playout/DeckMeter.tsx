import React, { useEffect, useRef } from 'react';
import type { DeckId } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';

const FLOOR_DB = -48;
/** How fast the bars fall back, dB per second (peak hold is quicker to read than raw peaks). */
const FALL_DB_PER_S = 24;

const toDb = (level: number) => (level > 0 ? 20 * Math.log10(level) : -Infinity);
const fraction = (db: number) => Math.max(0, Math.min(1, (db - FLOOR_DB) / -FLOOR_DB));

/**
 * Stereo peak meter of a player's output (after fades and loudness correction).
 * Draws itself every frame without re-rendering React.
 */
export const DeckMeter: React.FC<{ deckId: DeckId; active: boolean }> = ({ deckId, active }) => {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const shown = [FLOOR_DB, FLOOR_DB];
    const bars = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-bar]') ?? []);
    const draw = () =>
      bars.forEach((el, i) => {
        const db = shown[i];
        el.style.transform = `scaleX(${fraction(db)})`;
        el.dataset.level = db > -3 ? 'hot' : db > -12 ? 'warm' : 'ok';
      });
    if (!active) {
      draw();
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const levels = playoutService.deckLevels(deckId);
      levels.forEach((level, i) => {
        shown[i] = Math.max(toDb(level), shown[i] - FALL_DB_PER_S * dt, FLOOR_DB);
      });
      draw();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, deckId]);

  return (
    <div ref={root} className="space-y-0.5" role="img" aria-label={t('deck.outputLevel', { id: deckId })}>
      {[0, 1].map(i => (
        <div key={i} className="relative h-1.5 overflow-hidden rounded-full bg-paper-3">
          <div
            data-bar
            className="absolute inset-0 origin-left rounded-full bg-ok data-[level=hot]:bg-bad data-[level=warm]:bg-warn"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      ))}
    </div>
  );
};
