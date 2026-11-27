/**
 * Real-Time Analyzer audio engine: pink noise test signal, measurement-mic
 * input and 1/3-octave spectrum analysis on top of the Web Audio API.
 */
import { BAND_COUNT, powerToDb, spectrumToBandPowers } from '@/lib/rta/bands';

export type AveragingMode = 'fast' | 'slow' | 'long';
/** Index of the input channel (0-based), or 'mix' to average all channels */
export type InputChannel = number | 'mix';
export type OutputRouting = 'both' | 'left' | 'right';

export const AVERAGING_MODES: Record<AveragingMode, { label: string; seconds: number }> = {
  fast: { label: 'Fast (125 ms)', seconds: 0.125 },
  slow: { label: 'Slow (1 s)', seconds: 1 },
  long: { label: 'Long (3 s)', seconds: 3 },
};

export interface RTAFrame {
  /** Instantaneous band powers (linear, mean-square relative to full scale) */
  bandPowers: Float64Array;
  /** Band levels after exponential averaging, in dBFS */
  bandLevelsDb: number[];
  rmsDbfs: number;
  peakDbfs: number;
}

export interface InputInfo {
  label: string;
  channelCount: number;
}

const FFT_SIZE = 16384;
const NOISE_SECONDS = 15;
const RAMP_SECONDS = 0.15;

// Blackman window used by AnalyserNode: one-sided spectrum power sums to
// rms² · mean(w²) / 2, so this factor turns band power sums into rms² (dBFS).
const BLACKMAN_MEAN_SQUARE = 0.42 ** 2 + 0.5 ** 2 / 2 + 0.08 ** 2 / 2;
const BAND_POWER_CORRECTION = 2 / BLACKMAN_MEAN_SQUARE;

type AudioContextWithSink = AudioContext & { setSinkId?: (sinkId: string) => Promise<void> };

/**
 * Plays mono samples pushed from the main process (PipeWire capture) into the graph.
 * A small jitter buffer smooths out IPC timing; it only feeds the analyser, never the speakers.
 */
const NATIVE_FEED_WORKLET = `
class NativeFeed extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(sampleRate * 2);
    this.read = 0; this.write = 0; this.count = 0; this.primed = false;
    this.port.onmessage = (event) => {
      const data = event.data;
      for (let i = 0; i < data.length; i++) {
        this.buffer[this.write] = data[i];
        this.write = (this.write + 1) % this.buffer.length;
        if (this.count < this.buffer.length) this.count++;
        else this.read = (this.read + 1) % this.buffer.length; // overrun: drop oldest
      }
      if (this.count > sampleRate * 0.06) this.primed = true;
    };
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.primed) { out.fill(0); return true; }
    for (let i = 0; i < out.length; i++) {
      if (this.count > 0) {
        out[i] = this.buffer[this.read];
        this.read = (this.read + 1) % this.buffer.length;
        this.count--;
      } else {
        out[i] = 0;
        this.primed = false; // underrun: wait for the buffer to refill
      }
    }
    return true;
  }
}
registerProcessor('native-feed', NativeFeed);
`;

/** PipeWire multichannel capture, available in the desktop app on Linux. */
export const nativeAudioApi = (): ElectronNativeAudioAPI | undefined =>
  typeof window !== 'undefined' ? window.electronAPI?.nativeAudio : undefined;

export async function listNativeSources(): Promise<NativeAudioSource[]> {
  try {
    return (await nativeAudioApi()?.listSources()) ?? [];
  } catch {
    return [];
  }
}

/** Paul Kellet's refined pink noise filter. Returns the buffer and its RMS level in dBFS. */
function createPinkNoise(context: AudioContext): { buffer: AudioBuffer; rmsDbfs: number } {
  const length = context.sampleRate * NOISE_SECONDS;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let sumSquares = 0;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const sample = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
    b6 = white * 0.115926;
    data[i] = sample;
    sumSquares += sample * sample;
  }

  return { buffer, rmsDbfs: 10 * Math.log10(sumSquares / length) };
}

export class RTAEngine {
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private spectrum = new Float32Array(FFT_SIZE / 2);
  private timeData = new Float32Array(FFT_SIZE);
  private bandPowers = new Float64Array(BAND_COUNT);
  private averagedPowers = new Float64Array(BAND_COUNT);
  private lastFrameTime = 0;
  private averaging: AveragingMode = 'slow';

  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private inputGain: GainNode | null = null;
  private inputChannelCount = 0;
  private inputChannel: InputChannel = 0;

  private nativeNode: AudioWorkletNode | null = null;
  private nativeCleanup: Array<() => void> = [];
  private workletLoaded: BaseAudioContext | null = null;
  private nativeEndedListeners = new Set<(reason: string) => void>();

  /** Notified when a native capture stops on its own (device unplugged, PipeWire restarted, ...). */
  onNativeEnded(listener: (reason: string) => void): () => void {
    this.nativeEndedListeners.add(listener);
    return () => this.nativeEndedListeners.delete(listener);
  }

