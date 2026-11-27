/**
 * 1/3-octave band definitions (IEC 61260 base-2) and helpers for turning FFT
 * spectra into band levels. The 31 bands match the X-Air 31-band GEQ.
 */

export const THIRD_OCTAVE_LABELS = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
] as const;

export interface Band {
  /** Nominal center frequency, used for labels and EQ suggestions */
  nominal: number;
  /** Exact base-2 center frequency */
  center: number;
  lower: number;
  upper: number;
}

const HALF_BAND = 2 ** (1 / 6);

export const BANDS: Band[] = THIRD_OCTAVE_LABELS.map((nominal, i) => {
  // Index 17 is 1 kHz
  const center = 1000 * 2 ** ((i - 17) / 3);
  return { nominal, center, lower: center / HALF_BAND, upper: center * HALF_BAND };
});

export const BAND_COUNT = BANDS.length;

export const MIN_DB = -140;

export const dbToPower = (db: number) => (Number.isFinite(db) ? 10 ** (db / 10) : 0);
export const powerToDb = (power: number) => (power > 0 ? Math.max(MIN_DB, 10 * Math.log10(power)) : MIN_DB);

/**
 * Integrates an FFT magnitude spectrum (in dB, as returned by
 * AnalyserNode.getFloatFrequencyData) into 1/3-octave band powers.
 * Bins are weighted by how much of their width falls inside the band, so the
 * narrow low-frequency bands stay accurate even when they span < 2 bins.
 */
export function spectrumToBandPowers(
  spectrumDb: Float32Array,
  sampleRate: number,
  fftSize: number,
  out: Float64Array = new Float64Array(BAND_COUNT),
): Float64Array {
  const binWidth = sampleRate / fftSize;
  const lastBin = spectrumDb.length - 1;

  for (let b = 0; b < BAND_COUNT; b++) {
    const { lower, upper } = BANDS[b];
    const first = Math.max(1, Math.floor(lower / binWidth));
    const last = Math.min(lastBin, Math.ceil(upper / binWidth));
    let power = 0;

    for (let k = first; k <= last; k++) {
      const binLow = (k - 0.5) * binWidth;
      const binHigh = (k + 0.5) * binWidth;
      const overlap = Math.min(upper, binHigh) - Math.max(lower, binLow);
      if (overlap > 0) {
        power += (overlap / binWidth) * dbToPower(spectrumDb[k]);
      }
    }
    out[b] = power;
  }
  return out;
}

/** Linear interpolation on a log-frequency axis over sorted [freq, value] points. */
export function interpolateLogFrequency(points: ReadonlyArray<readonly [number, number]>, frequency: number): number {
  if (points.length === 0) return 0;
  if (frequency <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (frequency >= last[0]) return last[1];

  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= frequency) lo = mid;
    else hi = mid;
  }
  const [f0, v0] = points[lo];
  const [f1, v1] = points[hi];
  const t = Math.log(frequency / f0) / Math.log(f1 / f0);
  return v0 + t * (v1 - v0);
}

export const formatFrequency = (frequency: number) =>
  frequency >= 1000
    ? `${Number((frequency / 1000).toFixed(2))} kHz`
    : `${Number(frequency.toFixed(frequency < 100 ? 1 : 0))} Hz`;
