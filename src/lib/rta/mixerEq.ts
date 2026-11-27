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

export const EQ_TYPE_LOW_CUT = 0;
export const EQ_TYPE_HIGH_CUT = 5;

export interface MixerEqPlan {
  state: MixerEqState;
  /** Suggestions that were not applied: outside the low/high cut, or no free band left */
  skipped: EqFilter[];
  /** Suggestions added to a band that was already there (same region) */
  merged: EqFilter[];
  /** Low cut that was kept on this output, in Hz */
  lowCutHz: number | null;
  highCutHz: number | null;
}

/** Suggestions within this distance of an existing peaking band are added to it. */
const MERGE_OCTAVES = 1 / 3;
const isPeaking = (band: MixerEqBand) => band.type === EQ_TYPE_PEQ || band.type === 3;

/**
 * Adds suggested filters to the EQ that is on the output now (`current`).
 *
 * The suggestion comes from a measurement made with that EQ active, so it is a
 * correction on top of it: a suggestion near an existing peaking band changes
 * that band's gain, others go into bands that are at 0 dB. Re-measuring and
 * applying again therefore refines the EQ instead of wiping earlier
 * corrections. Low and high cuts are never touched (they protect the
 * speakers, e.g. a low cut on tops that run with subs), and suggestions outside
 * them are skipped: on that output they would only fight the cut.
 * When the EQ is switched off, it was not part of the measurement, so its
 * bands (other than the cuts) are replaced.
 */
export function planMixerEq(filters: EqFilter[], current?: MixerEqState): MixerEqPlan {
  const spread = [80, 250, 800, 2500, 6000, 12000]; // neutral positions for unused bands
  const neutral = (i: number): MixerEqBand => ({ type: EQ_TYPE_PEQ, f: encodeFrequency(spread[i]), g: encodeGain(0), q: encodeQ(2) });
  const isCut = (band: MixerEqBand) => band.type === EQ_TYPE_LOW_CUT || band.type === EQ_TYPE_HIGH_CUT;
  const eqWasActive = current?.on === 1;

  const bands: MixerEqBand[] = Array.from({ length: MIXER_EQ_BANDS }, (_, i) => {
    const band = current?.bands[i];
    if (!band) return neutral(i);
    return isCut(band) || eqWasActive ? { ...band } : neutral(i);
  });

  const cutFrequencies = (type: number) => bands.filter(b => b.type === type).map(b => decodeFrequency(b.f));
  const lowCuts = cutFrequencies(EQ_TYPE_LOW_CUT);
  const highCuts = cutFrequencies(EQ_TYPE_HIGH_CUT);
  const lowCutHz = lowCuts.length ? Math.max(...lowCuts) : null;
  const highCutHz = highCuts.length ? Math.min(...highCuts) : null;

  const inRange = (f: EqFilter) =>
    (lowCutHz === null || f.frequency > lowCutHz) && (highCutHz === null || f.frequency < highCutHz);
  // Largest corrections first, so they get a band when bands run out
  const peaks = filters.filter(f => f.type === 'peak').sort((a, b) => Math.abs(b.gainDb) - Math.abs(a.gainDb));
  const skipped: EqFilter[] = peaks.filter(f => !inRange(f));
  const merged: EqFilter[] = [];
  const touched = new Set<number>();
  const isFlat = (band: MixerEqBand) => Math.abs(decodeGain(band.g)) < 0.125;

  for (const filter of peaks.filter(inRange)) {
    const distance = (band: MixerEqBand) => Math.abs(Math.log2(decodeFrequency(band.f) / filter.frequency));
    const near = bands
      .map((band, i) => ({ band, i }))
      .filter(({ band, i }) => !touched.has(i) && isPeaking(band) && !isFlat(band) && distance(band) <= MERGE_OCTAVES)
      .sort((a, b) => distance(a.band) - distance(b.band))[0];
    if (near) {
      const gain = Math.min(G_RANGE, Math.max(-G_RANGE, decodeGain(near.band.g) + filter.gainDb));
      bands[near.i] = { ...near.band, g: encodeGain(gain) };
      touched.add(near.i);
      merged.push(filter);
      continue;
    }
    const free = bands.findIndex((band, i) => !touched.has(i) && isPeaking(band) && isFlat(band));
    if (free < 0) {
      skipped.push(filter);
      continue;
    }
    bands[free] = { type: EQ_TYPE_PEQ, f: encodeFrequency(filter.frequency), g: encodeGain(filter.gainDb), q: encodeQ(filter.q) };
    touched.add(free);
  }

  skipped.sort((a, b) => a.frequency - b.frequency);
  return { state: { on: 1, bands }, skipped, merged, lowCutHz, highCutHz };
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
