import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Same stand-in for the audio engine as playoutService.test.ts
const voices: FakeVoice[] = [];
class FakeVoice {
  playing = false;
  position = 0;
  duration = 180;
  loop = false;
  url: string | null = null;
  cues: Record<string, number> = {};
  trim = 0;
  duck = 0;
  constructor(public events: { onEnded: () => void }) { voices.push(this); }
  get loaded() { return this.url !== null; }
  load(url: string | null, cues = {}) { this.url = url; this.cues = cues; this.playing = false; this.position = 0; }
  setCues(cues: Record<string, number>) { this.cues = cues; }
  async play(fromStart = false) { if (fromStart) this.position = 0; this.playing = true; this.position ||= 0.1; this.inIntro = false; }
  inIntro = false;
  intro = 0;
  async playAfter(seconds: number) { this.inIntro = true; this.playing = true; this.intro = seconds; }
  retimeIntro(seconds: number) { this.intro = seconds; }
  get isLive() { return false; }
  async pause() { this.playing = false; }
  async stop() { this.playing = false; this.position = 0; }
  fadeOut() { return new Promise<void>(resolve => { this.finishFade = () => { this.playing = false; this.position = 0; resolve(); }; }); }
  finishFade: () => void = () => {};
  seek(s: number) { this.position = s; }
  setTrim(db: number) { this.trim = db; }
  setDuck(db: number) { this.duck = db; }
  levels() { return [0, 0]; }
  dispose() { this.playing = false; }
  end() { this.playing = false; this.events.onEnded(); }
}

vi.mock('./audioEngine', () => ({
  createVoice: async (_output: unknown, events: { onEnded: () => void }) => new FakeVoice(events),
  trackUrl: (track: { path?: string }) => (track.path ? `media:${track.path}` : null),
  probeDuration: async () => undefined,
}));

const broadcast = {
  asRunAppend: vi.fn(async (_entry: AsRunEntry) => true),
  publishNowPlaying: vi.fn(async (_payload: NowPlayingPayload) => ({})),
  listFallback: vi.fn(async (_folder: string) => ['/fb/x.mp3', '/fb/y.mp3']),
};
vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { broadcast } });

const { PlayoutService } = await import('./playoutService');
type Service = InstanceType<typeof PlayoutService>;

const tracks = (...names: string[]) => names.map(name => ({ id: name, title: name, artist: `Artist ${name}`, path: `/m/${name}.mp3` }));
const voiceOf = (name: string) => voices.find(v => v.url === `media:/m/${name}.mp3`)!;

const makeService = (...names: string[]) => {
  const service = new PlayoutService();
  service.addToPlaylist(tracks(...(names.length ? names : ['one', 'two', 'three'])));
  return service;
};

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** Today at hh:mm (ms). */
const today = (h: number, m: number) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

beforeEach(() => {
  voices.length = 0;
  vi.clearAllMocks();
});
afterEach(() => localStorage.clear());

describe('fixed-time items', () => {
  it('hard: loads the item shortly before its time, starts it on time and fades out the item on air', async () => {
    const service = makeService('one', 'two', 'three');
    service.setAutomation(true);
    service.setFixedTime('three', '14:00', 'hard');
    await service.playDeck('A');
    const at = today(14, 0);

    service.checkSchedule(at - 20_000);
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
    service.checkSchedule(at - 10_000);
    // Moved up after the item on air and loaded in the free player
    expect(service.getSnapshot().settings.playlist.map(p => p.id)).toEqual(['one', 'three', 'two']);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.item?.id).toBe('three'));
    expect(service.getSnapshot().decks.B.status).toBe('ready');

    service.checkSchedule(at);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    voiceOf('one').finishFade();
    await vi.waitFor(() => expect(service.getSnapshot().settings.playlist.find(p => p.id === 'one')?.played).toBe(true));
  });

  it('soft: the item follows the one on air instead of cutting it off', async () => {
    const service = makeService('one', 'two', 'three');
    service.setAutomation(true);
    service.setFixedTime('three', '14:00', 'soft');
    await service.playDeck('A');
    const at = today(14, 0);
    service.checkSchedule(at - 10_000);
    service.checkSchedule(at);
    await settle();
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    expect(service.getSnapshot().decks.B.item?.id).toBe('three');
    expect(service.getSnapshot().decks.B.status).toBe('ready');
    // At the end of the item on air it starts
    voiceOf('one').end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
  });

  it('does nothing without automation', async () => {
    const service = makeService('one', 'two', 'three');
    service.setFixedTime('three', '14:00', 'hard');
    await service.playDeck('A');
    service.checkSchedule(today(14, 0) - 10_000);
    service.checkSchedule(today(14, 0));
    await settle();
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
  });
});

