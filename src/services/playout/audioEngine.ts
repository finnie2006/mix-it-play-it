import type { OutputAssignment, PlayoutTrack, TrackCues } from '@/lib/playout/model';

/**
 * Audio plumbing for the playout: one AudioContext per output device, and a
 * "voice" (an audio element streamed through Web Audio) per player or cart.
 *
 * Going through Web Audio lets a voice land on any stereo pair of a
 * multichannel interface, so each player can come up on its own mixer channel.
 * On Linux, Chromium opens every output as stereo; there the app asks PipeWire
 * for a stereo output per channel pair instead (see electron/playoutMain.js).
 */

const MEDIA_SCHEME = 'mipi-media';

/** URL the audio element can load for a track, or null when the file is not reachable. */
export const trackUrl = (track: PlayoutTrack): string | null => {
  if (track.kind === 'stream') {
    if (!track.streamUrl) return null;
    // Through the app's own protocol: it adds the CORS header Web Audio needs and reads the stream title
    return window.electronAPI?.playout ? `${MEDIA_SCHEME}://stream/${encodeURIComponent(track.streamUrl)}` : track.streamUrl;
  }
  if (track.blobUrl) return track.blobUrl;
  if (track.path && window.electronAPI?.playout) return `${MEDIA_SCHEME}://local/${encodeURIComponent(track.path)}`;
  return null;
};

/** URL of a track's cover (embedded picture or cover.jpg next to it); 404s when there is none. */
export const artUrl = (path: string | undefined): string | null =>
  path && typeof window !== 'undefined' && window.electronAPI?.playout ? `${MEDIA_SCHEME}://art/${encodeURIComponent(path)}` : null;

type SinkAudioContextOptions = AudioContextOptions & { sinkId?: string };

class OutputManager {
  private contexts = new Map<string, AudioContext>();
  private pairDevices = new Map<string, Promise<string>>();
  /** Channel pairs in use: the browser device they became, and which connection of the interface they were made on. */
  private pairs = new Map<string, { sink: string; deviceId: string; serial: string }>();
  /** Outputs connected at the last look (null: not known). */
  private present: ReadonlySet<string> | null = null;
  private sinks: Readonly<Record<string, string>> | null = null;

  context(deviceId: string): AudioContext {
    let ctx = this.contexts.get(deviceId);
    if (ctx && ctx.state !== 'closed') return ctx;
    const options: SinkAudioContextOptions = { latencyHint: 'interactive' };
    if (deviceId) options.sinkId = deviceId;
    // No fallback to the default output: audio on the wrong speakers is worse than none
    ctx = new AudioContext(options);
    const destination = ctx.destination;
    // Address every channel of a multichannel interface; stereo stays stereo
    if (destination.maxChannelCount > 2) {
      destination.channelCount = destination.maxChannelCount;
      destination.channelCountMode = 'explicit';
      destination.channelInterpretation = 'discrete';
    }
    this.contexts.set(deviceId, ctx);
    return ctx;
  }

  /** Output channels the device offers to the browser (2 for a plain stereo output). */
  channelCount(deviceId: string): number {
    return Math.max(2, this.context(deviceId).destination.channelCount);
  }

  /**
   * The browser device id for an assignment. A PipeWire channel pair is created
   * on first use and then found by its label.
   */
  async resolve(output: OutputAssignment): Promise<string> {
    const pw = output.pipewire;
    if (!pw) {
      const present = output.deviceId ? await presentOutputs() : null;
      if (present && !present.has(output.deviceId)) throw new Error('This audio output is not connected');
      return output.deviceId;
    }
    const key = `${pw.sink}#${pw.offset}`;
    let pending = this.pairDevices.get(key);
    if (!pending) {
      pending = this.createPair(pw.sink, pw.offset);
      this.pairDevices.set(key, pending);
      pending.catch(() => this.pairDevices.delete(key));
    }
    return pending;
  }

