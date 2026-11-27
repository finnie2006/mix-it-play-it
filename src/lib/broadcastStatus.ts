/**
 * Pure helpers for the broadcasting dashboard: whether a channel is live, how
 * long the mics have been open, and how long until the top of the hour.
 */

export type ChannelStatus = 'open' | 'closed' | 'muted' | 'unknown';

export interface FaderSnapshot {
  value: number; // fader position, 0-100 %
  muted?: boolean;
}

/** A channel is live when its fader is at or above the threshold and it is not muted. */
export function channelStatus(state: FaderSnapshot | undefined, threshold: number): ChannelStatus {
  if (!state) return 'unknown';
  if (state.muted) return 'muted';
  return state.value >= threshold ? 'open' : 'closed';
}

/** Seconds left until the next full hour (3600 exactly on the hour). */
export function secondsToNextHour(date: Date): number {
  return 3600 - (date.getMinutes() * 60 + date.getSeconds());
}

/** 83 → "1:23", 3723 → "1:02:03". Negative values count as 0. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = String(s % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/**
 * When the current on-air stretch started: kept while any mic stays open,
 * started when the first one opens, cleared when the last one closes.
 */
export function nextOnAirSince(previous: number | null, onAir: boolean, now: number): number | null {
  if (!onAir) return null;
  return previous ?? now;
}

/** Tailwind classes for a channel label: red (mic) or green (player) when live, struck through when muted. */
export function channelLabelClass(status: ChannelStatus | undefined, tone: 'mic' | 'player'): string {
  if (status === 'open') return tone === 'mic' ? 'bg-bad text-on-fill' : 'bg-ok text-on-fill';
  if (status === 'muted') return 'text-muted line-through decoration-bad/70';
  return '';
}

/** Level (dBFS) at or above which a meter latches its clip indicator. */
export const CLIP_DB = 0;
