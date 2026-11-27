import { interpolateLogFrequency } from './bands';

export type TargetCurveId = 'flat' | 'house' | 'speech';

export interface TargetCurve {
  id: TargetCurveId;
  name: string;
  description: string;
  /** [frequency Hz, dB] points, interpolated on a log-frequency axis */
  points: ReadonlyArray<readonly [number, number]>;
}

export const TARGET_CURVES: Record<TargetCurveId, TargetCurve> = {
  flat: {
    id: 'flat',
    name: 'Flat (reference)',
    description: 'Neutral response for near-field studio monitors and mixing.',
    points: [[20, 0], [20000, 0]],
  },
  house: {
    id: 'house',
    name: 'House curve (room)',
    description: 'Gentle bass lift and treble tilt that sounds natural in a furnished room.',
    points: [[20, 3], [40, 3], [100, 2], [1000, 0], [10000, -2.5], [20000, -4]],
  },
  speech: {
    id: 'speech',
    name: 'Speech / talkback',
    description: 'Rolled-off lows for intelligible voice monitoring and talkback speakers.',
    points: [[20, -12], [63, -8], [125, -2], [200, 0], [5000, 0], [12500, -3], [20000, -6]],
  },
};

export const targetLevel = (curve: TargetCurve, frequency: number) =>
  interpolateLogFrequency(curve.points, frequency);