  private async createPair(sink: string, offset: number): Promise<string> {
    const api = window.electronAPI?.playout;
    if (!api) throw new Error('Channel pairs need the desktop app');
    const result = await api.ensurePairOutput(sink, offset);
    if (!result.success) throw new Error(result.message);
    // Chromium learns about the new output a moment after PipeWire does
    for (let attempt = 0; attempt < 30; attempt++) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const match = devices.find(d => d.kind === 'audiooutput' && d.label === result.label);
      if (match) {
        this.pairs.set(`${sink}#${offset}`, { sink, deviceId: match.deviceId, serial: result.serial });
        return match.deviceId;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Output “${result.label}” did not show up`);
  }

  /**
   * Looks which outputs are connected. Returns the devices in use that are gone (unplugged,
   * or unplugged and back since); what played on them has to be made again.
   */
  async refresh(withPipewire: boolean): Promise<Set<string>> {
    const api = window.electronAPI?.playout;
    this.present = await presentOutputs();
    this.sinks = withPipewire ? await api?.pipewireSinkSerials?.() ?? null : null;
    const lost = new Set<string>();
    if (this.sinks) {
      for (const [key, pair] of this.pairs) {
        if (this.sinks[pair.sink] === pair.serial) continue;
        lost.add(pair.deviceId);
        this.pairs.delete(key);
        this.pairDevices.delete(key);
        // Lets the main process clean up the stereo output that now leads nowhere
        if (!(pair.sink in this.sinks)) void api?.ensurePairOutput(pair.sink, Number(key.slice(key.lastIndexOf('#') + 1))).catch(() => {});
      }
    }
    const gone = [...this.contexts.keys()].filter(id => id && this.present && !this.present.has(id));
    if (gone.length) {
      // Device lists can be incomplete for a moment while something is plugged in: look twice
      await new Promise(r => setTimeout(r, 500));
      const again = await presentOutputs();
      if (again) {
        this.present = again;
        for (const id of gone) if (!again.has(id)) lost.add(id);
      }
    }
    for (const id of lost) {
      const ctx = this.contexts.get(id);
      this.contexts.delete(id);
      void ctx?.close().catch(() => {});
      for (const [key, pair] of this.pairs) {
        if (pair.deviceId !== id) continue;
        this.pairs.delete(key);
        this.pairDevices.delete(key);
      }
    }
    return lost;
  }

  /** Connected at the last look (or not known: then it is worth a try). */
  isAvailable(output: OutputAssignment): boolean {
    if (output.pipewire) return !this.sinks || output.pipewire.sink in this.sinks;
    return !output.deviceId || !this.present || this.present.has(output.deviceId);
  }

  /** Connects a stereo node to the given pair of the context's outputs. */
  route(node: AudioNode, ctx: AudioContext, channelOffset: number): AudioNode[] {
    const channels = ctx.destination.channelCount;
    const offset = Math.max(0, Math.min(channels - 2, Math.floor(channelOffset / 2) * 2));
    if (channels <= 2 || offset === 0) {
      node.connect(ctx.destination);
      return [];
    }
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(channels);
    node.connect(splitter);
    splitter.connect(merger, 0, offset);
    splitter.connect(merger, 1, offset + 1);
    merger.connect(ctx.destination);
    return [splitter, merger];
  }
}

/** Ids of the connected outputs; null when the browser does not tell. */
const presentOutputs = async (): Promise<Set<string> | null> => {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const ids = devices.filter(d => d.kind === 'audiooutput' && d.deviceId).map(d => d.deviceId);
    return ids.length ? new Set(ids) : null;
  } catch {
    return null;
  }
};

export const outputs = new OutputManager();

export interface OutputDevice {
  deviceId: string;
  label: string;
}

/** Labels of the per-pair outputs the app creates (hidden from the plain device list). */
const PAIR_LABEL = / · USB \d+–\d+$/;

/** Audio outputs on this computer. Labels need a one-time microphone permission in Chromium. */
export const listOutputDevices = async (askForLabels = false): Promise<OutputDevice[]> => {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  let devices = await navigator.mediaDevices.enumerateDevices();
  if (askForLabels && devices.some(d => d.kind === 'audiooutput' && !d.label)) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      // Without permission the outputs are listed unnamed
    }
  }
  return devices
    .filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications' && !PAIR_LABEL.test(d.label))
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Output ${i + 1}` }));
};

const DECLICK_SECONDS = 0.03;
/** A lost stream is tried again this often, this long apart, before the item gives up. */
const STREAM_RETRIES = 5;
const STREAM_RETRY_MS = 2000;
/** Below this peak level (-40 dB) a stream counts as silent. */
const STREAM_SILENCE_LEVEL = 0.01;
/** A stream that does not start playing within this time counts as lost. */
const STREAM_CONNECT_TIMEOUT_MS = 15_000;

