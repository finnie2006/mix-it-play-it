import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Events = { onEnded: () => void; onError: (message: string, wasPlaying?: boolean) => void };
const voices: FakeVoice[] = [];
const audio = { connected: true, lost: new Set<string>() };
class FakeVoice {
  playing = false;
  position = 0;
  duration = 180;
  loop = false;
  url: string | null = null;
  deviceId = 'xr18';
  outputRunning = true;
  isLive = false;
  disposed = false;
  constructor(public events: Events) { voices.push(this); }
  load(url: string | null) { this.url = url; this.playing = false; this.position = 0; }
  setCues() {}
  async play() { this.playing = true; this.position ||= 0.1; }
  async pause() { this.playing = false; }
  async stop() { this.playing = false; this.position = 0; }
  async fadeOut() { this.playing = false; }
  seek(s: number) { this.position = s; }
  setTrim() {}
  setDuck() {}
  levels() { return [0, 0]; }
  dispose() { this.playing = false; this.disposed = true; this.url = null; }
  fail() { const was = this.playing; this.playing = false; this.events.onError('File not found or format not supported', was); }
}

vi.mock('./audioEngine', () => ({
  createVoice: async (_output: unknown, events: Events) => {
    if (!audio.connected) throw new Error('This audio output is not connected');
    return new FakeVoice(events);
  },
  trackUrl: (track: { path?: string }) => (track.path ? `media:${track.path}` : null),
  probeDuration: async () => undefined,
  outputs: {
    refresh: async () => { const lost = audio.lost; audio.lost = new Set(); return lost; },
    isAvailable: () => audio.connected,
  },
}));

const { PlayoutService } = await import('./playoutService');
const tracks = (...names: string[]) => names.map(name => ({ id: name, title: name, path: `/m/${name}.mp3` }));
const voiceOf = (name: string) => voices.find(v => v.url === `media:/m/${name}.mp3`)!;
const ids = (service: InstanceType<typeof PlayoutService>) => service.getSettings().playlist.map(p => p.id);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const makeService = async (...names: string[]) => {
  // Creating voices needs an AudioContext to exist; the engine itself is replaced above
  const service = new PlayoutService();
  service.addToPlaylist(tracks(...names));
  await settle();
  return service;
};

beforeEach(() => {
  voices.length = 0;
  audio.connected = true;
  audio.lost = new Set();
  vi.stubGlobal('AudioContext', class {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('a file that fails while it plays', () => {
  it('automation goes on with the next item', async () => {
    const service = await makeService('one', 'two', 'three');
    service.setAutomation(true);
    await service.playDeck('A');
    voiceOf('one').fail();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    expect(service.getSettings().playlist[0].played).toBe(true);
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
  });

  it('automation through one player goes on too', async () => {
    const service = await makeService('one', 'two');
    service.setAutomationDeck('A');
    service.setAutomation(true);
    await settle();
    await service.playDeck('A');
    voiceOf('one').fail();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('two'));
    expect(service.getSnapshot().decks.A.status).toBe('playing');
  });

  it('without automation it only shows the error', async () => {
    const service = await makeService('one', 'two');
    await service.playDeck('A');
    voiceOf('one').fail();
    await settle();
    expect(service.getSnapshot().decks.A.status).toBe('error');
    expect(service.getSnapshot().decks.B.status).toBe('ready');
  });

  it('a file that only fails to load starts nothing', async () => {
    const service = await makeService('one', 'two');
    service.setAutomation(true);
    voiceOf('one').fail();
    await settle();
    expect(service.getSnapshot().anyPlaying).toBe(false);
  });

  it('automation skips a file that no longer moves on, but not one whose output stands still', async () => {
    const service = await makeService('one', 'two');
    service.setAutomation(true);
    await service.playDeck('A');
    const voice = voiceOf('one');
    voice.outputRunning = false;
    service.checkStalled(0);
    service.checkStalled(20_000);
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    voice.outputRunning = true;
    service.checkStalled(20_000);
    voice.position = 5;
    service.checkStalled(25_000);
    service.checkStalled(30_000);
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    service.checkStalled(31_000);
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
  });
});

describe('an audio output that goes away', () => {
  const unplug = async (service: InstanceType<typeof PlayoutService>) => {
    audio.connected = false;
    audio.lost = new Set(['xr18']);
    await service.checkOutputs();
  };

  it('carries on where the item would be once the output is back', async () => {
    const service = await makeService('one', 'two');
    service.setAutomation(true);
    await service.playDeck('A');
    voiceOf('one').position = 42;
    await unplug(service);
    expect(service.getSnapshot().decks.A.status).toBe('error');
    expect(service.getSnapshot().outputsLost).toEqual(['A', 'B']);

    audio.connected = true;
    await service.checkOutputs();
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    expect(voiceOf('one').position).toBeGreaterThanOrEqual(42);
    expect(service.getSnapshot().decks.B.status).toBe('ready');
    expect(service.getSnapshot().outputsLost).toEqual([]);
  });

  it('dead-air protection does not use up the playlist meanwhile', async () => {
    const service = await makeService('one', 'two', 'three');
    service.setAutomation(true);
    await service.playDeck('A');
    await unplug(service);
    const t = Date.now();
    for (let s = 0; s <= 60; s += 5) {
      service.checkDeadAir(t + s * 1000);
      await settle();
    }
    expect(service.getSettings().playlist.some(p => p.played)).toBe(false);
    expect(service.getSnapshot().decks.A.item?.id).toBe('one');
  });

  it('does not start again what was stopped meanwhile', async () => {
    const service = await makeService('one', 'two');
    await service.playDeck('A');
    await unplug(service);
    await service.stopDeck('A');
    audio.connected = true;
    await service.checkOutputs();
    expect(service.getSnapshot().anyPlaying).toBe(false);
  });

  it('an output that was missing at the start is used as soon as it is there', async () => {
    audio.connected = false;
    const service = await makeService('one');
    expect(service.getSnapshot().decks.A.status).toBe('error');
    audio.connected = true;
    await service.checkOutputs();
    expect(service.getSnapshot().decks.A.status).toBe('ready');
    expect(service.getSnapshot().anyPlaying).toBe(false);
  });
});

describe('playlist undo', () => {
  it('brings back a cleared playlist in order, and keeps what was added since', async () => {
    const service = await makeService('one', 'two', 'three', 'four');
    await service.playDeck('A');
    service.clearPlaylist();
    expect(ids(service)).toEqual(['one']);
    service.addToPlaylist(tracks('new'));
    service.undoPlaylist();
    expect(ids(service)).toEqual(['one', 'two', 'three', 'four', 'new']);
    expect(service.getSnapshot().canUndoPlaylist).toBe(false);
  });

  it('undoes a remove and a move, last one first', async () => {
    const service = await makeService('one', 'two', 'three', 'four');
    service.movePlaylistItem(3, 0);
    service.removeFromPlaylist('three');
    expect(ids(service)).toEqual(['four', 'one', 'two']);
    service.undoPlaylist();
    expect(ids(service)).toEqual(['four', 'one', 'two', 'three']);
    service.undoPlaylist();
    expect(ids(service)).toEqual(['one', 'two', 'three', 'four']);
  });

  it('brings back cleared played items as played', async () => {
    const service = await makeService('one', 'two', 'three');
    service.setPlayed('three', true);
    service.clearPlayed();
    expect(ids(service)).toEqual(['one', 'two']);
    service.undoPlaylist();
    expect(service.getSettings().playlist[2]).toMatchObject({ id: 'three', played: true });
  });
});
