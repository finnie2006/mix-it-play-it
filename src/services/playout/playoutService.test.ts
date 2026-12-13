import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the audio engine: tracks play/stop without real audio
const voices: FakeVoice[] = [];
class FakeVoice {
  playing = false;
  position = 0;
  duration = 180;
  loop = false;
  url: string | null = null;
  cues: Record<string, number> = {};
  constructor(public events: { onEnded: () => void }) { voices.push(this); }
  get loaded() { return this.url !== null; }
  load(url: string | null, cues = {}) { this.url = url; this.cues = cues; this.playing = false; this.position = 0; }
  setCues(cues: Record<string, number>) { this.cues = cues; }
  async play(fromStart = false) { if (fromStart) this.position = 0; this.playing = true; this.position ||= 0.1; }
  async pause() { this.playing = false; }
  async stop() { this.playing = false; this.position = 0; }
  fadeOut() { return new Promise<void>(resolve => { this.finishFade = () => { this.playing = false; this.position = 0; resolve(); }; }); }
  finishFade: () => void = () => {};
  seek(s: number) { this.position = s; }
  trim = 0;
  setTrim(db: number) { this.trim = db; }
  duck = 0;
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

const { PlayoutService } = await import('./playoutService');

const tracks = (...names: string[]) => names.map(name => ({ id: name, title: name, path: `/m/${name}.mp3` }));

const makeService = () => {
  const service = new PlayoutService();
  service.updateDeckSettings('A', { faderStart: { enabled: true, channel: 9 } });
  service.updateDeckSettings('B', { faderStart: { enabled: true, channel: 11 } });
  service.updateCartwallSettings({ faderStart: { enabled: true, channel: 13 } });
  service.addToPlaylist(tracks('one', 'two', 'three'));
  return service;
};

const openFader = (service: InstanceType<typeof PlayoutService>, channel: number) => {
  service.processFaderUpdate(channel, 0);
  service.processFaderUpdate(channel, 75);
};

beforeEach(() => { voices.length = 0; });

describe('PlayoutService', () => {
  it('loads A and B from the top of the playlist', () => {
    const { decks } = makeService().getSnapshot();
    expect(decks.A.item?.id).toBe('one');
    expect(decks.B.item?.id).toBe('two');
    expect(decks.A.status).toBe('ready');
  });

  it('starts a player when its fader opens and stops it when it closes, then loads the next item', async () => {
    const service = makeService();
    openFader(service, 9);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    expect(service.getSnapshot().decks.B.status).toBe('ready');

    service.processFaderUpdate(9, 0);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('three'));
    const snapshot = service.getSnapshot();
    expect(snapshot.settings.playlist.find(i => i.id === 'one')?.played).toBe(true);
    expect(snapshot.decks.A.status).toBe('ready');
  });

  it('does not start on the first reading after connecting', () => {
    const service = makeService();
    service.processFaderUpdate(9, 80);
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('shows a fader that was already open at the first reading as open', () => {
    const service = makeService();
    const listener = vi.fn();
    service.subscribe(listener);
    service.processFaderUpdate(9, 80);
    expect(listener).toHaveBeenCalled();
    expect(service.getSnapshot().decks.A.faderOpen).toBe(true);
  });

  it('does not start again after a reconnect with the fader still open', () => {
    const service = makeService();
    service.processFaderUpdate(9, 0);
    service.resetFaderReadings();
    service.processFaderUpdate(9, 80);
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('pauses instead of stopping when configured', async () => {
    const service = makeService();
    service.updateDeckSettings('A', { faderStart: { onFaderDown: 'pause' } });
    openFader(service, 9);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    service.processFaderUpdate(9, 0);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('paused'));
    expect(service.getSnapshot().decks.A.item?.id).toBe('one');
  });

  it('loads the next item when a song ends by itself', async () => {
    const service = makeService();
    await service.playDeck('B');
    voices.find(v => v.url === 'media:/m/two.mp3')!.end();
    expect(service.getSnapshot().decks.B.item?.id).toBe('three');
  });

  it('stopping a cued item that never played keeps it loaded', async () => {
    const service = makeService();
    await service.stopDeck('A');
    expect(service.getSnapshot().decks.A.item?.id).toBe('one');
  });

  it('refuses to load into a playing player', async () => {
    const service = makeService();
    await service.playDeck('A');
    expect(service.loadItemIntoDeck('A', 'three')).toBe(false);
    expect(service.loadItemIntoDeck('B', 'three')).toBe(true);
  });

  it('stops all carts when the cartwall fader closes', async () => {
    const service = makeService();
    const [first, second] = service.getSettings().cartwall.carts;
    service.assignCart(first.id, tracks('jingle')[0]);
    service.assignCart(second.id, tracks('bed')[0]);
    await service.triggerCart(first.id);
    await service.triggerCart(second.id);
    expect(service.getSnapshot().carts.filter(c => c.playing)).toHaveLength(2);

    service.processFaderUpdate(13, 60);
    service.processFaderUpdate(13, 0);
    await vi.waitFor(() => expect(service.getSnapshot().carts.filter(c => c.playing)).toHaveLength(0));
  });

  it('pressing a playing cart stops it', async () => {
    const service = makeService();
    const [cart] = service.getSettings().cartwall.carts;
    service.assignCart(cart.id, tracks('jingle')[0]);
    await service.triggerCart(cart.id);
    await service.triggerCart(cart.id);
    expect(service.getSnapshot().carts[0].playing).toBe(false);
  });

  it('stores mix points per file and applies them to a loaded player', async () => {
    const service = makeService();
    await service.playDeck('A');
    await service.stopDeck('A'); // A now holds "three"
    const item = service.getSnapshot().decks.B.item!;
    await service.playDeck('B');
    service.setCues(item, { cueIn: 2, cueOut: 170, fadeOut: 3, introEnd: 1 }, 180);
    expect(service.getCues(item)).toEqual({ cueIn: 2, cueOut: 170, fadeOut: 3 });
    expect(voices.find(v => v.url === 'media:/m/two.mp3')!.cues).toEqual({ cueIn: 2, cueOut: 170, fadeOut: 3 });
    // The same file elsewhere shares the mix points
    expect(service.getCues({ id: 'other', path: '/m/two.mp3' }).cueIn).toBe(2);
    expect(service.getSnapshot().decks.B.end).toBe(170);
  });

  it('inserts "play next" right after the loaded items', () => {
    const service = makeService();
    service.addToPlaylist(tracks('four'));
    expect(service.nextInsertIndex()).toBe(2);
  });

  it('feeds a third player when three players are on', () => {
    const service = makeService();
    expect(service.getSnapshot().deckIds).toEqual(['A', 'B']);
    service.setDeckCount(3);
    const { decks, deckIds } = service.getSnapshot();
    expect(deckIds).toEqual(['A', 'B', 'C']);
    expect(decks.C.item?.id).toBe('three');
  });

  it('will not switch player C off while it plays, and frees its item when it does', async () => {
    const service = makeService();
    service.setDeckCount(3);
    await service.playDeck('C');
    expect(() => service.setDeckCount(2)).toThrow(/Player C/);
    await service.pauseDeck('C');
    service.setDeckCount(2);
    expect(service.getSettings().deckItems.C).toBeNull();
    expect(service.getSnapshot().deckIds).toEqual(['A', 'B']);
  });

  it('start next starts the next ready player and fades out the one on air', async () => {
    const service = makeService();
    await service.playDeck('A');
    expect(service.nextDeck()).toBe('B');
    const result = await service.startNext();
    expect(result).toEqual({ ok: true, deck: 'B' });
    const { decks } = service.getSnapshot();
    expect(decks.B.status).toBe('playing');
    expect(decks.A.fading).toBe(true);
  });

  it('start next refuses when no player is ready', async () => {
    const service = makeService();
    await service.playDeck('A');
    service.processFaderUpdate(11, 0); // player B's fader is down
    expect(service.nextDeck()).toBeNull();
    expect(await service.startNext()).toMatchObject({ ok: false });
    expect(service.getSnapshot().decks.A.fading).toBe(false);
  });

  it('a player that is not in use cannot be loaded', () => {
    const service = makeService();
    expect(service.loadItemIntoDeck('C', 'three')).toBe(false);
  });

  it('pre-listens a transition: outgoing before start next, then the incoming track', async () => {
    const service = makeService();
    const [out, inc] = tracks('out', 'in');
    await service.previewTransition(out, { startNext: 30, cueOut: 40 }, inc, { cueIn: 1 }, 0);
    const outVoice = voices.find(v => v.url === 'media:/m/out.mp3')!;
    expect(outVoice.position).toBe(30);
    expect(outVoice.cues).toEqual({ startNext: 30, cueOut: 40 });
    await vi.waitFor(() => expect(service.getSnapshot().preview.next?.playing).toBe(true));
    await service.previewStop();
    expect(service.getSnapshot().preview.next).toBeNull();
    expect(service.getSnapshot().anyPlaying).toBe(false);
  });

  it('automation starts the next player at start next', async () => {
    const service = makeService();
    service.setAutomation(true);
    service.setCues(service.getSnapshot().decks.A.item!, { startNext: 30 }, 180);
    await service.playDeck('A');
    const a = voices.find(v => v.url === 'media:/m/one.mp3')!;
    a.position = 29;
    service.checkAutomation();
    expect(service.getSnapshot().decks.B.status).toBe('ready');
    a.position = 30;
    service.checkAutomation();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    // Only once per item
    expect(service.getSnapshot().decks.A.status).toBe('playing');
  });

  it('automation without start next hands over when the item ends', async () => {
    const service = makeService();
    service.setAutomation(true);
    await service.playDeck('A');
    voices.find(v => v.url === 'media:/m/one.mp3')!.end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.B.status).toBe('playing'));
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
  });

  it('a player stopped by hand does not start the next one, even in automation', async () => {
    const service = makeService();
    service.setAutomation(true);
    await service.playDeck('A');
    await service.stopDeck('A');
    expect(service.getSnapshot().decks.B.status).toBe('ready');
  });

  it('automation skips a closed player and keeps going on the open one', async () => {
    const service = makeService();
    service.processFaderUpdate(9, 80);
    service.processFaderUpdate(11, 0); // player B closed
    service.setAutomation(true);
    // B keeps what was loaded in it
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
    service.setCues(service.getSnapshot().decks.A.item!, { startNext: 30 }, 180);
    await service.playDeck('A');
    const a = voices.find(v => v.url === 'media:/m/one.mp3')!;
    a.position = 30;
    service.checkAutomation();
    expect(service.getSnapshot().decks.B.status).toBe('ready');
    // At the end A takes the next item itself; B still has its item
    a.end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
  });

  it('closing the fader or pressing STOP keeps a waiting item in the player, also in automation', async () => {
    const service = makeService();
    service.setAutomation(true);
    service.processFaderUpdate(11, 80);
    service.processFaderUpdate(11, 0);
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
    service.processMuteUpdate(11, false);
    service.processMuteUpdate(11, true);
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
    await service.stopDeck('B');
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
  });

  it('automation does not start a muted player, and an empty one is loaded once it opens', async () => {
    const service = makeService();
    service.processFaderUpdate(9, 80);
    service.processFaderUpdate(11, 80);
    service.processMuteUpdate(11, false);
    service.ejectDeck('B');
    service.processMuteUpdate(11, true); // STOP: B closed
    service.setAutomation(true);
    await service.playDeck('A');
    expect(service.getSnapshot().decks.B.faderOpen).toBe(false);
    expect(service.getSnapshot().decks.B.item).toBeNull();
    service.processMuteUpdate(11, false); // B open again
    expect(service.getSnapshot().decks.B.item?.id).toBe('two');
  });

  it('the mute button starts and stops a player (START/STOP in Mixing Station)', async () => {
    const service = makeService();
    service.processFaderUpdate(9, 80);
    service.processMuteUpdate(9, true); // first reading: nothing happens
    expect(service.getSnapshot().decks.A.status).toBe('ready');
    service.processMuteUpdate(9, false);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    service.processMuteUpdate(9, true);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('three'));
  });

  it('the mute button does not start a player with its fader closed, nor the fader a muted one', async () => {
    const service = makeService();
    service.processFaderUpdate(9, 0);
    service.processMuteUpdate(9, true);
    service.processMuteUpdate(9, false);
    expect(service.getSnapshot().decks.A.status).toBe('ready');
    service.processMuteUpdate(9, true);
    service.processFaderUpdate(9, 80);
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('ignores the mute button when that is switched off', async () => {
    const service = makeService();
    service.updateDeckSettings('A', { faderStart: { listenToMute: false } });
    service.processFaderUpdate(9, 80);
    service.processMuteUpdate(9, true);
    service.processMuteUpdate(9, false);
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('without automation nothing starts by itself', async () => {
    const service = makeService();
    service.setCues(service.getSnapshot().decks.A.item!, { startNext: 30 }, 180);
    await service.playDeck('A');
    voices.find(v => v.url === 'media:/m/one.mp3')!.position = 31;
    service.checkAutomation();
    voices.find(v => v.url === 'media:/m/one.mp3')!.end();
    expect(service.getSnapshot().decks.B.status).toBe('ready');
  });

  it('automation through one player preloads the next item and overlaps at start next', async () => {
    const service = makeService();
    service.setAutomationDeck('A');
    service.setAutomation(true);
    // B gives its waiting item back: the playlist runs in order through A
    expect(service.getSnapshot().decks.B.item).toBeNull();
    await vi.waitFor(() => expect(voices.some(v => v.url === 'media:/m/two.mp3')).toBe(true));
    expect(service.getSnapshot().decks.A.next?.id).toBe('two');

    service.setCues(service.getSnapshot().decks.A.item!, { startNext: 30 }, 180);
    await service.playDeck('A');
    const one = voices.find(v => v.url === 'media:/m/one.mp3')!;
    one.position = 30;
    service.checkAutomation();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('two'));
    const snapshot = service.getSnapshot();
    expect(snapshot.decks.A.status).toBe('playing');
    expect(snapshot.settings.playlist.find(i => i.id === 'one')?.played).toBe(true);
    // The outgoing item plays out underneath; B is left alone
    expect(one.playing).toBe(true);
    expect(snapshot.decks.B.status).toBe('empty');
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.next?.id).toBe('three'));

    // When the tail ends, the player keeps playing the new item
    one.end();
    expect(service.getSnapshot().decks.A.item?.id).toBe('two');
    expect(service.getSnapshot().decks.A.status).toBe('playing');
  });

  it('automation through one player without start next continues when the item ends', async () => {
    const service = makeService();
    service.setAutomationDeck('A');
    service.setAutomation(true);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.next?.id).toBe('two'));
    await service.playDeck('A');
    voices.find(v => v.url === 'media:/m/one.mp3')!.end();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.status).toBe('playing'));
    expect(service.getSnapshot().decks.A.item?.id).toBe('two');
  });

  it('stopping the automation player also silences the outgoing item', async () => {
    const service = makeService();
    service.setAutomationDeck('A');
    service.setAutomation(true);
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.next?.id).toBe('two'));
    service.setCues(service.getSnapshot().decks.A.item!, { startNext: 30 }, 180);
    await service.playDeck('A');
    const one = voices.find(v => v.url === 'media:/m/one.mp3')!;
    one.position = 30;
    service.checkAutomation();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('two'));
    await service.stopDeck('A');
    expect(one.playing).toBe(false);
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
    expect(service.getSnapshot().decks.A.status).toBe('ready');
  });

  it('the Fade button fades out, then stops like Stop', async () => {
    const service = makeService();
    await service.playDeck('A');
    const one = voices.find(v => v.url === 'media:/m/one.mp3')!;
    void service.fadeOutDeck('A');
    expect(service.getSnapshot().decks.A.fading).toBe(true);
    expect(service.getSnapshot().decks.A.status).toBe('playing');
    one.finishFade();
    await vi.waitFor(() => expect(service.getSnapshot().decks.A.item?.id).toBe('three'));
    expect(service.getSnapshot().settings.playlist.find(i => i.id === 'one')?.played).toBe(true);
    expect(service.getSnapshot().decks.A.fading).toBe(false);
  });

  it('pressing Fade again during the fade stops straight away', async () => {
    const service = makeService();
    await service.playDeck('A');
    void service.fadeOutDeck('A');
    await service.fadeOutDeck('A');
    expect(service.getSnapshot().decks.A.item?.id).toBe('three');
  });

  it('remembers the playlist and loaded items across restarts', () => {
    makeService();
    const restored = new PlayoutService();
    expect(restored.getSnapshot().decks.A.item?.id).toBe('one');
    expect(restored.getSettings().decks.B.faderStart.channel).toBe(11);
  });
});