/** How a source is loaded: a file, or a live stream (connected on play, kept alive while it plays). */
export interface LoadOptions {
  live?: boolean;
  /** Live: this many seconds of silence count as the stream being lost (0: never). */
  silenceTimeout?: number;
}

export interface VoiceEvents {
  onEnded: () => void;
  /** `wasPlaying`: it was (or was asked to be) playing, and has stopped because of this. */
  onError: (message: string, wasPlaying?: boolean) => void;
  onChange: () => void;
}

/**
 * One playable source on one output. Recreate it to change the output.
 * Honours a track's cue in/out and fades.
 */
export class Voice {
  readonly element: HTMLAudioElement;
  private readonly ctx: AudioContext;
  private readonly source: MediaElementAudioSourceNode;
  private readonly gain: GainNode;
  /** Loudness correction, separate from `gain` (which does the fades and declicks). */
  private readonly trim: GainNode;
  /** Ducking under a voice track, separate from trim and fades. */
  private readonly duck: GainNode;
  private duckDb = 0;
  private readonly meters: AnalyserNode[];
  private readonly meterSplit: ChannelSplitterNode;
  private meterBuffer: Float32Array<ArrayBuffer> | null = null;
  private readonly routing: AudioNode[];
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  private endTimer: ReturnType<typeof setTimeout> | undefined;
  private loadedUrl: string | null = null;
  private cues: TrackCues = {};
  /** A live stream: no seeking, position counts on across reconnects. */
  private live = false;
  private liveOffset = 0;
  private liveRetries = 0;
  /** Connected (at the start or again), waiting for the audio to run: it holds the air meanwhile. */
  private liveConnecting = false;
  private liveConnectSince = 0;
  /** Waiting to try again after a drop: it holds the air meanwhile. */
  private liveRetryPending = false;
  private liveRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private liveSilentSince: number | null = null;
  private liveTimer: ReturnType<typeof setInterval> | undefined;
  private silenceTimeout = 0;
  /** Play was asked for and not undone by pause, stop or the end. */
  private wantPlaying = false;
  /** A failure of what is loaded was reported (once is enough). */
  private failed = false;
  /** Started with a delay (a bed's intro): counts as playing; position counts up to cue in. */
  private introTimer: ReturnType<typeof setTimeout> | undefined;
  private introEndsAt: number | null = null;

  constructor(readonly deviceId: string, channelOffset: number, private readonly events: VoiceEvents) {
    this.element = new Audio();
    // The media protocol answers with CORS headers; without this Web Audio would hear silence
    this.element.crossOrigin = 'anonymous';
    this.element.preload = 'auto';
    this.ctx = outputs.context(deviceId);
    this.source = this.ctx.createMediaElementSource(this.element);
    this.gain = this.ctx.createGain();
    // Upmix mono files to both sides before the stereo pair is split out
    this.gain.channelCount = 2;
    this.gain.channelCountMode = 'explicit';
    this.gain.channelInterpretation = 'speakers';
    this.trim = this.ctx.createGain();
    this.duck = this.ctx.createGain();
    this.source.connect(this.trim);
    this.trim.connect(this.duck);
    this.duck.connect(this.gain);
    this.routing = outputs.route(this.gain, this.ctx, channelOffset);
    // Level meters after the fades: what actually goes out
    this.meterSplit = this.ctx.createChannelSplitter(2);
    this.gain.connect(this.meterSplit);
    this.meters = [0, 1].map(channel => {
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      this.meterSplit.connect(analyser, channel);
      return analyser;
    });

    this.element.addEventListener('ended', () => {
      // A stream that ends was cut off: connect again
      if (this.live) {
        if (this.wantPlaying) this.reconnect('the stream ended');
        return;
      }
      if (!this.element.loop) this.finish();
    });
    this.element.addEventListener('error', () => {
      if (this.live) {
        if (this.wantPlaying) this.reconnect('the stream could not be read');
        return;
      }
      if (!this.loadedUrl || this.failed) return;
      // An element that fails halfway still counts as playing (not paused): stop it, or the
      // dead-air protection would think there is audio
      const wasPlaying = !this.element.paused;
      this.failed = true;
      this.element.pause();
      this.events.onError('File not found or format not supported', wasPlaying);
    });
    for (const type of ['loadedmetadata', 'play', 'pause', 'durationchange'] as const) {
      this.element.addEventListener(type, () => this.events.onChange());
    }
    // A loop restarts at cue in, not at the start of the file
    this.element.addEventListener('seeked', () => this.events.onChange());
  }

