import { interpolateLogFrequency } from './bands';

/**
 * Measurement-mic calibration data, as shipped with e.g. miniDSP UMIK-1/2 or
 * Behringer ECM8000 calibration files: one "frequency dB [phase]" pair per line.
 * The dB value is the mic's own deviation and is subtracted from measurements.
 */
export interface MicCalibration {
  name: string;
  points: Array<readonly [number, number]>;
  /** Sensitivity factor from the UMIK header, if present (informational) */
  sensitivityDb?: number;
}

const NUMBER_PAIR = /^\s*([+-]?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?)[\s,;]+([+-]?\d+(?:[.,]\d+)?(?:e[+-]?\d+)?)/i;
const SENS_FACTOR = /Sens\s*Factor\s*=\s*([+-]?\d+(?:\.\d+)?)/i;

export function parseCalibrationFile(name: string, contents: string): MicCalibration {
  const points: Array<readonly [number, number]> = [];
  let sensitivityDb: number | undefined;

  for (const line of contents.split(/\r\n|\r|\n/)) {
    const sens = SENS_FACTOR.exec(line);
    if (sens) {
      sensitivityDb = parseFloat(sens[1]);
      continue;
    }
    const match = NUMBER_PAIR.exec(line);
    if (!match) continue;

    const frequency = parseFloat(match[1].replace(',', '.'));
    const db = parseFloat(match[2].replace(',', '.'));
    if (frequency > 0 && Number.isFinite(db)) {
      points.push([frequency, db]);
    }
  }

  if (points.length < 2) {
    throw new Error('No frequency/dB pairs found. Expected lines like "1000.0  0.25".');
  }

  points.sort((a, b) => a[0] - b[0]);
  return { name, points, sensitivityDb };
}

export const calibrationOffset = (calibration: MicCalibration | null, frequency: number) =>
  calibration ? interpolateLogFrequency(calibration.points, frequency) : 0;
