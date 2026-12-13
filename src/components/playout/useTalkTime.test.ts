import { describe, expect, it } from 'vitest';
import { nextTalkState, talkSeconds } from './useTalkTime';

describe('talk time', () => {
  it('shows nothing before anything has played', () => {
    expect(talkSeconds({ playing: false, since: null }, 5000)).toBeNull();
  });

  it('counts up from the moment the last player stops', () => {
    const playing = { playing: true, since: null };
    const stopped = nextTalkState(playing, false, 10_000);
    expect(stopped).toEqual({ playing: false, since: 10_000 });
    expect(talkSeconds(stopped, 10_000)).toBe(0);
    expect(talkSeconds(stopped, 75_900)).toBe(65);
  });

  it('stops counting when a player starts again', () => {
    const talking = { playing: false, since: 10_000 };
    const next = nextTalkState(talking, true, 40_000);
    expect(talkSeconds(next, 50_000)).toBeNull();
  });

  it('keeps the same state while nothing changes', () => {
    const talking = { playing: false, since: 10_000 };
    expect(nextTalkState(talking, false, 99_000)).toBe(talking);
  });
});