describe('dead air', () => {
  it('starts what was added once the playlist had run dry', async () => {
    const service = makeService('one');
    service.setAutomation(true);
    await service.playDeck('A');
    voiceOf('one').end();
    expect(service.getSnapshot().anyPlaying).toBe(false);
    service.addToPlaylist(tracks('two'));
    const t = Date.now();
    service.checkDeadAir(t);
    service.checkDeadAir(t + 4000);
    expect(service.getSnapshot().anyPlaying).toBe(false);
    service.checkDeadAir(t + 5000);
    await vi.waitFor(() => expect(service.getSnapshot().anyPlaying).toBe(true));
  });

  it('leaves it quiet when someone stopped the air by hand', async () => {
    const service = makeService('one', 'two');
    service.setAutomation(true);
    await service.playDeck('A');
    await service.stopDeck('A');
    const t = Date.now();
    service.checkDeadAir(t);
    service.checkDeadAir(t + 60_000);
    await settle();
    expect(service.getSnapshot().anyPlaying).toBe(false);
  });

  it('a silence alarm on the mixer skips to the next item when that is switched on', async () => {
    const service = makeService('one', 'two');
    service.setAutomation(true);
    service.updateBroadcast({ ...service.getSettings().broadcast, deadAir: { enabled: true, seconds: 5, onMixerSilence: true } });
    await service.playDeck('A');
    service.onMixerSilence();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
  });
});

describe('fallback folder', () => {
  it('adds a random track from the folder when the playlist runs out', async () => {
    const service = makeService('one');
    service.updateBroadcast({ ...service.getSettings().broadcast, fallback: { enabled: true, folder: '/fb' } });
    service.setAutomation(true);
    // The empty player B gets one, and one more waits as the next item
    await vi.waitFor(() => expect(service.getSnapshot().settings.playlist).toHaveLength(3));
    const added = service.getSnapshot().settings.playlist.slice(1);
    expect(added.every(item => item.fallback)).toBe(true);
    // Not the same track twice while there is a choice
    expect(new Set(added.map(item => item.path))).toEqual(new Set(['/fb/x.mp3', '/fb/y.mp3']));
    expect(service.getSnapshot().decks.B.item?.fallback).toBe(true);
    expect(broadcast.listFallback).toHaveBeenCalledWith('/fb');
  });

  it('adds nothing while there is still something to play', async () => {
    const service = makeService('one', 'two', 'three');
    service.updateBroadcast({ ...service.getSettings().broadcast, fallback: { enabled: true, folder: '/fb' } });
    service.setAutomation(true);
    await settle();
    expect(service.getSnapshot().settings.playlist).toHaveLength(3);
  });
});

describe('as-run log and now playing', () => {
  it('logs an item once it goes off air, with when it started and ended', async () => {
    const service = makeService('one', 'two');
    await service.playDeck('A');
    await service.pauseDeck('A');
    await service.playDeck('A'); // a pause does not start a new entry
    voiceOf('one').end();
    expect(broadcast.asRunAppend).toHaveBeenCalledTimes(1);
    const entry = broadcast.asRunAppend.mock.calls[0][0];
    expect(entry).toMatchObject({ title: 'one', artist: 'Artist one', player: 'A', source: 'player', ended: 'end', path: '/m/one.mp3' });
    expect(entry.endedAt).toBeGreaterThanOrEqual(entry.startedAt);
  });

  it('logs nothing when the as-run log is off', async () => {
    const service = makeService('one');
    service.updateBroadcast({ ...service.getSettings().broadcast, asRun: false });
    await service.playDeck('A');
    voiceOf('one').end();
    expect(broadcast.asRunAppend).not.toHaveBeenCalled();
  });

  it('announces the item on air with the template', async () => {
    const service = makeService('one');
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, nowPlaying: { ...b.nowPlaying, webhook: { enabled: true, url: 'http://example.test/np' } } });
    await service.playDeck('A');
    expect(broadcast.publishNowPlaying).toHaveBeenCalledTimes(1);
    expect(broadcast.publishNowPlaying.mock.calls[0][0].text).toBe('Artist one - one');
  });

  it('announces nothing when no output is switched on', async () => {
    const service = makeService('one');
    await service.playDeck('A');
    expect(broadcast.publishNowPlaying).not.toHaveBeenCalled();
  });
});

describe('voice tracks', () => {
  it('ducks the other player while a voice track plays, and comes back up after it', async () => {
    const service = makeService('one');
    service.addVoiceTrack('/m/vt.mp3', 12);
    expect(service.getSnapshot().decks.B.item?.kind).toBe('voice');
    await service.playDeck('A');
    await service.playDeck('B');
    expect(voiceOf('one').duck).toBe(-10);
    voiceOf('vt').end();
    expect(voiceOf('one').duck).toBe(0);
  });
});

describe('voice track running out under the next item', () => {
  it('keeps the next item ducked until the voice track has ended (automation through one player)', async () => {
    const service = new PlayoutService();
    service.addVoiceTrack('/m/vt.mp3', 20, 0);
    service.addToPlaylist(tracks('two'));
    service.setAutomationDeck('A');
    service.setAutomation(true);
    const vt = service.getSnapshot().settings.playlist[0];
    service.setCues(vt, { startNext: 15 }, 20);
    await service.playDeck('A');
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.next?.id).toBe('two'));
    voiceOf('vt').position = 15;
    service.checkAutomation();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('two'));
    expect(voiceOf('two').duck).toBe(-10);
    voiceOf('vt').end();
    expect(voiceOf('two').duck).toBe(0);
  });
});

