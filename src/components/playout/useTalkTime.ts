import { useState } from 'react';

interface TalkState {
  playing: boolean;
  /** When the last player stopped; null while one plays or before anything played. */
  since: number | null;
}

/** Next state when the players change: talking starts the moment the last player stops. */
export const nextTalkState = (state: TalkState, playing: boolean, now: number): TalkState => {
  if (state.playing === playing) return state;
  return { playing, since: playing ? null : now };
};

/** Whole seconds talked since the last player stopped, or null while something plays. */
export const talkSeconds = (state: TalkState, now: number): number | null =>
  state.playing || state.since === null ? null : Math.max(0, Math.floor((now - state.since) / 1000));

/**
 * Talk time for the studio clock: counts up while no player plays, from the moment the last
 * one stopped. Carts do not count, so talking over a bed still counts as talking. Nothing
 * shows at start-up until something has played. `now` is the clock's wall time.
 */
export const useTalkTime = (playing: boolean, now: number): number | null => {
  const [state, setState] = useState<TalkState>({ playing, since: null });
  const next = nextTalkState(state, playing, now);
  if (next !== state) setState(next);
  return talkSeconds(next, now);
};
