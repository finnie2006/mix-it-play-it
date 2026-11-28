/**
 * Loudness per EBU R128 / ITU-R BS.1770: K-weighted, gated integrated loudness
 * in LUFS. Used to play tracks at an even level.
 */

interface Biquad {
  b0: number; b1: number; b2: number; a1: number; a2: number;
}

/** The two K-weighting stages (high shelf, then high pass) for a sample rate. */
export const kWeighting = (sampleRate: number): [Biquad, Biquad] => [highShelf(sampleRate), highPass(sampleRate)];

/**
 * The filters are designed for any sample rate the way libebur128 does it; at
 * 48 kHz this gives exactly the coefficients printed in ITU-R BS.1770.
 */

/** Stage 1: +4 dB above ~1.7 kHz (the effect of the head). */
const highShelf = (sampleRate: number): Biquad => {
  const G = 3.999843853973347;
  const Q = 0.7071752369554196;
  const fc = 1681.974450955533;
  const K = Math.tan((Math.PI * fc) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
};

/** Stage 2: high pass at ~38 Hz (the RLB curve). */
const highPass = (sampleRate: number): Biquad => {
  const Q = 0.5003270373238773;
  const fc = 38.13547087602444;
  const K = Math.tan((Math.PI * fc) / sampleRate);
  const a0 = 1 + K / Q + K * K;
  return { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
};

const ABSOLUTE_GATE = -70;
const RELATIVE_GATE = -10;

export interface LoudnessResult {
  /** Integrated loudness, LUFS; -Infinity for silence. */
  lufs: number;
  /** Highest sample, dBFS. */
  peakDb: number;
}

/**
 * Integrated loudness of a (mono or stereo) signal. Works on 100 ms steps and
 * 400 ms blocks with 75 % overlap, both gates applied.
 */
export const integratedLoudness = (channels: Float32Array[], sampleRate: number): LoudnessResult => {
  const step = Math.round(sampleRate * 0.1);
  const length = channels[0]?.length ?? 0;
  const steps = Math.floor(length / step);
  // Mean square per 100 ms step, summed over the channels (L/R weigh 1)
  const stepPower = new Float64Array(steps);
  let peak = 0;
  const [s1, s2] = kWeighting(sampleRate);
  for (const data of channels) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; // shelf state
    let u1 = 0, u2 = 0, v1 = 0, v2 = 0; // high pass state
    for (let n = 0; n < steps; n++) {
      let sum = 0;
      const end = (n + 1) * step;
      for (let i = n * step; i < end; i++) {
        const x = data[i];
        const a = x < 0 ? -x : x;
        if (a > peak) peak = a;
        const y = s1.b0 * x + s1.b1 * x1 + s1.b2 * x2 - s1.a1 * y1 - s1.a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        const v = s2.b0 * y + s2.b1 * u1 + s2.b2 * u2 - s2.a1 * v1 - s2.a2 * v2;
        u2 = u1; u1 = y; v2 = v1; v1 = v;
        sum += v * v;
      }
      stepPower[n] += sum / step;
    }
    // Peak of the tail that does not fill a step
    for (let i = steps * step; i < length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }

  const blocks: number[] = [];
  for (let n = 0; n + 4 <= steps; n++) {
    blocks.push((stepPower[n] + stepPower[n + 1] + stepPower[n + 2] + stepPower[n + 3]) / 4);
  }
  const toLufs = (power: number) => -0.691 + 10 * Math.log10(power);
  const peakDb = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  const loudEnough = blocks.filter(p => p > 0 && toLufs(p) > ABSOLUTE_GATE);
  if (!loudEnough.length) return { lufs: -Infinity, peakDb };
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const relative = toLufs(mean(loudEnough)) + RELATIVE_GATE;
  const gated = loudEnough.filter(p => toLufs(p) > relative);
  return { lufs: toLufs(mean(gated.length ? gated : loudEnough)), peakDb };
};

export interface NormalizeOptions {
  /** Target loudness, LUFS. */
  target: number;
  /** Most a quiet track is raised, dB. */
  maxBoost: number;
  /** Peaks stay below this after the gain, dBFS. */
  peakCeiling: number;
}

export const DEFAULT_NORMALIZE: NormalizeOptions = { target: -18, maxBoost: 6, peakCeiling: -1 };

/** Gain (dB) that brings a track to the target without pushing its peaks over the ceiling. */
export const normalizeGain = (lufs: number, peakDb: number, options: NormalizeOptions = DEFAULT_NORMALIZE): number => {
  if (!Number.isFinite(lufs)) return 0;
  let gain = Math.min(options.maxBoost, options.target - lufs);
  if (gain > 0 && Number.isFinite(peakDb)) gain = Math.min(gain, Math.max(0, options.peakCeiling - peakDb));
  return Math.round(Math.max(-20, gain) * 10) / 10;
};
