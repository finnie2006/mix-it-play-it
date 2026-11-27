/**
 * Biquad filter magnitude responses (Robert Bristow-Johnson's Audio EQ
 * Cookbook), used to predict the effect of suggested EQ moves.
 */

export type EqFilterType = 'peak' | 'lowShelf' | 'highShelf' | 'highPass';

export interface EqFilter {
  type: EqFilterType;
  frequency: number;
  gainDb: number;
  q: number;
}

const SAMPLE_RATE = 48000;

interface Coefficients {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

function coefficients({ type, frequency, gainDb, q }: EqFilter): Coefficients {
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  switch (type) {
    case 'peak':
      return { b0: 1 + alpha * A, b1: -2 * cos, b2: 1 - alpha * A, a0: 1 + alpha / A, a1: -2 * cos, a2: 1 - alpha / A };
    case 'lowShelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      return {
        b0: A * (A + 1 - (A - 1) * cos + s),
        b1: 2 * A * (A - 1 - (A + 1) * cos),
        b2: A * (A + 1 - (A - 1) * cos - s),
        a0: A + 1 + (A - 1) * cos + s,
        a1: -2 * (A - 1 + (A + 1) * cos),
        a2: A + 1 + (A - 1) * cos - s,
      };
    }
    case 'highShelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      return {
        b0: A * (A + 1 + (A - 1) * cos + s),
        b1: -2 * A * (A - 1 + (A + 1) * cos),
        b2: A * (A + 1 + (A - 1) * cos - s),
        a0: A + 1 - (A - 1) * cos + s,
        a1: 2 * (A - 1 - (A + 1) * cos),
        a2: A + 1 - (A - 1) * cos - s,
      };
    }
    case 'highPass':
      return { b0: (1 + cos) / 2, b1: -(1 + cos), b2: (1 + cos) / 2, a0: 1 + alpha, a1: -2 * cos, a2: 1 - alpha };
  }
}

/** Magnitude response in dB of a single filter at `frequency`. */
export function filterResponseDb(filter: EqFilter, frequency: number): number {
  const { b0, b1, b2, a0, a1, a2 } = coefficients(filter);
  const w = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);

  const numRe = b0 + b1 * cos1 + b2 * cos2;
  const numIm = -(b1 * sin1 + b2 * sin2);
  const denRe = a0 + a1 * cos1 + a2 * cos2;
  const denIm = -(a1 * sin1 + a2 * sin2);

  const magnitudeSquared = (numRe ** 2 + numIm ** 2) / (denRe ** 2 + denIm ** 2);
  return 10 * Math.log10(magnitudeSquared);
}

export const filtersResponseDb = (filters: EqFilter[], frequency: number) =>
  filters.reduce((sum, filter) => sum + filterResponseDb(filter, frequency), 0);

/** Q of a peaking filter whose bandwidth spans `octaves` octaves. */
export const qFromOctaves = (octaves: number) => Math.sqrt(2 ** octaves) / (2 ** octaves - 1);
