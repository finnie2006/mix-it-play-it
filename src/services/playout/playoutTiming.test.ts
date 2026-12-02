import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Same stand-in for the audio engine as playoutService.test.ts, remembering how items were loaded
const voices: FakeVoice[] = [];
class FakeVoice {
  playing = false;
  position = 0;
  duration = 180;
  loop = false;
  url: string | null = null;
  cues: Record<string, number> = {};
  options: { live?: boolean; silenceTimeout?: number } = {};
  trim = 0;
  duck = 0;
  fading = false;
  constructor(public events: { onEnded: () => void }) { voices.push(this); }
  get loaded() { return this.url !== null; }
  load(url: string | null, cues = {}, options = {}) { this.url = url; this.cues = cues; this.options = options; this.playing = false; this.position = 0; }
  setCues(cues: Record<string, number>) { this.cues = cues; }
  async play(fromStart = false) { if (fromStart) this.position = 0; this.playing = true; this.position ||= 0.1; }
  async pause() { this.playing = false; }
  async stop() { this.playing = false; this.position = 0; }
  fadeOut() { this.fading = true; return new Promise<void>(resolve => { this.finishFade = () => { this.fading = false; this.playing = false; this.position = 0; resolve(); }; }); }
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
  trackUrl: (track: { path?: string; kind?: string; streamUrl?: string }) =>
    track.kind === 'stream' ? (track.streamUrl ? `stream:${track.streamUrl}` : null) : track.path ? `media:${track.path}` : null,
  probeDuration: async () => undefined,
}));

const broadcast = {
  asRunAppend: vi.fn(async (_entry: AsRunEntry) => true),
  publishNowPlaying: vi.fn(async (_payload: NowPlayingPayload) => ({})),
  listFallback: vi.fn(async (_folder: string) => [] as string[]),
  newsStat: vi.fn(async (_paths: string[]) => [] as Array<{ path: string; mtimeMs: number; size: number } | null>),
  newsDownload: vi.fn(async (_url: string, _path: string, _auth?: { user: string; password: string }) => ({ ok: true as const, bytes: 1000 })),
  newsPath: vi.fn(async (id: string, _url: string) => `/data/news/${id}.mp3`),
};
const playout = {
  describe: vi.fn(async (_paths: string[]) => [] as Array<Partial<LibraryEntry>>),
  checkFiles: vi.fn(async (_paths: string[]) => [] as string[]),
  saveData: vi.fn(async () => true),
};
vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { broadcast, playout } });

const { PlayoutService } = await import('./playoutService');
const { PlanRunner } = await import('./planRunner');
const { dateKey } = await import('@/lib/playout/planner');
type Track = { id: string; title: string; path: string; duration?: number; fill?: boolean };

const track = (id: string, duration?: number): Track => ({ id, title: id, path: `/m/${id}.mp3`, duration });
const voiceOf = (name: string) => voices.find(v => v.url === `media:/m/${name}.mp3`)!;

const makeService = (...items: Track[]) => {
  const service = new PlayoutService();
  service.addToPlaylist(items);
  return service;
};

/** Today at hh:mm:ss (ms). */
const today = (h: number, m: number, s = 0) => {
  const d = new Date();
  d.setHours(h, m, s, 0);
  return d.getTime();
};

beforeEach(() => {
  voices.length = 0;
  vi.clearAllMocks();
});
afterEach(() => localStorage.clear());

describe('fill blocks', () => {
  const block = () => {
    const service = makeService(track('song', 200), track('ad1', 30), track('ad2', 25), track('news', 180), track('after', 100));
    service.setFill('ad1', true);
    service.setFill('ad2', true);
    service.setFixedTime('news', '14:00', 'hard');
    service.setAutomation(true);
    return service;
  };

  it('starts the block early enough to end exactly on the fixed time, fading out what is on air', async () => {
    const service = block();
    await service.playDeck('A');
    const blockAt = today(14, 0) - 55_000;
    service.checkSchedule(blockAt - 20_000);
    expect(voiceOf('song').fading).toBe(false);
    service.checkSchedule(blockAt - 10_000);
    service.checkSchedule(blockAt);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    expect(service.getSnapshot().decks.B.item?.id).toBe('ad1');
    expect(voiceOf('song').fading).toBe(true);
  });

  it('the fixed-time item never cuts off its own block: it follows the last item', async () => {
    const service = block();
    await service.playDeck('A');
    const blockAt = today(14, 0) - 55_000;
    service.checkSchedule(blockAt);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    await vi.waitFor(() => expect(voiceOf('song').fading).toBe(true));
    voiceOf('song').finishFade();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('ad2'));
    // The first ad runs a few seconds long: the second one is still on at 14:00
    voiceOf('ad1').end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    service.checkSchedule(today(14, 0) - 10_000);
    service.checkSchedule(today(14, 0));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(voiceOf('ad2').fading).toBe(false);
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    // When the block's last item ends, the fixed-time item starts
    voiceOf('ad2').end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.item?.id).toBe('news'));
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
  });
});

