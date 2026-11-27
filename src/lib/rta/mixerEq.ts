/**
 * X Air (XR12/16/18, X18) parametric EQ over OSC.
 *
 * Main LR and the six buses have a 6-band EQ. The mixer uses normalised 0..1
 * floats; the scales below were checked against an XR18:
 *   frequency 20 Hz .. 20 kHz, logarithmic, 201 steps
 *   gain      -15 .. +15 dB, linear, 0.25 dB steps
 *   Q         10 .. 0.3, logarithmic, 72 steps
 *   type      0 LCut, 1 LShv, 2 PEQ, 3 VEQ, 4 HShv, 5 HCut
 */
import { EqFilter } from './eq';

export type MixerEqTarget = 'lr' | `bus${1 | 2 | 3 | 4 | 5 | 6}`;

export const MIXER_EQ_TARGETS: { id: MixerEqTarget; label: string }[] = [
  { id: 'lr', label: 'Main LR' },
  ...([1, 2, 3, 4, 5, 6] as const).map(n => ({ id: `bus${n}` as MixerEqTarget, label: `Bus ${n}` })),
];

export const MIXER_EQ_BANDS = 6;
export const EQ_TYPE_PEQ = 2;

const F_MIN = 20;
const F_MAX = 20000;
const F_STEPS = 200;
const G_RANGE = 15;
const G_STEPS = 120;
const Q_MAX = 10;
const Q_MIN = 0.3;
const Q_STEPS = 71;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const quantize = (x: number, steps: number) => Math.round(clamp01(x) * steps) / steps;

export const encodeFrequency = (hz: number) => quantize(Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN), F_STEPS);
export const decodeFrequency = (x: number) => F_MIN * (F_MAX / F_MIN) ** x;
export const encodeGain = (db: number) => quantize((db + G_RANGE) / (2 * G_RANGE), G_STEPS);
export const decodeGain = (x: number) => x * 2 * G_RANGE - G_RANGE;
export const encodeQ = (q: number) => quantize(Math.log(q / Q_MAX) / Math.log(Q_MIN / Q_MAX), Q_STEPS);
export const decodeQ = (x: number) => Q_MAX * (Q_MIN / Q_MAX) ** x;

export const eqPrefix = (target: MixerEqTarget) => (target === 'lr' ? '/lr/eq' : `/bus/${target.slice(3)}/eq`);

/** One band as the mixer stores it (normalised values). */
export interface MixerEqBand {
  type: number;
  f: number;
  g: number;
  q: number;
}

export interface MixerEqState {
  on: number;
  bands: MixerEqBand[];
}

/** Every OSC address that makes up the EQ of a target, in a fixed order. */
export function eqAddresses(target: MixerEqTarget): string[] {
  const prefix = eqPrefix(target);
  const addresses = [`${prefix}/on`];
  for (let b = 1; b <= MIXER_EQ_BANDS; b++) {
    for (const p of ['type', 'f', 'g', 'q']) addresses.push(`${prefix}/${b}/${p}`);
  }
  return addresses;
}

/** OSC messages (address + typed args) that set a target to `state`. */
export function eqMessages(target: MixerEqTarget, state: MixerEqState) {
  const prefix = eqPrefix(target);
  const messages = [{ address: `${prefix}/on`, args: [{ type: 'i', value: state.on }] }];
  state.bands.forEach((band, i) => {
    const b = `${prefix}/${i + 1}`;
    messages.push(
      { address: `${b}/type`, args: [{ type: 'i', value: band.type }] },
      { address: `${b}/f`, args: [{ type: 'f', value: band.f }] },
      { address: `${b}/g`, args: [{ type: 'f', value: band.g }] },
      { address: `${b}/q`, args: [{ type: 'f', value: band.q }] },
    );
  });
  return messages;
}

/**
 * Turns suggested filters into a full 6-band EQ. Bands without a suggestion are
 * set to 0 dB so nothing left over from before colours the result.
 */
export function planMixerEq(filters: EqFilter[]): MixerEqState {
  const peaks = filters.filter(f => f.type === 'peak').slice(0, MIXER_EQ_BANDS);
  const spread = [80, 250, 800, 2500, 6000, 12000]; // neutral positions for unused bands
  const bands: MixerEqBand[] = Array.from({ length: MIXER_EQ_BANDS }, (_, i) => {
    const filter = peaks[i];
    return filter
      ? { type: EQ_TYPE_PEQ, f: encodeFrequency(filter.frequency), g: encodeGain(filter.gainDb), q: encodeQ(filter.q) }
      : { type: EQ_TYPE_PEQ, f: encodeFrequency(spread[i]), g: encodeGain(0), q: encodeQ(2) };
  });
  return { on: 1, bands };
}

/** Reads a state from the values of eqAddresses(target), in that order. */
export function stateFromValues(values: number[]): MixerEqState {
  const bands: MixerEqBand[] = [];
  for (let b = 0; b < MIXER_EQ_BANDS; b++) {
    const [type, f, g, q] = values.slice(1 + b * 4, 5 + b * 4);
    bands.push({ type, f, g, q });
  }
  return { on: values[0], bands };
}

export function statesMatch(a: MixerEqState, b: MixerEqState, tolerance = 1e-3): boolean {
  if (a.on !== b.on) return false;
  return a.bands.every((band, i) => {
    const other = b.bands[i];
    return other && band.type === other.type
      && Math.abs(band.f - other.f) <= tolerance
      && Math.abs(band.g - other.g) <= tolerance
      && Math.abs(band.q - other.q) <= tolerance;
  });
}

const EQ_TYPE_NAMES = ['Low cut', 'Low shelf', 'PEQ', 'VEQ', 'High shelf', 'High cut'];

/** Human readable band, e.g. "PEQ 40 Hz -12.0 dB Q 1.0". */
export function describeBand(band: MixerEqBand): string {
  const f = decodeFrequency(band.f);
  const freq = f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`;
  const gain = decodeGain(band.g);
  return `${EQ_TYPE_NAMES[band.type] ?? 'Band'} ${freq} ${gain > 0 ? '+' : ''}${gain.toFixed(1)} dB Q ${decodeQ(band.q).toFixed(1)}`;
}
