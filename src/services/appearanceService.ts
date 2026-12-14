import { useSyncExternalStore } from 'react';

/**
 * How the app looks on this computer, on top of the colour scheme: the accent colour of the
 * primary controls and the scale of the whole interface. Colours come from the tokens in CSS
 * (src/index.css, [data-accent]); the scale is the root font size, so everything in rem grows.
 */

/** 'ink' is the house style: the primary control lit in the text colour, no hue. */
export const ACCENTS = ['ink', 'blue', 'cyan', 'violet', 'pink', 'orange'] as const;
export type Accent = (typeof ACCENTS)[number];

/** Root font size in percent of the browser's 16px. */
export const SCALES = [87.5, 100, 112.5, 125] as const;
export type Scale = (typeof SCALES)[number];

export interface Appearance {
  accent: Accent;
  scale: Scale;
}

export const DEFAULT_APPEARANCE: Appearance = { accent: 'ink', scale: 100 };

/** The swatch shown in the settings: the accent on the dark schemes. */
export const ACCENT_SWATCH: Record<Accent, string> = {
  ink: 'oklch(95% 0.005 250)',
  blue: 'oklch(74% 0.13 250)',
  cyan: 'oklch(80% 0.11 210)',
  violet: 'oklch(74% 0.14 295)',
  pink: 'oklch(75% 0.15 350)',
  orange: 'oklch(78% 0.14 55)',
};

const STORAGE_KEY = 'ui-appearance';

export const isAccent = (value: unknown): value is Accent => ACCENTS.includes(value as Accent);
const isScale = (value: unknown): value is Scale => SCALES.includes(value as Scale);

export const readAppearance = (raw: unknown): Appearance => {
  const stored = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    accent: isAccent(stored.accent) ? stored.accent : DEFAULT_APPEARANCE.accent,
    scale: isScale(stored.scale) ? stored.scale : DEFAULT_APPEARANCE.scale,
  };
};

const load = (): Appearance => {
  try {
    return readAppearance(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return DEFAULT_APPEARANCE;
  }
};

/** Puts an accent on a page (also the browser dashboard, which follows the studio app). */
export const applyAccent = (accent: Accent, root: HTMLElement = document.documentElement) => {
  if (accent === 'ink') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', accent);
};

const applyScale = (scale: Scale, root: HTMLElement = document.documentElement) => {
  root.style.fontSize = scale === 100 ? '' : `${scale}%`;
};

class AppearanceService {
  private current: Appearance = DEFAULT_APPEARANCE;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window === 'undefined') return;
    this.current = load();
    applyAccent(this.current.accent);
    applyScale(this.current.scale);
    // Another window of the app changed it
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY) return;
      this.current = load();
      this.apply();
    });
  }

  get = () => this.current;

  set(change: Partial<Appearance>) {
    this.current = readAppearance({ ...this.current, ...change });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Not remembered: fine
    }
    this.apply();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private apply() {
    applyAccent(this.current.accent);
    applyScale(this.current.scale);
    for (const listener of this.listeners) listener();
  }
}

export const appearanceService = new AppearanceService();

export const useAppearance = () => useSyncExternalStore(appearanceService.subscribe, appearanceService.get);