  load(url: string | null, cues: TrackCues = {}, options: LoadOptions = {}) {
    this.clearTimers();
    this.endLive();
    this.wantPlaying = false;
    this.element.pause();
    this.loadedUrl = url;
    this.failed = false;
    this.cues = cues;
    this.live = !!options.live;
    this.liveOffset = 0;
    this.liveRetries = 0;
    this.silenceTimeout = options.silenceTimeout ?? 0;
    // A stream connects only when it plays: a cued stream would otherwise buffer stale audio
    this.element.preload = this.live ? 'none' : 'auto';
    if (url && !this.live) {
      this.element.src = url;
      if (cues.cueIn) this.element.currentTime = cues.cueIn;
    } else {
      this.element.removeAttribute('src');
    }
    this.element.load();
    if (url && !this.live && cues.cueIn) {
      this.element.addEventListener('loadedmetadata', () => {
        if (this.element.currentTime < (this.cues.cueIn ?? 0)) this.element.currentTime = this.cues.cueIn ?? 0;
      }, { once: true });
    }
  }

  /** Changes the mix points of the loaded track (keeps playing if it plays). */
  setCues(cues: TrackCues) {
    this.cues = cues;
    if (this.playing) this.scheduleEnvelope(false);
    else if (this.element.currentTime < (cues.cueIn ?? 0)) this.element.currentTime = cues.cueIn ?? 0;
  }

  get url() { return this.loadedUrl; }
  get loaded() { return this.loadedUrl !== null; }
  /** A stream that is (re)connecting counts as playing: it holds the air. */
  get playing() {
    if (this.introEndsAt !== null) return true;
    return (!this.element.paused && !this.element.ended) || (this.live && this.wantPlaying && (this.liveConnecting || this.liveRetryPending));
  }
  get position() {
    if (this.introEndsAt !== null) return (this.cues.cueIn ?? 0) - Math.max(0, this.introEndsAt - performance.now()) / 1000;
    return (this.live ? this.liveOffset : 0) + (this.element.currentTime || 0);
  }
  /** Waiting out an intro: the audio itself has not started yet. */
  get inIntro() { return this.introEndsAt !== null; }
  get isLive() { return this.live; }
  /** The output itself runs (a position that stands still is then the file's doing). */
  get outputRunning() { return this.ctx.state === 'running'; }
  get duration() {
    const d = this.element.duration;
    return Number.isFinite(d) ? d : undefined;
  }

  set loop(loop: boolean) { this.element.loop = loop; }

  private clearTimers() {
    clearTimeout(this.stopTimer);
    clearTimeout(this.endTimer);
    this.clearIntro();
  }

  private clearIntro() {
    clearTimeout(this.introTimer);
    this.introTimer = undefined;
    if (this.introEndsAt === null) return;
    this.introEndsAt = null;
    this.events.onChange();
  }

  /**
   * Starts from cue in after `seconds` (under a bed's intro). Meanwhile it counts as
   * playing and its position counts up to cue in; pause, stop or a new play cancel it.
   */
  playAfter(seconds: number) {
    if (!this.loadedUrl || this.live || seconds <= 0) return this.play(true);
    this.clearTimers();
    this.failed = false;
    this.element.currentTime = this.cues.cueIn ?? 0;
    this.retimeIntro(seconds);
    return Promise.resolve();
  }

  /** Moves the end of a running intro to `seconds` from now (to stay in step with the bed). */
  retimeIntro(seconds: number) {
    clearTimeout(this.introTimer);
    this.introEndsAt = performance.now() + Math.max(0, seconds) * 1000;
    this.introTimer = setTimeout(() => {
      this.introTimer = undefined;
      this.introEndsAt = null;
      void this.play(true);
    }, Math.max(0, seconds) * 1000);
    this.events.onChange();
  }

