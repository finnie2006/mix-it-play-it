import { describe, expect, it } from 'vitest';
import {
  defaultPlayoutSettings, faderEdge, formatTime, fromStored, moveItem, nextItemToLoad, parseLength, resizeCarts, titleFromPath, toStorable, trimPlayed,
} from './model';

const link = { startThreshold: 5, stopThreshold: 2 };

describe('faderEdge', () => {
  it('never triggers on the first reading, so connecting with an open fader does not start a song', () => {
    expect(faderEdge(undefined, 80, link)).toBeNull();
  });
  it('starts when the fader crosses the start threshold upwards', () => {
    expect(faderEdge(0, 4, link)).toBeNull();
    expect(faderEdge(4, 5, link)).toBe('start');
    expect(faderEdge(5, 70, link)).toBeNull();
  });
  it('stops only below the stop threshold (hysteresis)', () => {
    expect(faderEdge(70, 3, link)).toBeNull();
    expect(faderEdge(3, 1, link)).toBe('stop');
    expect(faderEdge(70, 0, link)).toBe('stop');
  });
  it('treats a stop threshold above the start threshold as equal to it', () => {
    expect(faderEdge(10, 4, { startThreshold: 5, stopThreshold: 20 })).toBe('stop');
  });
});

describe('nextItemToLoad', () => {
  const playlist = [{ id: 'a', title: 'A', played: true }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
  it('skips played items and items in a player', () => {
    expect(nextItemToLoad(playlist, { A: null, B: 'b' })?.id).toBe('c');
    expect(nextItemToLoad(playlist, { A: null, B: null })?.id).toBe('b');
    expect(nextItemToLoad(playlist, { A: 'b', B: 'c' })).toBeNull();
  });
});

describe('trimPlayed', () => {
  const playlist = [
    { id: 'a', title: 'A', played: true },
    { id: 'b', title: 'B', played: true },
    { id: 'c', title: 'C', played: true },
    { id: 'd', title: 'D' },
    { id: 'e', title: 'E', played: true },
  ];
  const ids = (list: Array<{ id: string }>) => list.map(item => item.id).join('');
  it('keeps everything without a limit', () => {
    expect(trimPlayed(playlist, null, new Set())).toBe(playlist);
  });
  it('keeps the most recent played items, and all unplayed ones', () => {
    expect(ids(trimPlayed(playlist, 2, new Set()))).toBe('cde');
    expect(ids(trimPlayed(playlist, 0, new Set()))).toBe('d');
    expect(trimPlayed(playlist, 4, new Set())).toBe(playlist);
  });
  it('keeps items in use, without counting them', () => {
    expect(ids(trimPlayed(playlist, 1, new Set(['a'])))).toBe('ade');
  });
});

describe('helpers', () => {
  it('moves items', () => {
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
  });
  it('titles from paths', () => {
    expect(titleFromPath('C:\\Music\\Artist - Song.mp3')).toBe('Artist - Song');
    expect(titleFromPath('/home/x/jingle_top_of_hour.wav')).toBe('jingle top of hour');
  });
  it('formats times', () => {
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(0.4, true)).toBe('0:01');
    expect(formatTime(undefined)).toBe('--:--');
  });
  it('resizes the cart grid keeping existing carts', () => {
    const carts = defaultPlayoutSettings().cartwall.carts;
    expect(resizeCarts(carts, 2, 2)).toEqual(carts.slice(0, 4));
    const grown = resizeCarts(carts, 4, 4);
    expect(grown).toHaveLength(16);
    expect(grown.slice(0, 12)).toEqual(carts);
  });
});

describe('storage', () => {
  it('drops session-only tracks and keeps file paths', () => {
    const settings = defaultPlayoutSettings();
    settings.playlist = [
      { id: 'p', title: 'On disk', path: '/music/a.mp3' },
      { id: 'b', title: 'Browser', blobUrl: 'blob:x' },
    ];
    settings.deckItems = { A: 'p', B: 'b', C: null };
    settings.cartwall.carts[0].track = { id: 't', title: 'Blob', blobUrl: 'blob:y' };
    const restored = fromStored(JSON.parse(JSON.stringify(toStorable(settings))));
    expect(restored.playlist.map(i => i.id)).toEqual(['p']);
    expect(restored.deckItems).toEqual({ A: 'p', B: null, C: null });
    expect(restored.cartwall.carts[0].track).toBeNull();
  });
  it('keeps a third player only when three players are on', () => {
    const settings = defaultPlayoutSettings();
    settings.playlist = [
      { id: 'a', title: 'A', path: '/a.mp3', album: 'Alb', year: 1999 },
      { id: 'c', title: 'C', path: '/c.mp3' },
    ];
    settings.deckItems = { A: 'a', B: null, C: 'c' };
    expect(fromStored(JSON.parse(JSON.stringify(toStorable(settings)))).deckItems).toEqual({ A: 'a', B: null, C: null });
    settings.deckCount = 3;
    const restored = fromStored(JSON.parse(JSON.stringify(toStorable(settings))));
    expect(restored.deckCount).toBe(3);
    expect(restored.deckItems).toEqual({ A: 'a', B: null, C: 'c' });
    expect(restored.playlist[0]).toMatchObject({ album: 'Alb', year: 1999 });
  });
  it('keeps the dashboard microphone', () => {
    const settings = defaultPlayoutSettings();
    expect(settings.dashboardMic).toBeNull();
    settings.dashboardMic = { input: { deviceId: '', pipewire: { source: 'xr18', channel: 2, label: 'XR18 · USB 3' } }, name: 'Host' };
    expect(fromStored(JSON.parse(JSON.stringify(toStorable(settings)))).dashboardMic).toEqual(settings.dashboardMic);
    expect(fromStored({ dashboardMic: { input: 'x', name: 5 } }).dashboardMic).toEqual({ input: { deviceId: '' }, name: '' });
    expect(fromStored({ dashboardMic: 'x' }).dashboardMic).toBeNull();
  });
  it('survives garbage', () => {
    expect(fromStored('nope').cartwall.carts).toHaveLength(12);
    expect(fromStored({ cartwall: { rows: 99, columns: -3, carts: 'x' } }).cartwall.carts).toHaveLength(8);
  });
});

