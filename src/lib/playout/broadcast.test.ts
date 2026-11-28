import { describe, expect, it } from 'vitest';
import { fixedTimeAt, formatNowPlaying, formatTimeOfDay, fromStored, parseTimeOfDay, pickFallback, toStorable } from './model';
import { encodeWav, joinChunks } from './wav';

describe('time of day', () => {
  it('reads HH:MM and HH:MM:SS', () => {
    expect(parseTimeOfDay('14:00')).toBe(50400);
    expect(parseTimeOfDay(' 7:05:30 ')).toBe(7 * 3600 + 5 * 60 + 30);
    expect(parseTimeOfDay('24:00')).toBeNull();
    expect(parseTimeOfDay('12:60')).toBeNull();
    expect(parseTimeOfDay('noon')).toBeNull();
    expect(parseTimeOfDay('1400')).toBe(50400);
    expect(parseTimeOfDay('930')).toBe(9 * 3600 + 30 * 60);
    expect(parseTimeOfDay('235959')).toBe(86399);
    expect(parseTimeOfDay('14.30')).toBe(14 * 3600 + 30 * 60);
    expect(formatTimeOfDay(50400)).toBe('14:00');
    expect(formatTimeOfDay(50430)).toBe('14:00:30');
  });

  it('a fixed time is today, or tomorrow once it is more than the grace period past', () => {
    const now = new Date();
    now.setHours(14, 0, 30, 0);
    const today = new Date(now);
    today.setHours(14, 0, 0, 0);
    expect(fixedTimeAt('14:00', now.getTime())).toBe(today.getTime());
    expect(fixedTimeAt('13:00', now.getTime())).toBe(today.getTime() - 3600_000 + 24 * 3600_000);
    expect(fixedTimeAt('bad', now.getTime())).toBeNull();
  });
});

describe('now playing text', () => {
  it('fills the template and drops a dangling separator without artist', () => {
    expect(formatNowPlaying('{artist} - {title}', { id: '1', title: 'Song', artist: 'Band' })).toBe('Band - Song');
    expect(formatNowPlaying('{artist} - {title}', { id: '1', title: 'Song' })).toBe('Song');
    expect(formatNowPlaying('{title} ({year}) {unknown}', { id: '1', title: 'Song', year: 1999 })).toBe('Song (1999) {unknown}');
  });
});

describe('fallback pick', () => {
  it('avoids recently played tracks while there is a choice', () => {
    expect(pickFallback(['a', 'b', 'c'], ['a', 'b'], () => 0.99)).toBe('c');
    expect(pickFallback(['a'], ['a'])).toBe('a');
    expect(pickFallback([], [])).toBeNull();
  });
});

describe('stored broadcast settings', () => {
  it('fill in defaults and clamp values', () => {
    const settings = fromStored({ broadcast: { duckDb: -99, deadAir: { seconds: 1 }, nowPlaying: { webhook: { enabled: true, url: 'http://x' } } } });
    expect(settings.broadcast.duckDb).toBe(-30);
    expect(settings.broadcast.deadAir).toEqual({ enabled: true, seconds: 2, onMixerSilence: false });
    expect(settings.broadcast.nowPlaying.webhook).toEqual({ enabled: true, url: 'http://x' });
    expect(settings.broadcast.nowPlaying.textFile.template).toBe('{artist} - {title}');
    expect(settings.broadcast.resumeAfterCrash).toBe(true);
  });

  it('keep fixed times and voice tracks in the playlist', () => {
    const settings = fromStored({
      playlist: [{ id: 'a', title: 'A', path: '/a.wav', kind: 'voice', fixedTime: '14:00', fixedMode: 'soft', fallback: true }],
    });
    const stored = toStorable(settings).playlist[0];
    expect(stored).toMatchObject({ kind: 'voice', fixedTime: '14:00', fixedMode: 'soft', fallback: true });
  });
});

describe('WAV', () => {
  it('writes a 16-bit PCM header and the samples', () => {
    const data = encodeWav([joinChunks([new Float32Array([0, 1]), new Float32Array([-1])])], 48000);
    const view = new DataView(data);
    expect(String.fromCharCode(...new Uint8Array(data, 0, 4))).toBe('RIFF');
    expect(view.getUint16(22, true)).toBe(1); // channels
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(40, true)).toBe(6); // 3 samples × 2 bytes
    expect(view.getInt16(44 + 2, true)).toBe(0x7fff);
    expect(view.getInt16(44 + 4, true)).toBe(-0x8000);
  });
});