  /** Fade in (when starting at cue in), fade out before cue out, and the stop at cue out. */
  private scheduleEnvelope(fromCueIn: boolean) {
    clearTimeout(this.endTimer);
    const now = this.ctx.currentTime;
    const g = this.gain.gain;
    const position = this.position;
    const { fadeIn, fadeOut, cueOut } = this.cues;
    g.cancelScheduledValues(now);
    if (fromCueIn && fadeIn) {
      g.setValueAtTime(0, now);
      g.linearRampToValueAtTime(1, now + fadeIn);
    } else {
      g.setValueAtTime(1, now);
    }
    if (cueOut === undefined) return;
    const untilEnd = cueOut - position;
    if (fadeOut && untilEnd > 0) {
      const fadeStart = Math.max(0, untilEnd - fadeOut);
      // Resuming inside the fade continues at the level the fade has reached
      g.setValueAtTime(fadeStart === 0 ? Math.min(1, untilEnd / fadeOut) : 1, now + fadeStart);
      g.linearRampToValueAtTime(0, now + untilEnd);
    }
    const check = () => {
      const left = (this.cues.cueOut ?? Infinity) - this.position;
      if (!this.playing) return;
      if (left <= 0.02) {
        if (this.element.loop) {
          this.element.currentTime = this.cues.cueIn ?? 0;
          this.scheduleEnvelope(true);
        } else {
          this.element.pause();
          this.finish();
        }
      } else {
        this.endTimer = setTimeout(check, Math.min(left * 1000, 250));
      }
    };
    this.endTimer = setTimeout(check, Math.max(0, Math.min(untilEnd * 1000, 250)));
  }

  private finish() {
    this.clearTimers();
    this.endLive();
    this.wantPlaying = false;
    this.events.onEnded();
  }

  // ---------- live streams ----------

  /** Connects (again) to the stream and starts it; the position counts on from where it was. */
  private connectLive() {
    if (!this.loadedUrl) return;
    this.liveOffset += this.element.currentTime || 0;
    this.element.src = this.loadedUrl;
    this.element.load();
    this.liveConnecting = true;
    this.liveConnectSince = Date.now();
    this.liveSilentSince = null;
    this.element.play().then(
      () => {
        if (!this.wantPlaying) return;
        this.liveConnecting = false;
        // The timer that ends the item at its planned length may have stopped while connecting
        this.scheduleEnvelope(false);
        this.events.onChange();
      },
      error => {
        // A newer connection or a stop took over
        if ((error as DOMException)?.name === 'AbortError') return;
        this.liveConnecting = false;
        this.reconnect(error instanceof Error ? error.message : 'it did not start');
      },
    );
  }

  /**
   * The stream dropped, went silent or did not start: tries again a few times, then gives
   * up so the next item can take over (automation sees the item end).
   */
  private reconnect(reason: string) {
    if (!this.live || !this.wantPlaying || this.liveRetryPending) return;
    if (this.liveRetries >= STREAM_RETRIES) {
      console.warn(`📡 Stream lost (${reason}); giving up after ${STREAM_RETRIES} tries`);
      // Not as "was playing": finish() below hands over
      this.events.onError(`Stream lost: ${reason}`);
      this.element.pause();
      this.finish();
      return;
    }
    this.liveRetries++;
    this.liveConnecting = false;
    this.liveRetryPending = true;
    console.warn(`📡 Stream: ${reason}; connecting again (${this.liveRetries}/${STREAM_RETRIES})`);
    this.events.onChange();
    this.liveRetryTimer = setTimeout(() => {
      this.liveRetryPending = false;
      if (this.wantPlaying && this.loadedUrl) this.connectLive();
    }, STREAM_RETRY_MS);
  }

  /** Watches a stream while it should play: a connection that never starts, and silence. */
  private startLiveWatch() {
    clearInterval(this.liveTimer);
    this.liveTimer = setInterval(() => {
      if (!this.wantPlaying || this.liveRetryPending) return;
      const now = Date.now();
      if (this.liveConnecting) {
        if (now - this.liveConnectSince > STREAM_CONNECT_TIMEOUT_MS) this.reconnect('no answer from the stream');
        return;
      }
      const [l, r] = this.levels();
      if (Math.max(l, r) >= STREAM_SILENCE_LEVEL) {
        // Audio again: a later drop gets its full number of tries
        this.liveSilentSince = null;
        this.liveRetries = 0;
        return;
      }
      if (this.silenceTimeout <= 0) return;
      this.liveSilentSince ??= now;
      if (now - this.liveSilentSince >= this.silenceTimeout * 1000) this.reconnect('silence');
    }, 1000);
  }