describe('crash recovery', () => {
  const crash = (service: Service) => {
    // What the timer saves every second; then the window dies without closing properly
    (service as unknown as { saveResume: (now: number) => void }).saveResume(Date.now() - 3000);
  };

  it('plays on where the item was, plus the time the restart took', async () => {
    const before = makeService('one', 'two');
    await before.playDeck('A');
    voiceOf('one').position = 42;
    crash(before);

    voices.length = 0;
    const after = new PlayoutService();
    await after.resumeAfterCrash();
    await vi.waitFor(() => expect(after.getSnapshot().decks.A.status).toBe('playing'));
    expect(voiceOf('one').position).toBeGreaterThanOrEqual(44.9);
    expect(voiceOf('one').position).toBeLessThan(47);
  });

  it('does not resume when that is switched off', async () => {
    const before = makeService('one', 'two');
    before.updateBroadcast({ ...before.getSettings().broadcast, resumeAfterCrash: false });
    await before.playDeck('A');
    crash(before);
    voices.length = 0;
    const after = new PlayoutService();
    await after.resumeAfterCrash();
    expect(after.getSnapshot().decks.A.status).toBe('ready');
  });
});

describe('bed under the news', () => {
  const withBed = (service: Service, bed = { enabled: true, path: '/beds/bed.mp3', gainDb: -14, newsAt: 0 }) => {
    service.updateBroadcast({
      ...service.getSettings().broadcast,
      news: [{ id: 'n1', name: 'News', path: '/m/news.mp3', maxAgeMinutes: 20, download: { enabled: false, url: '', minute: 58 }, bed }],
    });
  };
  const bedVoices = () => voices.filter(v => v.url === 'media:/beds/bed.mp3');

  it('loops under the news on its player, pauses with it and fades out when it ends', async () => {
    const service = makeService('news', 'two');
    withBed(service);
    await service.playDeck('A');
    await vi.waitFor(() => expect(bedVoices()).toHaveLength(1));
    const bed = bedVoices()[0];
    expect(bed.playing).toBe(true);
    expect(bed.loop).toBe(true);
    expect(bed.trim).toBeLessThanOrEqual(-14 + 12);
    expect(bed.trim).toBeGreaterThanOrEqual(-14 - 12);

    await service.pauseDeck('A');
    expect(bed.playing).toBe(false);
    await service.playDeck('A');
    expect(bed.playing).toBe(true);
    expect(bedVoices()).toHaveLength(1);

    const fadeOut = vi.spyOn(bed, 'fadeOut');
    voiceOf('news').end();
    expect(fadeOut).toHaveBeenCalled();
    bed.finishFade();
    await settle();
    expect(bed.playing).toBe(false);
    // Not started again for the next item
    service.updateBroadcast({ ...service.getSettings().broadcast });
    await settle();
    expect(bedVoices()).toHaveLength(1);
  });

  it('stops with the news when it is stopped by hand', async () => {
    const service = makeService('news', 'two');
    withBed(service);
    await service.playDeck('A');
    await vi.waitFor(() => expect(bedVoices()).toHaveLength(1));
    const bed = bedVoices()[0];
    const fadeOut = vi.spyOn(bed, 'fadeOut');
    await service.stopDeck('A');
    expect(fadeOut).toHaveBeenCalled();
    bed.finishFade();
    await settle();
    expect(bed.playing).toBe(false);
  });

  it('plays no bed under other items, or when it is switched off', async () => {
    const service = makeService('two', 'news');
    withBed(service, { enabled: false, path: '/beds/bed.mp3', gainDb: -14, newsAt: 0 });
    await service.playDeck('A');
    await service.playDeck('B');
    await settle();
    expect(bedVoices()).toHaveLength(0);
  });
});

describe('bed intro before the news', () => {
  it('starts the bed first at full level; the news comes in at its point and the bed drops', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const service = makeService('news', 'two');
      service.updateBroadcast({
        ...service.getSettings().broadcast,
        news: [{ id: 'n1', name: 'News', path: '/m/news.mp3', maxAgeMinutes: 20, download: { enabled: false, url: '', minute: 58 }, bed: { enabled: true, path: '/beds/bed.mp3', gainDb: -14, newsAt: 4.5 } }],
      });
      await service.playDeck('A');
      const news = voiceOf('news');
      expect(news.inIntro).toBe(true);
      expect(news.intro).toBe(4.5);
      await vi.waitFor(() => expect(voices.some(v => v.url === 'media:/beds/bed.mp3' && v.playing)).toBe(true));
      const bed = voices.find(v => v.url === 'media:/beds/bed.mp3')!;
      const fullLevel = bed.trim;
      // In step with the bed once it runs (the stand-in bed is 0.1 s in)
      await vi.waitFor(() => expect(news.intro).toBeCloseTo(4.4, 5));
      vi.advanceTimersByTime(4600);
      expect(bed.trim).toBe(fullLevel - 14);
    } finally {
      vi.useRealTimers();
    }
  });
});
