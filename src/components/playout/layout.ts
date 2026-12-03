import { useCallback, useEffect, useState } from 'react';

/** How the playout tab is arranged on wide screens. A per-computer preference. */
export interface PlayoutLayout {
  /**
   * Where the cartwall goes: along the whole bottom, under the left or right panel
   * only (as wide as that panel), on the right over the full height, or hidden.
   */
  cartwall: 'bottom' | 'under-left' | 'under-right' | 'right' | 'hidden';
  /** Library on the left, playlist on the right. */
  libraryFirst: boolean;
  /** Share of the middle row's width for the left panel (0.2–0.8). */
  split: number;
  /** Cartwall height (bottom, under a panel) or width (right) in px; null = its default size. */
  cartwallSize: number | null;
}

export const DEFAULT_LAYOUT: PlayoutLayout = { cartwall: 'bottom', libraryFirst: false, split: 0.6, cartwallSize: null };

const LAYOUT_KEY = 'playout-layout';
/** The default split before 2.8: the playlist had less room than the library. */
const OLD_DEFAULT_SPLIT = 0.425;

/**
 * The old default split (library wider than the playlist) moves to the new one, also with
 * the panels swapped; a split set by hand stays.
 */
const newDefault = (split: number, libraryFirst: boolean) => {
  const old = libraryFirst ? 1 - OLD_DEFAULT_SPLIT : OLD_DEFAULT_SPLIT;
  if (Math.abs(split - old) > 1e-9) return split;
  return libraryFirst ? 1 - DEFAULT_LAYOUT.split : DEFAULT_LAYOUT.split;
};

const readLayout = (): PlayoutLayout => {
  try {
    const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return DEFAULT_LAYOUT;
    return {
      cartwall: ['bottom', 'under-left', 'under-right', 'right', 'hidden'].includes(stored.cartwall) ? stored.cartwall : DEFAULT_LAYOUT.cartwall,
      libraryFirst: stored.libraryFirst === true,
      split: typeof stored.split === 'number' ? Math.min(0.8, Math.max(0.2, newDefault(stored.split, stored.libraryFirst === true))) : DEFAULT_LAYOUT.split,
      cartwallSize: typeof stored.cartwallSize === 'number' && stored.cartwallSize > 0 ? stored.cartwallSize : null,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
};

export const usePlayoutLayout = () => {
  const [layout, setLayout] = useState(readLayout);
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // Not remembered: fine
    }
  }, [layout]);
  const update = useCallback((change: Partial<PlayoutLayout>) => setLayout(prev => ({ ...prev, ...change })), []);
  const reset = useCallback(() => setLayout(DEFAULT_LAYOUT), []);
  return { layout, update, reset };
};

/** True while a media query matches. */
export const useMediaQuery = (query: string) => {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    onChange();
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return matches;
};