  /** Stops everything a playing stream runs: the watch, a pending retry. */
  private endLive() {
    clearInterval(this.liveTimer);
    this.liveTimer = undefined;
    clearTimeout(this.liveRetryTimer);
    this.liveConnecting = false;
    this.liveRetryPending = false;
  }

  /** Plays from where it is, or from cue in. */
  async play(fromStart = false) {
    const url = this.loadedUrl;
    if (!url) return;
    this.failed = false;
    this.clearTimers();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.live) return this.playLive(fromStart);
    const cueIn = this.cues.cueIn ?? 0;
    const atStart = fromStart || this.position <= cueIn + 0.05 || (this.cues.cueOut !== undefined && this.position >= this.cues.cueOut);
    if (atStart) this.element.currentTime = cueIn;
    this.scheduleEnvelope(atStart);
    try {
      await this.element.play();
      this.scheduleEnvelope(atStart && this.position <= cueIn + 0.1);
    } catch (error) {
      // A newer load() or pause() interrupting play() is not an error
      if ((error as DOMException)?.name !== 'AbortError' && this.loadedUrl === url && !this.failed) {
        this.failed = true;
        this.element.pause();
        this.events.onError(error instanceof Error ? error.message : 'Playback failed', true);
      }
    }
  }

  /** A stream always plays live: (re)connected on play, the position counts on. */
  private playLive(fromStart: boolean) {
    if (fromStart) this.liveOffset = 0;
    this.wantPlaying = true;
    this.liveRetries = 0;
    this.startLiveWatch();
    this.connectLive();
    this.scheduleEnvelope(this.position <= 0.05);
  }

  /** Back to the start: a file rewinds to cue in, a stream disconnects (it plays live next time). */
  private rewind() {
    if (this.live) {
      this.liveOffset = 0;
      this.element.removeAttribute('src');
      this.element.load();
    } else {
      this.element.currentTime = this.cues.cueIn ?? 0;
    }
  }

  /** Pauses after a short fade so stopping never clicks. Resolves once paused. */
  private fadeThen(action: () => void, seconds = DECLICK_SECONDS): Promise<void> {
    this.clearTimers();
    this.wantPlaying = false;
    this.endLive();
    if (!this.playing) {
      action();
      return Promise.resolve();
    }
    const now = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(0, now + seconds);
    return new Promise(resolve => {
      this.stopTimer = setTimeout(() => {
        action();
        resolve();
      }, seconds * 1000 + 10);
    });
  }

  pause() {
    return this.fadeThen(() => this.element.pause());
  }

  /**
   * Fades out over `seconds`, then stops and rewinds. Resolves once stopped; never
   * resolves when play, pause or stop interrupts the fade.
   */
  fadeOut(seconds: number) {
    return this.fadeThen(() => {
      this.element.pause();
      this.rewind();
    }, Math.max(DECLICK_SECONDS, seconds));
  }

  /** Stops and rewinds to cue in. */
  stop() {
    return this.fadeThen(() => {
      this.element.pause();
      this.rewind();
    });
  }

  seek(seconds: number) {
    // A live stream cannot seek; after a crash it simply plays live again
    if (this.live) {
      this.liveOffset = Math.max(0, seconds) - (this.element.currentTime || 0);
      this.events.onChange();
      return;
    }
    // Right after load() the duration is not known yet; the element keeps the position until it is
    const duration = this.duration;
    this.element.currentTime = Math.max(0, duration === undefined ? seconds : Math.min(duration, seconds));
    if (this.playing) this.scheduleEnvelope(false);
    this.events.onChange();
  }

  /** Loudness correction in dB (0 = as recorded). Ramps (briefly by default) so a change never clicks. */
  setTrim(db: number, seconds = 0.05) {
    const now = this.ctx.currentTime;
    this.trim.gain.cancelScheduledValues(now);
    this.trim.gain.setValueAtTime(this.trim.gain.value, now);
    this.trim.gain.linearRampToValueAtTime(Math.pow(10, db / 20), now + Math.max(0.01, seconds));
  }

  /**
   * Ducks under a voice track (dB, 0 = not ducked). Goes down in 0.3 s and back
   * up in 0.8 s, so the music breathes back in after the voice.
   */
  setDuck(db: number) {
    if (db === this.duckDb) return;
    const now = this.ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(Math.pow(10, db / 20), now + (db < this.duckDb ? 0.3 : 0.8));
    this.duckDb = db;
  }

  /** Peak level per channel (0..1) over the last ~20 ms, after fades and loudness correction. */
  levels(): [number, number] {
    if (!this.playing) return [0, 0];
    const size = this.meters[0].fftSize;
    if (!this.meterBuffer || this.meterBuffer.length !== size) this.meterBuffer = new Float32Array(size);
    const buffer = this.meterBuffer;
    const peak = (analyser: AnalyserNode) => {
      analyser.getFloatTimeDomainData(buffer);
      let max = 0;
      for (let i = 0; i < buffer.length; i++) {
        const a = Math.abs(buffer[i]);
        if (a > max) max = a;
      }
      return max;
    };
    return [peak(this.meters[0]), peak(this.meters[1])];
  }

  dispose() {
    this.clearTimers();
    this.endLive();
    this.wantPlaying = false;
    this.loadedUrl = null;
    this.element.pause();
    this.element.removeAttribute('src');
    this.element.load();
    this.source.disconnect();
    this.trim.disconnect();
    this.duck.disconnect();
    this.meterSplit.disconnect();
    this.gain.disconnect();
    this.routing.forEach(node => node.disconnect());
  }
}