describe('soft fixed times', () => {
  it('wait for the item on air, but fade it out once the limit has passed', async () => {
    const service = makeService(track('one', 400), track('two', 200), track('three', 200));
    service.setFixedTime('three', '14:00', 'soft');
    service.setAutomation(true);
    await service.playDeck('A');
    const at = today(14, 0);
    service.checkSchedule(at - 10_000);
    service.checkSchedule(at);
    service.checkSchedule(at + 60_000);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(voiceOf('one').fading).toBe(false);
    expect(service.getSnapshot().decks.B.status).toBe('ready');

    service.checkSchedule(at + 121_000);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    expect(service.getSnapshot().decks.B.item?.id).toBe('three');
    expect(voiceOf('one').fading).toBe(true);
  });

  it('wait as long as it takes when the limit is off', async () => {
    const service = makeService(track('one', 400), track('two', 200));
    service.updateBroadcast({ ...service.getSettings().broadcast, softMaxLate: 0 });
    service.setFixedTime('two', '14:00', 'soft');
    service.setAutomation(true);
    await service.playDeck('A');
    service.checkSchedule(today(14, 0));
    service.checkSchedule(today(14, 10));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(voiceOf('one').fading).toBe(false);
  });
});

describe('linked items', () => {
  it('start the next item by themselves, also without automation', async () => {
    const service = makeService(track('one'), track('two'), track('three'));
    service.setLinkNext('one', true);
    await service.playDeck('A');
    voiceOf('one').end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    // Not linked: nothing follows
    voiceOf('two').end();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('hand over at the start-next point (a jingle under the intro of the song)', async () => {
    const service = makeService(track('jingle'), track('song'));
    service.setCues(track('jingle'), { startNext: 4 }, 10);
    service.setLinkNext('jingle', true);
    await service.playDeck('A');
    voiceOf('jingle').seek(4);
    service.checkAutomation();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    expect(service.getSnapshot().decks.A.status).toBe('playing'); // the jingle plays out underneath
  });

  it('play the next item on the same player when no other player has it ready', async () => {
    const service = makeService(track('one'), track('two'));
    service.setDeckCount(2);
    service.ejectDeck('B');
    service.setAutoLoadNext(false);
    service.setLinkNext('one', true);
    await service.playDeck('A');
    voiceOf('one').end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('two'));
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
  });
});

describe('streams', () => {
  it('only takes http(s) addresses and a length', () => {
    const service = makeService();
    expect(service.addStream({ title: 'Bad', url: 'file:///etc/passwd', duration: 3600 })).toBeNull();
    expect(service.addStream({ title: 'No length', url: 'https://radio.example/live', duration: 0 })).toBeNull();
    const item = service.addStream({ title: 'Night', url: ' https://radio.example/live ', duration: 3600 });
    expect(item).toMatchObject({ kind: 'stream', streamUrl: 'https://radio.example/live', duration: 3600, silenceTimeout: 15 });
  });

  it('play live, end at their planned length and overlap the next item by the fade', async () => {
    const service = makeService();
    service.addStream({ title: 'Night', url: 'https://radio.example/live', duration: 3600, silenceTimeout: 20 });
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.kind).toBe('stream'));
    await service.playDeck('A');
    const voice = voices.find(v => v.url === 'stream:https://radio.example/live')!;
    expect(voice.options).toEqual({ live: true, silenceTimeout: 20 });
    expect(service.getSnapshot().decks.A.cues).toEqual({ cueOut: 3600, fadeOut: 2, startNext: 3598 });
  });

  it('survive a restart', () => {
    const service = makeService();
    service.addStream({ title: 'Night', url: 'https://radio.example/live', duration: 1800 });
    const reloaded = new PlayoutService();
    expect(reloaded.getSettings().playlist[0]).toMatchObject({ kind: 'stream', streamUrl: 'https://radio.example/live', duration: 1800 });
  });
});