import { normalizeCues } from './model';
import { autoCues, computeEnvelope } from './waveform';

describe('normalizeCues', () => {
  it('keeps markers inside the file and in order', () => {
    expect(normalizeCues({ cueIn: -1, cueOut: 500, introEnd: 0, startNext: 400, fadeOut: 3 }, 200))
      .toEqual({ startNext: 200, fadeOut: 3 });
    expect(normalizeCues({ cueIn: 5, cueOut: 3 }, 10)).toEqual({ cueIn: 5, cueOut: 5 });
    expect(normalizeCues({ cueIn: 1, introEnd: 12, fadeIn: 0 }, 60)).toEqual({ cueIn: 1, introEnd: 12 });
  });
});

describe('autoCues', () => {
  // 1 s silence, 6 s loud, 2 s quiet tail, 1 s silence (at 1 kHz)
  const rate = 1000;
  const samples = new Float32Array(10 * rate);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const level = t < 1 ? 0 : t < 7 ? 0.5 : t < 9 ? 0.05 : 0;
    samples[i] = level * Math.sin(i * 0.7);
  }
  it('finds first sound, last sound and the start of the quiet ending', () => {
    const cues = autoCues(computeEnvelope([samples], rate));
    expect(cues.cueIn).toBeCloseTo(1, 1);
    // Last sound at 9 s plus a second of margin reaches the end of the file: plays to the end
    expect(cues.cueOut).toBeUndefined();
    expect(Math.abs(cues.startNext! - 7)).toBeLessThan(0.15);
  });
  it('keeps a soft tail below -40 dB audible', () => {
    // 6 s loud, then a -50 dB tail until 8 s, then 12 s silence
    const tailed = new Float32Array(20 * rate);
    for (let i = 0; i < tailed.length; i++) {
      const t = i / rate;
      tailed[i] = (t < 6 ? 0.5 : t < 8 ? 0.0032 : 0) * Math.sin(i * 0.7);
    }
    const cues = autoCues(computeEnvelope([tailed], rate));
    expect(cues.cueOut).toBeGreaterThanOrEqual(8);
    expect(cues.cueOut).toBeLessThanOrEqual(9.1);
  });
  it('returns nothing for silence', () => {
    expect(autoCues(computeEnvelope([new Float32Array(1000)], rate))).toEqual({});
  });
});

describe('parseLength', () => {
  it('reads minutes, min:sec and h:min:sec', () => {
    expect(parseLength('90')).toBe(5400);
    expect(parseLength('45:30')).toBe(2730);
    expect(parseLength('1:00:00')).toBe(3600);
    expect(parseLength(' 2:30:15 ')).toBe(9015);
  });

  it('refuses what is not a length', () => {
    for (const bad of ['', '0', '0:00', 'abc', '1:60', '1:61:00', '1:2:3:4', '-5']) expect(parseLength(bad)).toBeNull();
  });
});

describe('stream and timing items in storage', () => {
  it('keep their stream address, fill and link flags, and drop streams without a web address', () => {
    const settings = defaultPlayoutSettings();
    settings.playlist = [
      { id: 's', title: 'Night', kind: 'stream', streamUrl: 'https://radio.example/live', duration: 3600, silenceTimeout: 20, linkNext: true },
      { id: 'f', title: 'Ad', path: '/m/ad.mp3', fill: true },
      { id: 'x', title: 'Bad', kind: 'stream', streamUrl: 'file:///etc/passwd', duration: 60 },
    ];
    const back = fromStored(JSON.parse(JSON.stringify(toStorable(settings))));
    expect(back.playlist.map(p => p.id)).toEqual(['s', 'f']);
    expect(back.playlist[0]).toMatchObject({ kind: 'stream', streamUrl: 'https://radio.example/live', silenceTimeout: 20, linkNext: true });
    expect(back.playlist[1].fill).toBe(true);
  });

  it('keep news sources and the soft limit', () => {
    const settings = defaultPlayoutSettings();
    settings.broadcast.softMaxLate = 90;
    settings.broadcast.news = [{ id: 'n', name: 'News', path: '/n.mp3', maxAgeMinutes: 15, download: { enabled: true, url: 'https://x/n.mp3', minute: 57, user: 'u', password: 'p' } }];
    const back = fromStored(JSON.parse(JSON.stringify(toStorable(settings))));
    expect(back.broadcast.softMaxLate).toBe(90);
    expect(back.broadcast.news).toEqual(settings.broadcast.news);
    expect(fromStored({ broadcast: { news: [{ download: { minute: 99 } }] } }).broadcast.news[0].download.minute).toBe(59);
  });
});
