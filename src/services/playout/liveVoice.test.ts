import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the browser's audio element: play() resolves once "the stream answers"
class FakeAudio extends EventTarget {
  static all: FakeAudio[] = [];
  paused = true;
  ended = false;
  loop = false;
  preload = 'auto';
  crossOrigin: string | null = null;
  currentTime = 0;
  duration = Number.POSITIVE_INFINITY;
  src = '';
  /** What the next play() does: 'answer' (starts), 'hang' (never starts), 'fail' (refused). */
  next: 'answer' | 'hang' | 'fail' = 'answer';
  private pending: { resolve: () => void; reject: (e: unknown) => void } | null = null;
  constructor() { super(); FakeAudio.all.push(this); }
  load() {
    // A new source aborts a play() that was still waiting
    this.pending?.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    this.pending = null;
    this.paused = true;
    this.currentTime = 0;
  }
  removeAttribute() { this.src = ''; }
  play() {
    if (this.next === 'fail') return Promise.reject(new Error('refused'));
    return new Promise<void>((resolve, reject) => {
      this.pending = { resolve, reject };
      if (this.next === 'answer') this.answer();
    });
  }
  answer() { this.paused = false; this.pending?.resolve(); this.pending = null; }
  pause() { this.paused = true; }
  drop() { this.paused = true; this.dispatchEvent(new Event('error')); }
}

/** Level the fake meters report (0..1). */
let level = 0.5;
const node = () => ({
  connect: () => {}, disconnect: () => {}, channelCount: 2, channelCountMode: '', channelInterpretation: '',
  gain: { value: 1, cancelScheduledValues: () => {}, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} },
  fftSize: 1024,
  getFloatTimeDomainData: (buffer: Float32Array) => buffer.fill(level),
});
class FakeContext {
  state = 'running';
  currentTime = 0;
  destination = { channelCount: 2, maxChannelCount: 2 };
  createMediaElementSource = node;
  createGain = node;
  createChannelSplitter = node;
  createChannelMerger = node;
  createAnalyser = node;
  resume = async () => {};
}
vi.stubGlobal('Audio', FakeAudio);
vi.stubGlobal('AudioContext', FakeContext);
vi.stubGlobal('window', {});

const { Voice } = await import('./audioEngine');

const makeVoice = () => {
  const events = { onEnded: vi.fn(), onError: vi.fn(), onChange: vi.fn() };
  const voice = new Voice('', 0, events);
  const element = FakeAudio.all.at(-1)!;
  voice.load('mipi-media://stream/x', { cueOut: 3600 }, { live: true, silenceTimeout: 10 });
  return { voice, element, events };
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.all = [];
  level = 0.5;
});
afterEach(() => vi.useRealTimers());

describe('live stream voice', () => {
  it('does not connect while cued, only when it plays', async () => {
    const { voice, element } = makeVoice();
    expect(element.src).toBe('');
    expect(element.preload).toBe('none');
    await voice.play();
    expect(element.src).toBe('mipi-media://stream/x');
    expect(voice.playing).toBe(true);
  });

  it('holds the air while connecting, and gives up if the stream never starts', async () => {
    const { voice, element, events } = makeVoice();
    element.next = 'hang';
    await voice.play();
    expect(element.paused).toBe(true);
    expect(voice.playing).toBe(true); // connecting: no dead-air alarm
    // Every try hangs: after the connect timeout and the retries it gives up
    for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(16_000 + 2_000);
    expect(events.onError).toHaveBeenCalledWith('Stream lost: no answer from the stream');
    expect(events.onEnded).toHaveBeenCalledTimes(1);
    expect(voice.playing).toBe(false);
  });

  it('connects again after a drop, counting the position on', async () => {
    const { voice, element, events } = makeVoice();
    await voice.play();
    element.currentTime = 120;
    element.drop();
    expect(voice.playing).toBe(true); // waiting to try again
    await vi.advanceTimersByTimeAsync(2_000);
    expect(element.paused).toBe(false);
    element.currentTime = 5;
    expect(voice.position).toBe(125);
    expect(events.onEnded).not.toHaveBeenCalled();
  });

  it('treats lasting silence as a lost stream', async () => {
    const { voice, element, events } = makeVoice();
    await voice.play();
    level = 0;
    await vi.advanceTimersByTimeAsync(11_000);
    expect(events.onChange).toHaveBeenCalled();
    // It connected again (a new play on the same element)
    await vi.advanceTimersByTimeAsync(2_000);
    expect(element.paused).toBe(false);
    // Still silent on every try: in the end it gives up
    await vi.advanceTimersByTimeAsync(5 * 13_000);
    expect(events.onEnded).toHaveBeenCalledTimes(1);
    expect(events.onError.mock.calls[0][0]).toBe('Stream lost: silence');
  });

  it('a stop ends it cleanly: no retries afterwards, and it plays live again next time', async () => {
    const { voice, element, events } = makeVoice();
    await voice.play();
    element.currentTime = 30;
    const stopped = voice.stop();
    await vi.advanceTimersByTimeAsync(100);
    await stopped;
    expect(voice.playing).toBe(false);
    expect(element.src).toBe('');
    expect(voice.position).toBe(0);
    element.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.onError).not.toHaveBeenCalled();
    expect(events.onEnded).not.toHaveBeenCalled();
  });
});

describe('file voice', () => {
  it('no longer counts as playing once the file fails halfway, and says so once', async () => {
    const events = { onEnded: vi.fn(), onError: vi.fn(), onChange: vi.fn() };
    const voice = new Voice('', 0, events);
    const element = FakeAudio.all.at(-1)!;
    voice.load('mipi-media://local/x');
    await voice.play();
    expect(voice.playing).toBe(true);
    // A media element that fails while playing does not become paused by itself
    element.dispatchEvent(new Event('error'));
    element.dispatchEvent(new Event('error'));
    expect(voice.playing).toBe(false);
    expect(events.onError).toHaveBeenCalledTimes(1);
    expect(events.onError).toHaveBeenCalledWith(expect.any(String), true);
  });

  it('reports a file that will not start as one that was asked to play', async () => {
    const events = { onEnded: vi.fn(), onError: vi.fn(), onChange: vi.fn() };
    const voice = new Voice('', 0, events);
    FakeAudio.all.at(-1)!.next = 'fail';
    voice.load('mipi-media://local/x');
    await voice.play();
    expect(voice.playing).toBe(false);
    expect(events.onError).toHaveBeenCalledWith('refused', true);
  });
});
