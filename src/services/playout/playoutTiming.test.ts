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
};
vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: { broadcast, playout } });

const { PlayoutService } = await import('./playoutService');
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

  it('sends the login along', async () => {
    broadcast.newsDownload.mockClear();
    const service = newsService();
    const b = service.getSettings().broadcast;
    service.updateBroadcast({ ...b, news: [{ ...b.news[0], download: { enabled: true, url: 'http://server/n.mp3', minute: 0, user: 'studio', password: 'pw' } }] });
    await service.downloadNews('n1');
    expect(broadcast.newsDownload).toHaveBeenCalledWith('http://server/n.mp3', '/m/news.mp3', { user: 'studio', password: 'pw' });
  });
});