describe('news files', () => {
  const newsService = (extra: Partial<{ maxAgeMinutes: number; download: { enabled: boolean; url: string; minute: number } }> = {}) => {
    const service = makeService(track('news', 120), track('song', 200));
    service.setCues(track('news'), { startNext: 118 }, 120);
    service.updateBroadcast({
      ...service.getSettings().broadcast,
      news: [{
        id: 'n1', name: 'News', path: '/m/news.mp3', maxAgeMinutes: 20,
        download: { enabled: false, url: '', minute: 58 },
        ...extra,
      }],
    });
    return service;
  };

  it('follows a replaced file: new length, and mix points keep their distance to the end', async () => {
    const service = newsService();
    const now = Date.now();
    broadcast.newsStat.mockResolvedValueOnce([{ path: '/m/news.mp3', mtimeMs: now - 60_000, size: 1000 }]);
    playout.describe.mockResolvedValueOnce([{ path: '/m/news.mp3', duration: 120 }]);
    await service.checkNews(now);
    broadcast.newsStat.mockResolvedValueOnce([{ path: '/m/news.mp3', mtimeMs: now, size: 2000 }]);
    playout.describe.mockResolvedValueOnce([{ path: '/m/news.mp3', duration: 150 }]);
    await service.checkNews(now + 10_000);
    const item = service.getSettings().playlist.find(p => p.id === 'news')!;
    expect(item.duration).toBe(150);
    expect(service.getCues(item).startNext).toBe(148);
    expect(service.getSnapshot().news[0].modifiedAt).toBe(now);
  });

  it('warns when the file is too old while it is about to play', async () => {
    const service = newsService();
    const now = Date.now();
    broadcast.newsStat.mockResolvedValue([{ path: '/m/news.mp3', mtimeMs: now - 30 * 60_000, size: 1000 }]);
    playout.describe.mockResolvedValue([{ path: '/m/news.mp3', duration: 120 }]);
    await service.checkNews(now);
    expect(service.getSnapshot().news[0]).toMatchObject({ stale: true, dueAt: now });
    // Fresh again
    broadcast.newsStat.mockResolvedValue([{ path: '/m/news.mp3', mtimeMs: now, size: 1100 }]);
    await service.checkNews(now + 1000);
    expect(service.getSnapshot().news[0].stale).toBe(false);
    broadcast.newsStat.mockReset();
    playout.describe.mockReset();
  });

  it('downloads the file once per hour from the set minute on', async () => {
    const service = newsService({ download: { enabled: true, url: 'https://news.example/latest.mp3', minute: 0 } });
    broadcast.newsStat.mockResolvedValue([{ path: '/m/news.mp3', mtimeMs: Date.now(), size: 1000 }]);
    await service.checkNews(Date.now());
    await vi.waitFor(() => expect(broadcast.newsDownload).toHaveBeenCalledWith('https://news.example/latest.mp3', '/m/news.mp3'));
    await vi.waitFor(() => expect(service.getSnapshot().news[0].lastDownload?.ok).toBe(true));
    await service.checkNews(Date.now());
    expect(broadcast.newsDownload).toHaveBeenCalledTimes(1);
    broadcast.newsStat.mockReset();
  });

  it('needs only an address: the app keeps the file itself', async () => {
    broadcast.newsDownload.mockClear();
    const service = newsService();
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, news: [{ ...b.news[0], path: '', download: { enabled: true, url: 'http://server/nieuws.mp3', minute: 0 } }] });
    await service.checkNews(Date.now());
    await vi.waitFor(() => expect(broadcast.newsDownload).toHaveBeenCalledWith('http://server/nieuws.mp3', '/data/news/n1.mp3'));
    expect(service.getSettings().broadcast.news[0].path).toBe('/data/news/n1.mp3');
  });

  it('downloads again at its minute after a download by hand, and keeps trying past the hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      broadcast.newsDownload.mockClear();
      broadcast.newsStat.mockResolvedValue([null]);
      const service = newsService({ download: { enabled: true, url: 'http://server/n.mp3', minute: 58 } });
      const at = (h: number, m: number, s = 0) => { const d = new Date(2026, 0, 5, h, m, s); vi.setSystemTime(d); return d.getTime(); };
      const check = async (now: number) => { await service.checkNews(now); await new Promise(r => setTimeout(r, 0)); return broadcast.newsDownload.mock.calls.length; };
      at(14, 10);
      await service.downloadNews('n1');
      expect(await check(at(14, 57))).toBe(1);
      broadcast.newsDownload.mockResolvedValueOnce({ ok: false, error: 'x' } as never).mockResolvedValueOnce({ ok: false, error: 'x' } as never);
      expect(await check(at(14, 58, 5))).toBe(2);
      expect(await check(at(14, 58, 15))).toBe(2);
      expect(await check(at(14, 59))).toBe(3);
      // The next hour began: still trying, until it works
      expect(await check(at(15, 0, 5))).toBe(4);
      expect(await check(at(15, 30))).toBe(4);
    } finally {
      vi.useRealTimers();
      broadcast.newsStat.mockReset();
    }
  });

  it('tries again when the server still has an old bulletin', async () => {
    broadcast.newsDownload.mockClear();
    const service = newsService({ download: { enabled: true, url: 'http://server/n.mp3', minute: 0 } });
    broadcast.newsDownload.mockResolvedValueOnce({ ok: true, bytes: 1, modifiedAt: Date.now() - 40 * 60_000 } as never);
    await service.downloadNews('n1');
    expect(service.getSnapshot().news[0].lastDownload).toMatchObject({ ok: true, old: true });
    broadcast.newsStat.mockResolvedValue([null]);
    await service.checkNews(Date.now() + 6 * 60_000);
    await vi.waitFor(() => expect(broadcast.newsDownload).toHaveBeenCalledTimes(2));
    broadcast.newsStat.mockReset();
  });

  it('plays every hour by itself, once, without piling up in the playlist', async () => {
    const service = makeService(track('song', 2000), track('after', 2000));
    const b = service.getSettings().broadcast;
    const set = (extra: object) => service.updateBroadcast({ ...b, news: [{ id: 'n1', name: 'News', path: '/m/hourly.mp3', maxAgeMinutes: 20, download: { enabled: false, url: '', minute: 58 }, play: { enabled: true, minute: 0, mode: 'hard' }, ...extra }] });
    set({});
    const hour = new Date();
    hour.setHours(hour.getHours() + 1, 0, 0, 0);
    const at = hour.getTime();
    const look = async (now: number, mtimeMs: number) => {
      broadcast.newsStat.mockResolvedValueOnce([{ path: '/m/hourly.mp3', mtimeMs, size: 10 }]);
      playout.describe.mockResolvedValueOnce([]);
      await service.checkNews(now);
    };
    const inserted = () => service.getSettings().playlist.filter(p => p.hourly);
    await look(at - 30_000, at - 120_000);
    service.checkHourlyNews(at - 10_000);
    expect(inserted()).toEqual([]); // automation is off
    service.setAutomation(true);
    service.checkHourlyNews(at - 30_000);
    expect(inserted()).toEqual([]);
    service.checkHourlyNews(at - 19_000);
    service.checkHourlyNews(at - 18_000);
    expect(inserted()).toMatchObject([{ path: '/m/hourly.mp3', fixedMode: 'hard', title: 'News' }]);
    const first = inserted()[0].id;
    service.removeFromPlaylist(first);
    service.undoPlaylist();
    // An hour later: the one that played makes room
    const playing = service.getSettings().playlist.map(p => (p.hourly ? { ...p, played: true } : p));
    (service as unknown as { commit: (c: object) => void }).commit({ playlist: playing });
    await look(at + 3600_000 - 30_000, at + 3600_000 - 60_000);
    service.checkHourlyNews(at + 3600_000 - 15_000);
    expect(inserted()).toHaveLength(1);
    expect(inserted()[0].id).not.toBe(first);
    // Too old, and set to be left out
    set({ skipWhenOld: true });
    service.checkHourlyNews(at + 2 * 3600_000 - 15_000);
    expect(inserted()).toHaveLength(1);
  });

  it('leaves out a fixed-time news item that is too old, when set to', async () => {
    const service = newsService();
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, news: [{ ...b.news[0], skipWhenOld: true }] });
    const at = new Date();
    at.setHours(14, 0, 0, 0);
    broadcast.newsStat.mockResolvedValueOnce([{ path: '/m/news.mp3', mtimeMs: at.getTime() - 3600_000, size: 10 }]);
    playout.describe.mockResolvedValueOnce([]);
    await service.checkNews(at.getTime());
    service.setAutomation(true);
    service.setFixedTime('news', '14:00', 'hard');
    service.checkSchedule(at.getTime() - 10_000);
    expect(service.getSettings().playlist.find(p => p.id === 'news')?.played).toBe(true);
    // The song was already waiting in player B; the news no longer is in A
    expect(service.getSnapshot().decks.A.item?.id).not.toBe('news');
    expect(service.getSnapshot().decks.B.item?.id).toBe('song');
  });

  it('sends the login along', async () => {
    broadcast.newsDownload.mockClear();
    const service = newsService();
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, news: [{ ...b.news[0], download: { enabled: true, url: 'http://server/n.mp3', minute: 0, user: 'studio', password: 'pw' } }] });
    await service.downloadNews('n1');
    expect(broadcast.newsDownload).toHaveBeenCalledWith('http://server/n.mp3', '/m/news.mp3', { user: 'studio', password: 'pw' });
  });
});

