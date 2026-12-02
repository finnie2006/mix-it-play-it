import { useSyncExternalStore } from 'react';

/**
 * What the app is used as: the whole X-Air studio, or only the playout (no mixer). Only
 * the playout hides everything about the mixer and never connects to one; the mixer
 * settings are kept for when the mode goes back.
 */
export type AppMode = 'studio' | 'playout';

export const APP_MODE_KEY = 'app-mode';

const read = (): AppMode => {
  try {
    return localStorage.getItem(APP_MODE_KEY) === 'playout' ? 'playout' : 'studio';
  } catch {
    return 'studio';
  }
};

let mode = read();
const listeners = new Set<() => void>();

export const getAppMode = (): AppMode => mode;
export const isPlayoutOnly = () => mode === 'playout';

export const subscribeAppMode = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Takes over what is stored (after a backup was put back). */
export const reloadAppMode = () => {
  const next = read();
  if (next === mode) return;
  mode = next;
  listeners.forEach(listener => listener());
};

export const setAppMode = (next: AppMode) => {
  localStorage.setItem(APP_MODE_KEY, next);
  reloadAppMode();
};

/** True while the app is only a playout; the component redraws when that changes. */
export const usePlayoutOnly = () => useSyncExternalStore(subscribeAppMode, isPlayoutOnly, isPlayoutOnly);
