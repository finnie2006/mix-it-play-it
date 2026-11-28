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
    if (!pw) return output.deviceId;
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
      if (match) return match.deviceId;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Output “${result.label}” did not show up`);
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

export interface VoiceEvents {
  onEnded: () => void;
  onError: (message: string) => void;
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

  constructor(deviceId: string, channelOffset: number, private readonly events: VoiceEvents) {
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
      if (!this.element.loop) this.finish();
    });
    this.element.addEventListener('error', () => {
      if (this.loadedUrl) this.events.onError('File not found or format not supported');
    });
    for (const type of ['loadedmetadata', 'play', 'pause', 'durationchange'] as const) {
      this.element.addEventListener(type, () => this.events.onChange());
    }
    // A loop restarts at cue in, not at the start of the file
    this.element.addEventListener('seeked', () => this.events.onChange());
  }

  load(url: string | null, cues: TrackCues = {}) {
    this.clearTimers();
    this.element.pause();
    this.loadedUrl = url;
    this.cues = cues;
    if (url) {
      this.element.src = url;
      if (cues.cueIn) this.element.currentTime = cues.cueIn;
    } else {
      this.element.removeAttribute('src');
    }
    this.element.load();
    if (url && cues.cueIn) {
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
  get playing() { return !this.element.paused && !this.element.ended; }
  get position() { return this.element.currentTime || 0; }
  get duration() {
    const d = this.element.duration;
    return Number.isFinite(d) ? d : undefined;
  }

  set loop(loop: boolean) { this.element.loop = loop; }

  private clearTimers() {
    clearTimeout(this.stopTimer);
    clearTimeout(this.endTimer);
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
    this.events.onEnded();
  }

  /** Plays from where it is, or from cue in. */
  async play(fromStart = false) {
    if (!this.loadedUrl) return;
    this.clearTimers();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const cueIn = this.cues.cueIn ?? 0;
    const atStart = fromStart || this.position <= cueIn + 0.05 || (this.cues.cueOut !== undefined && this.position >= this.cues.cueOut);
    if (atStart) this.element.currentTime = cueIn;
    this.scheduleEnvelope(atStart);
    try {
      await this.element.play();
      this.scheduleEnvelope(atStart && this.position <= cueIn + 0.1);
    } catch (error) {
      // A newer load() or pause() interrupting play() is not an error
      if ((error as DOMException)?.name !== 'AbortError') {
        this.events.onError(error instanceof Error ? error.message : 'Playback failed');
      }
    }
  }

  /** Pauses after a short fade so stopping never clicks. Resolves once paused. */
  private fadeThen(action: () => void, seconds = DECLICK_SECONDS): Promise<void> {
    this.clearTimers();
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
      this.element.currentTime = this.cues.cueIn ?? 0;
    }, Math.max(DECLICK_SECONDS, seconds));
  }

  /** Stops and rewinds to cue in. */
  stop() {
    return this.fadeThen(() => {
      this.element.pause();
      this.element.currentTime = this.cues.cueIn ?? 0;
    });
  }

  seek(seconds: number) {
    // Right after load() the duration is not known yet; the element keeps the position until it is
    const duration = this.duration;
    this.element.currentTime = Math.max(0, duration === undefined ? seconds : Math.min(duration, seconds));
    if (this.playing) this.scheduleEnvelope(false);
    this.events.onChange();
  }

  /** Loudness correction in dB (0 = as recorded). Ramps briefly so a change never clicks. */
  setTrim(db: number) {
    const now = this.ctx.currentTime;
    this.trim.gain.cancelScheduledValues(now);
    this.trim.gain.setValueAtTime(this.trim.gain.value, now);
    this.trim.gain.linearRampToValueAtTime(Math.pow(10, db / 20), now + 0.05);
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