const TEST_TONE_SECONDS = 1.5;
const TEST_TONE_LEVEL = 0.1; // -20 dBFS

/** A short tone on an output, left then right, to hear where it comes out. */
export const playTestTone = async (output: OutputAssignment): Promise<void> => {
  const ctx = outputs.context(await outputs.resolve(output));
  if (ctx.state === 'suspended') await ctx.resume();
  const merger = ctx.createChannelMerger(2);
  const routing = outputs.route(merger, ctx, output.pipewire ? 0 : output.channelOffset);
  const half = TEST_TONE_SECONDS / 2;
  await Promise.all([0, 1].map(side => new Promise<void>(resolve => {
    const start = ctx.currentTime + 0.05 + side * half;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = side === 0 ? 440 : 660;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(TEST_TONE_LEVEL, start + 0.02);
    gain.gain.setValueAtTime(TEST_TONE_LEVEL, start + half - 0.04);
    gain.gain.linearRampToValueAtTime(0, start + half - 0.02);
    tone.connect(gain);
    gain.connect(merger, 0, side);
    tone.onended = () => {
      gain.disconnect();
      resolve();
    };
    tone.start(start);
    tone.stop(start + half);
  })));
  merger.disconnect();
  routing.forEach(node => node.disconnect());
};

/** Creates a voice once its output is resolved; rejects when the output is unavailable. */
export const createVoice = async (output: OutputAssignment, events: VoiceEvents): Promise<Voice> => {
  const deviceId = await outputs.resolve(output);
  return new Voice(deviceId, output.pipewire ? 0 : output.channelOffset, events);
};

/** Reads a file's duration without decoding it. */
export const probeDuration = (url: string): Promise<number | undefined> =>
  new Promise(resolve => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (value: number | undefined) => {
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    };
    audio.addEventListener('loadedmetadata', () => done(Number.isFinite(audio.duration) ? audio.duration : undefined), { once: true });
    audio.addEventListener('error', () => done(undefined), { once: true });
    audio.src = url;
  });

/** Decodes a whole file (for the mix editor's waveform). */
export const decodeTrack = async (track: PlayoutTrack): Promise<AudioBuffer> => {
  const url = trackUrl(track);
  if (!url) throw new Error('File is not available');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read the file (${response.status})`);
  const data = await response.arrayBuffer();
  // 22.05 kHz is plenty for levels and keeps a long track's memory use modest
  const ctx = new OfflineAudioContext(2, 1, 22050);
  return ctx.decodeAudioData(data);
};
