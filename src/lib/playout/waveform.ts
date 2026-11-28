import type { TrackCues } from './model';

/** Level per block of audio: the basis for drawing the waveform and finding mix points. */
export interface Envelope {
  blockSeconds: number;
  /** Highest absolute sample per block (0..1). */
  peak: Float32Array;
  /** RMS per block (0..1). */
  rms: Float32Array;
  duration: number;
}

export const BLOCK_SECONDS = 0.01;

export const computeEnvelope = (channels: Float32Array[], sampleRate: number, blockSeconds = BLOCK_SECONDS): Envelope => {
  const length = channels[0]?.length ?? 0;
  const blockSize = Math.max(1, Math.round(sampleRate * blockSeconds));
  const blocks = Math.ceil(length / blockSize);
  const peak = new Float32Array(blocks);
  const rms = new Float32Array(blocks);
  for (let b = 0; b < blocks; b++) {
    const from = b * blockSize;
    const to = Math.min(length, from + blockSize);
    let max = 0;
    let sum = 0;
    for (const data of channels) {
      for (let i = from; i < to; i++) {
        const v = data[i];
        const a = v < 0 ? -v : v;
        if (a > max) max = a;
        sum += v * v;
      }
    }
    peak[b] = max;
    rms[b] = Math.sqrt(sum / Math.max(1, (to - from) * channels.length));
  }
  return { blockSeconds, peak, rms, duration: length / sampleRate };
};

export const dbToLinear = (db: number) => Math.pow(10, db / 20);

export interface AutoCueOptions {
  /** Below this the track counts as silent (cue in). */
  silenceDb: number;
  /**
   * Cue out: the last sound above this level, plus cueOutPadSeconds. Lower than silenceDb and
   * padded, because a fade or reverb tail is still audible far below -40 dB, and cutting a
   * tail off is worse than a second of near-silence.
   */
  cueOutDb: number;
  cueOutPadSeconds: number;
  /**
   * Start next where the level falls this far below the track's typical loudness
   * for good near the end. Relative, so quiet and loud masters behave the same.
   */
  startNextDb: number;
}

export const DEFAULT_AUTO_CUE: AutoCueOptions = { silenceDb: -40, cueOutDb: -55, cueOutPadSeconds: 1, startNextDb: -10 };

/** Raised when autoCues changes, so stored analyses are made again. */
export const AUTO_CUE_VERSION = 2;

/** Typical loudness of the sounding part: the 75th percentile of the block RMS. */
const typicalRms = (rms: Float32Array, from: number, to: number) => {
  const values = Array.from(rms.subarray(from, to + 1)).sort((a, b) => a - b);
  return values[Math.floor(values.length * 0.75)] ?? 0;
};

/**
 * Suggests cue in (first sound), cue out (last sound) and start next (where the
 * ending gets quiet), like the auto cue of broadcast playout systems.
 */
export const autoCues = (env: Envelope, options: AutoCueOptions = DEFAULT_AUTO_CUE): TrackCues => {
  const silence = dbToLinear(options.silenceDb);
  const n = env.peak.length;
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) if (env.peak[i] >= silence) { first = i; break; }
  for (let i = n - 1; i >= 0; i--) if (env.peak[i] >= silence) { last = i; break; }
  if (first < 0) return {};
  const tail = dbToLinear(options.cueOutDb);
  let lastHeard = last;
  for (let i = n - 1; i > last; i--) if (env.peak[i] >= tail) { lastHeard = i; break; }

  const loud = typicalRms(env.rms, first, last) * dbToLinear(options.startNextDb);
  const cues: TrackCues = {};
  const t = (block: number) => Math.round(block * env.blockSeconds * 100) / 100;
  if (first > 0) cues.cueIn = t(first);
  const cueOut = t(lastHeard + 1) + options.cueOutPadSeconds;
  if (cueOut < env.duration) cues.cueOut = Math.round(cueOut * 100) / 100;

  // Last moment the music is still at full level, smoothed over 300 ms so a single quiet block does not count
  const window = Math.max(1, Math.round(0.3 / env.blockSeconds));
  let sum = 0;
  for (let i = last; i > first; i--) {
    sum += env.rms[i];
    if (i + window <= last) sum -= env.rms[i + window];
    const count = Math.min(window, last - i + 1);
    if (count === window && sum / count >= loud) {
      // The middle of the window is where the level crosses the threshold
      const startNext = t(i + Math.round(window / 2));
      // Only meaningful when the track actually has a tail to talk or mix over
      if ((cues.cueOut ?? env.duration) - startNext > 0.5) cues.startNext = startNext;
      break;
    }
  }
  return cues;
};
