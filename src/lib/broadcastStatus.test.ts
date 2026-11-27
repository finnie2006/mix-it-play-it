import { describe, expect, it } from 'vitest';
import { channelStatus, formatDuration, nextOnAirSince, secondsToNextHour } from './broadcastStatus';

describe('channelStatus', () => {
  it('is open from the threshold up, unless muted', () => {
    expect(channelStatus({ value: 9.9 }, 10)).toBe('closed');
    expect(channelStatus({ value: 10 }, 10)).toBe('open');
    expect(channelStatus({ value: 80, muted: true }, 10)).toBe('muted');
    expect(channelStatus({ value: 0, muted: true }, 10)).toBe('muted');
  });

  it('is unknown before the mixer reported the fader', () => {
    expect(channelStatus(undefined, 10)).toBe('unknown');
  });
});

describe('secondsToNextHour', () => {
  it('counts down to the top of the hour', () => {
    expect(secondsToNextHour(new Date(2026, 10, 27, 15, 55, 48))).toBe(252);
    expect(secondsToNextHour(new Date(2026, 10, 27, 15, 59, 59))).toBe(1);
    expect(secondsToNextHour(new Date(2026, 10, 27, 16, 0, 0))).toBe(3600);
  });
});

describe('formatDuration', () => {
  it('formats minutes and hours', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(83)).toBe('1:23');
    expect(formatDuration(3600)).toBe('1:00:00');
    expect(formatDuration(3723.9)).toBe('1:02:03');
    expect(formatDuration(-5)).toBe('0:00');
  });
});

describe('nextOnAirSince', () => {
  it('starts when the first mic opens, keeps running, and clears when all close', () => {
    let since = nextOnAirSince(null, false, 1000);
    expect(since).toBeNull();
    since = nextOnAirSince(since, true, 2000);
    expect(since).toBe(2000);
    since = nextOnAirSince(since, true, 5000); // another mic opens: same stretch
    expect(since).toBe(2000);
    since = nextOnAirSince(since, false, 9000);
    expect(since).toBeNull();
  });
});