  private noise: { buffer: AudioBuffer; rmsDbfs: number } | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private outputMerger: ChannelMergerNode | null = null;
  private noiseLevelDb = -12;
  private routing: OutputRouting = 'both';

  private async ensureContext(): Promise<AudioContext> {
    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext({ latencyHint: 'playback' });
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = FFT_SIZE;
      // Averaging is done on band powers in readFrame(), not on FFT magnitudes
      this.analyser.smoothingTimeConstant = 0;
      this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
    }
    if (this.context.state === 'suspended') {
      await this.context.resume();
    }
    return this.context;
  }

  // ---- Measurement mic input ------------------------------------------------

  async startInput(deviceId?: string): Promise<InputInfo> {
    const context = await this.ensureContext();
    this.stopInput();

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        // Ask for every channel the interface offers (X18 USB: 18 inputs)
        channelCount: { ideal: 32 },
        // Browser voice processing would falsify the measurement
        autoGainControl: false,
        echoCancellation: false,
        noiseSuppression: false,
      },
    });

    const track = this.stream.getAudioTracks()[0];
    this.inputChannelCount = Math.max(1, Math.min(32, track?.getSettings().channelCount ?? 1));
    this.source = context.createMediaStreamSource(this.stream);
    this.source.channelCount = this.inputChannelCount;
    this.splitter = context.createChannelSplitter(this.inputChannelCount);
    this.inputGain = context.createGain();
    this.source.connect(this.splitter);
    this.inputGain.connect(this.analyser!);

    if (typeof this.inputChannel === 'number' && this.inputChannel >= this.inputChannelCount) {
      this.inputChannel = 0;
    }
    this.routeInputChannel();
    this.resetAveraging();

    return { label: track?.label ?? 'Unknown input', channelCount: this.inputChannelCount };
  }

  /**
   * Opens every channel of a PipeWire source (e.g. all 18 XR18 USB inputs).
   * The browser path (startInput) only ever gets 2 channels on Linux.
   */
  async startNativeInput(source: string): Promise<InputInfo> {
    const api = nativeAudioApi();
    if (!api) throw new Error('Multichannel capture is only available in the desktop app on Linux');
    const context = await this.ensureContext();
    this.stopInput();

    if (this.workletLoaded !== context) {
      const url = URL.createObjectURL(new Blob([NATIVE_FEED_WORKLET], { type: 'application/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      this.workletLoaded = context;
    }

    const channel: number | 'mix' = this.inputChannel;
    const result = await api.start({ source, rate: context.sampleRate, channel });
    if (!result.success) throw new Error(result.message);

    const node = new AudioWorkletNode(context, 'native-feed', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    this.nativeNode = node;
    this.inputGain = context.createGain();
    this.inputGain.gain.value = 1; // channel selection / averaging happens in the main process
    node.connect(this.inputGain);
    this.inputGain.connect(this.analyser!);

    this.nativeCleanup = [
      api.onData(samples => node.port.postMessage(samples)),
      api.onEnded(reason => {
        if (this.nativeNode !== node) return;
        this.stopInput();
        this.nativeEndedListeners.forEach(listener => listener(reason));
      }),
    ];

    this.inputChannelCount = result.channelCount;
    if (typeof this.inputChannel === 'number' && this.inputChannel >= this.inputChannelCount) {
      this.setInputChannel(0);
    }
    this.resetAveraging();
    return { label: result.label, channelCount: result.channelCount };
  }

  stopInput(): void {
    if (this.nativeNode) {
      this.nativeCleanup.forEach(fn => fn());
      this.nativeCleanup = [];
      this.nativeNode.disconnect();
      this.nativeNode = null;
      void nativeAudioApi()?.stop();
    }
    this.inputGain?.disconnect();
    this.splitter?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    this.inputGain = null;
    this.splitter = null;
    this.source = null;
    this.stream = null;
    this.inputChannelCount = 0;
  }

  get isInputActive(): boolean {
    return this.stream !== null || this.nativeNode !== null;
  }

  setInputChannel(channel: InputChannel): void {
    this.inputChannel = channel;
    if (this.nativeNode) {
      void nativeAudioApi()?.setChannel(channel);
    } else {
      this.routeInputChannel();
    }
    this.resetAveraging();
  }

  private routeInputChannel(): void {
    if (!this.splitter || !this.inputGain) return;
    this.splitter.disconnect();

    if (this.inputChannel === 'mix') {
      for (let i = 0; i < this.inputChannelCount; i++) this.splitter.connect(this.inputGain, i);
      this.inputGain.gain.value = 1 / this.inputChannelCount;
    } else {
      this.splitter.connect(this.inputGain, this.inputChannel);
      this.inputGain.gain.value = 1;
    }
  }

  // ---- Pink noise output ----------------------------------------------------

  async startNoise(): Promise<void> {
    const context = await this.ensureContext();
    if (this.noiseSource) return;

    this.noise ??= createPinkNoise(context);
    if (!this.outputMerger) {
      this.outputMerger = context.createChannelMerger(2);
      this.outputMerger.connect(context.destination);
    }

    this.noiseGain = context.createGain();
    this.noiseGain.gain.setValueAtTime(0, context.currentTime);
    this.noiseGain.gain.linearRampToValueAtTime(dbToGain(this.noiseLevelDb), context.currentTime + RAMP_SECONDS);
    this.routeOutput();

    this.noiseSource = context.createBufferSource();
    this.noiseSource.buffer = this.noise.buffer;
    this.noiseSource.loop = true;
    this.noiseSource.connect(this.noiseGain);
    this.noiseSource.start();
  }

  stopNoise(): void {
    if (!this.context || !this.noiseSource || !this.noiseGain) return;
    const source = this.noiseSource;
    const gain = this.noiseGain;
    const now = this.context.currentTime;

    // Fade out to avoid a click
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + RAMP_SECONDS);
    source.stop(now + RAMP_SECONDS);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };

    this.noiseSource = null;
    this.noiseGain = null;
  }

  get isNoiseActive(): boolean {
    return this.noiseSource !== null;
  }

  /** Output gain applied to the pink noise, in dB (≤ 0) */
  setNoiseLevel(levelDb: number): void {
    this.noiseLevelDb = Math.min(0, levelDb);
    if (this.context && this.noiseGain) {
      this.noiseGain.gain.setTargetAtTime(dbToGain(this.noiseLevelDb), this.context.currentTime, 0.03);
    }
  }

  /** RMS level of the generated pink noise at the current output gain, in dBFS */
  get noiseOutputDbfs(): number | null {
    return this.noise ? this.noise.rmsDbfs + this.noiseLevelDb : null;
  }

  setOutputRouting(routing: OutputRouting): void {
    this.routing = routing;
    this.routeOutput();
  }

  private routeOutput(): void {
    if (!this.noiseGain || !this.outputMerger) return;
    this.noiseGain.disconnect();
    if (this.routing !== 'right') this.noiseGain.connect(this.outputMerger, 0, 0);
    if (this.routing !== 'left') this.noiseGain.connect(this.outputMerger, 0, 1);
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    const context = (await this.ensureContext()) as AudioContextWithSink;
    if (!context.setSinkId) {
      throw new Error('Selecting an output device is not supported here');
    }
    await context.setSinkId(deviceId === 'default' ? '' : deviceId);
  }

  // ---- Analysis ---------------------------------------------------------------

  setAveraging(mode: AveragingMode): void {
    this.averaging = mode;
  }

  resetAveraging(): void {
    this.averagedPowers.fill(0);
    this.lastFrameTime = 0;
  }

  /** Reads the current spectrum. Call once per animation frame while the input is active. */
  readFrame(): RTAFrame | null {
    if (!this.context || !this.analyser || !this.isInputActive) return null;

    this.analyser.getFloatFrequencyData(this.spectrum);
    spectrumToBandPowers(this.spectrum, this.context.sampleRate, FFT_SIZE, this.bandPowers);
    for (let i = 0; i < BAND_COUNT; i++) this.bandPowers[i] *= BAND_POWER_CORRECTION;

    // Exponential averaging in the power domain, independent of frame rate
    const now = performance.now();
    const dt = this.lastFrameTime ? Math.min(0.25, (now - this.lastFrameTime) / 1000) : 1;
    const alpha = this.lastFrameTime ? 1 - Math.exp(-dt / AVERAGING_MODES[this.averaging].seconds) : 1;
    this.lastFrameTime = now;
    for (let i = 0; i < BAND_COUNT; i++) {
      this.averagedPowers[i] += alpha * (this.bandPowers[i] - this.averagedPowers[i]);
    }

    this.analyser.getFloatTimeDomainData(this.timeData);
    let sumSquares = 0;
    let peak = 0;
    for (const sample of this.timeData) {
      sumSquares += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }

    return {
      bandPowers: this.bandPowers,
      bandLevelsDb: Array.from(this.averagedPowers, powerToDb),
      rmsDbfs: powerToDb(sumSquares / this.timeData.length),
      peakDbfs: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    };
  }

  async dispose(): Promise<void> {
    this.stopInput();
    this.workletLoaded = null;
    this.noiseSource?.stop();
    this.noiseSource = null;
    this.noiseGain = null;
    this.outputMerger = null;
    this.noise = null;
    const context = this.context;
    this.context = null;
    this.analyser = null;
    if (context && context.state !== 'closed') {
      await context.close();
    }
  }
}

const dbToGain = (db: number) => 10 ** (db / 20);

export async function listAudioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return {
    inputs: devices.filter(d => d.kind === 'audioinput'),
    outputs: devices.filter(d => d.kind === 'audiooutput'),
  };
}