describe('planned hours', () => {
  const hourAt = () => {
    const hour = new Date();
    hour.setHours(hour.getHours() + 1, 0, 0, 0);
    return hour.getTime();
  };
  const clock = (at: number) => new Date(at).toTimeString().slice(0, 8);
  /** An old hour with a song on air and some left, an item added by hand, and the next hour. */
  const twoHours = (next: object = {}) => {
    const at = hourAt();
    const service = new PlayoutService();
    service.addPlanned([track('old1', 200), track('old2', 200), track('old3', 200)], at - 3600_000);
    service.addToPlaylist([track('mine', 200)]);
    service.addPlanned([{ ...track('new1', 200), fixedTime: clock(at), fixedMode: 'hard', ...next }, track('new2', 200)], at);
    return { service, at };
  };
  const ids = (service: InstanceType<typeof PlayoutService>) => service.getSettings().playlist.map(p => p.id);
  afterEach(() => vi.useRealTimers());

  it('drop what is left of the hour before when the next one starts, but not items added by hand', async () => {
    const { service, at } = twoHours();
    service.setAutomation(true);
    await service.playDeck('A');
    service.checkSchedule(at - 10_000);
    vi.useFakeTimers({ now: at, toFake: ['Date'] });
    service.checkSchedule(at);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.item?.id).toBe('new1'));
    await vi.waitFor(() => expect(ids(service)).not.toContain('old2'));
    expect(ids(service)).toEqual(['old1', 'new1', 'mine', 'new2']);
    expect(voiceOf('old1').fading).toBe(true);
    voiceOf('old1').finishFade();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('mine'));
  });

  it('drop it through one player too', async () => {
    const { service, at } = twoHours();
    service.setAutomationDeck('A');
    service.setAutomation(true);
    await service.playDeck('A');
    service.checkSchedule(at - 10_000);
    await vi.waitFor(() => expect(voiceOf('new1')).toBeTruthy());
    vi.useFakeTimers({ now: at, toFake: ['Date'] });
    service.checkSchedule(at);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('new1'));
    expect(ids(service)).toEqual(['old1', 'new1', 'mine', 'new2']);
  });

  it('keep everything when the next hour is started early by hand, or without automation', async () => {
    const { service, at } = twoHours();
    service.setAutomation(true);
    vi.useFakeTimers({ now: at - 30 * 60_000, toFake: ['Date'] });
    service.loadItemIntoDeck('B', 'new1');
    await service.playDeck('B');
    expect(ids(service)).toHaveLength(6);
    const other = twoHours();
    vi.setSystemTime(at);
    other.service.loadItemIntoDeck('B', 'new1');
    await other.service.playDeck('B');
    expect(ids(other.service)).toHaveLength(6);
  });

  it('follow the hourly news instead of cutting it off', async () => {
    const { service, at } = twoHours();
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, news: [{ id: 'n1', name: 'News', path: '/m/hourly.mp3', maxAgeMinutes: 20, download: { enabled: false, url: '', minute: 58 }, play: { enabled: true, minute: 0, mode: 'hard' } }] });
    broadcast.newsStat.mockResolvedValueOnce([{ path: '/m/hourly.mp3', mtimeMs: at - 60_000, size: 10 }]);
    playout.describe.mockResolvedValueOnce([]);
    await service.checkNews(at - 30_000);
    service.setAutomation(true);
    await service.playDeck('A');
    service.checkHourlyNews(at - 19_000);
    const list = service.getSettings().playlist;
    const news = list.find(p => p.hourly)!;
    expect(list.find(p => p.id === 'new1')!.fixedTime).toBeUndefined();
    expect(list.indexOf(news)).toBe(list.findIndex(p => p.id === 'new1') - 1);
    service.checkSchedule(at - 10_000);
    vi.useFakeTimers({ now: at, toFake: ['Date'] });
    service.checkSchedule(at);
    await vi.waitFor(() => expect(voiceOf('hourly')?.playing).toBe(true));
    expect(ids(service)).toEqual(['old1', news.id, 'mine', 'new1', 'new2']);
  });

  it('forget a start time that has passed, but not one set by hand', () => {
    const { service, at } = twoHours();
    service.setFixedTime('old2', '03:33', 'hard');
    service.clearPassedPlanTimes(at + 60_000);
    expect(service.getSettings().playlist.find(p => p.id === 'new1')!.fixedTime).toBeTruthy();
    service.clearPassedPlanTimes(at + 20 * 60_000);
    expect(service.getSettings().playlist.find(p => p.id === 'new1')!.fixedTime).toBeUndefined();
    expect(service.getSettings().playlist.find(p => p.id === 'old2')!.fixedTime).toBe('03:33');
  });

  it('are still known as planned after a restart', () => {
    const { service, at } = twoHours();
    expect(new PlayoutService().getSettings().playlist.find(p => p.id === 'new2')!.planAt).toBe(at);
    expect(service.hasUpcoming()).toBe(true);
  });

  it.each([[true, 1], [false, 2]])('come on air by themselves, hour after hour (one player: %s)', async single => {
    localStorage.removeItem('planner-loaded');
    const at = hourAt();
    const block = (start: number, name: string) => ({
      start, until: start + 3600_000, mode: 'hard', formatId: 'f', formatName: 'F', skipped: [],
      items: [1, 2, 3].map((n, i) => ({
        at: start + i * 200_000, length: 200, lineId: 'l', lineNumber: 1,
        item: { ...track(`${name}${n}`, 200), ...(i ? {} : { fixedTime: clock(start), fixedMode: 'hard' }) },
      })),
    });
    const blocks = [block(at, 'a'), block(at + 3600_000, 'b')];
    const planner = {
      getState: () => ({ ready: true, planner: { play: true, autoPlan: false } }),
      loadDay: async (date: string) => ({ blocks: blocks.filter(b => dateKey(b.start) === date) }),
    };
    vi.useFakeTimers({ now: at - 40 * 60_000, toFake: ['Date'] });
    const service = new PlayoutService();
    const runner = new PlanRunner(planner as never, service);
    const titles = () => service.getSettings().playlist.map(p => p.title);
    if (single) service.setAutomationDeck('A');
    service.addToPlaylist([track('mine', 200)]);
    service.setAutomation(true);
    await service.playDeck('A');
    await runner.tick(at - 40 * 60_000);
    expect(titles()).toHaveLength(1);
    await runner.tick(at - 29 * 60_000);
    await runner.tick(at - 28 * 60_000);
    expect(titles()).toHaveLength(4);
    const goOn = async (start: number) => {
      vi.setSystemTime(start - 10_000);
      service.checkSchedule(start - 10_000);
      vi.setSystemTime(start);
      service.checkSchedule(start);
    };
    const onAir = () => (['A', 'B'] as const).filter(id => service.getSnapshot().decks[id].status === 'playing').map(id => service.getSnapshot().decks[id].item!);
    const first = service.getSettings().playlist[1];
    await goOn(at);
    await vi.waitFor(() => expect(onAir().map(item => item.id)).toContain(first.id));
    // What was on air before has faded out
    voices.filter(voice => voice.fading).forEach(voice => voice.finishFade());
    vi.setSystemTime(at + 31 * 60_000);
    await runner.tick(at + 31 * 60_000);
    const second = service.getSettings().playlist.find(p => p.planAt === at + 3600_000)!;
    await goOn(at + 3600_000);
    await vi.waitFor(() => expect(onAir().map(item => item.id)).toContain(second.id));
    // What the first hour had left is gone; the second hour is complete
    await vi.waitFor(() => expect(service.getSettings().playlist.filter(p => p.planAt === at && !p.played && p.id !== first.id)).toEqual([]));
    expect(service.getSettings().playlist.filter(p => p.planAt === at + 3600_000)).toHaveLength(3);
  });
});
