import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeGain, eqAddresses, planMixerEq } from '@/lib/rta/mixerEq';

/** A mixer that stores what it is sent and answers queries, like an XR18 over the bridge. */
const mixer = vi.hoisted(() => ({
  values: new Map<string, number>(),
  answers: true,
  /** Simulates the mixer rounding/ignoring a value */
  tamper: null as null | ((address: string, value: number) => number),
}));

vi.mock('./bridgeClient', () => ({
  bridgeClient: {
    send(message: { address: string; args: { value: number }[] }) {
      const value = message.args[0].value;
      mixer.values.set(message.address, mixer.tamper ? mixer.tamper(message.address, value) : value);
      return true;
    },
    async request(message: { address: string }) {
      if (!mixer.answers || !mixer.values.has(message.address)) throw new Error('No reply');
      return { type: 'osc', address: message.address, args: [{ value: mixer.values.get(message.address) }] };
    },
  },
}));

const { applyMixerEq, getEqBackup, readMixerEq, restoreMixerEq } = await import('./mixerEqService');

// What the user's Main LR looked like: low cut + gentle cuts + high shelf
const ORIGINAL = [1, 0, 0.225, 0.5, 0.2394, 2, 0.32, 0.45, 0.3944, 2, 0.49, 0.4583, 0.4366, 2, 0.735, 0.4917, 0.5352, 2, 0.83, 0.4417, 0.3944, 4, 0.905, 0.5167, 0.4648];
const suggestion = planMixerEq([
  { type: 'peak', frequency: 40, gainDb: -12, q: 1 },
  { type: 'peak', frequency: 200, gainDb: -3.5, q: 4.3 },
]).state;

beforeEach(() => {
  mixer.values.clear();
  mixer.answers = true;
  mixer.tamper = null;
  eqAddresses('lr').forEach((address, i) => mixer.values.set(address, ORIGINAL[i]));
});

describe('applying EQ to the mixer', () => {
  it('writes the suggestion and can put the original back exactly', async () => {
    await applyMixerEq('lr', suggestion);
    expect(await readMixerEq('lr')).toEqual(suggestion);

    await restoreMixerEq('lr');
    expect(eqAddresses('lr').map(a => mixer.values.get(a))).toEqual(ORIGINAL);
    expect(getEqBackup('lr')).toBeNull();
  });

  it('keeps the original backup when applying twice', async () => {
    await applyMixerEq('lr', suggestion);
    await applyMixerEq('lr', planMixerEq([{ type: 'peak', frequency: 100, gainDb: -2, q: 2 }]).state);
    await restoreMixerEq('lr');
    expect(eqAddresses('lr').map(a => mixer.values.get(a))).toEqual(ORIGINAL);
  });

  it('writes nothing when the current EQ cannot be read', async () => {
    mixer.answers = false;
    await expect(applyMixerEq('lr', suggestion)).rejects.toThrow('did not answer');
    expect(eqAddresses('lr').map(a => mixer.values.get(a))).toEqual(ORIGINAL);
    expect(getEqBackup('lr')).toBeNull();
  });

  it('reports when the mixer ends up with different values', async () => {
    mixer.tamper = (address, value) => (address.endsWith('/g') ? 0.5 : value);
    await expect(applyMixerEq('lr', suggestion)).rejects.toThrow('different EQ values');
    expect(getEqBackup('lr')).not.toBeNull(); // the original can still be restored
  });

  it('keeps the low cut on the tops and skips suggestions below it', async () => {
    const current = await readMixerEq('lr');
    const plan = planMixerEq([
      { type: 'peak', frequency: 31.5, gainDb: -2.5, q: 4.3 },
      { type: 'peak', frequency: 40, gainDb: -12, q: 1 },
      { type: 'peak', frequency: 63, gainDb: -3, q: 4.3 },
      { type: 'peak', frequency: 200, gainDb: -3.5, q: 4.3 },
      { type: 'peak', frequency: 4000, gainDb: -2, q: 2.1 },
    ], current);
    expect(Math.round(plan.lowCutHz!)).toBe(95);
    expect(plan.skipped.map(f => f.frequency)).toEqual([31.5, 40, 63]);

    await applyMixerEq('lr', plan.state);
    // Band 1 is still exactly the user's low cut
    expect(['/lr/eq/1/type', '/lr/eq/1/f', '/lr/eq/1/g', '/lr/eq/1/q'].map(a => mixer.values.get(a))).toEqual([0, 0.225, 0.5, 0.2394]);
    // The measurement included the existing bands, so the corrections are added to them
    expect(plan.merged.map(f => f.frequency)).toEqual([200, 4000]);
    expect(decodeGain(mixer.values.get('/lr/eq/2/g')!)).toBeCloseTo(-5, 1); // -1.5 @ 182 Hz  + -3.5
    expect(decodeGain(mixer.values.get('/lr/eq/4/g')!)).toBeCloseTo(-2.25, 1); // -0.25 @ 3.2 kHz + -2
    expect(mixer.values.get('/lr/eq/6/type')).toBe(4); // the high shelf is left alone
  });

  it('refines an EQ it applied before instead of wiping it', async () => {
    const applied = planMixerEq([
      { type: 'peak', frequency: 200, gainDb: -2.5, q: 4.3 },
      { type: 'peak', frequency: 630, gainDb: -2.5, q: 4.3 },
      { type: 'peak', frequency: 6300, gainDb: -4, q: 1 },
      { type: 'peak', frequency: 16000, gainDb: -4, q: 4.3 },
    ], await readMixerEq('lr'));
    // A re-measurement with that EQ on only finds a small remainder
    const refined = planMixerEq([
      { type: 'peak', frequency: 40, gainDb: -7, q: 4.3 },
      { type: 'peak', frequency: 3150, gainDb: -2, q: 4.3 },
    ], applied.state);
    const gains = (state: typeof applied.state) => state.bands.map(b => Number(decodeGain(b.g).toFixed(2)));
    const before = gains(applied.state);
    const after = gains(refined.state);
    expect(refined.skipped.map(f => f.frequency)).toEqual([40]);
    // Only the band nearest 3.15 kHz changed, by -2 dB; every earlier correction is still there
    const changed = after.map((g, i) => g - before[i]).filter(d => d !== 0);
    expect(changed).toEqual([-2]);
  });

  it('replaces the bands when the EQ was off during the measurement', () => {
    const off = { on: 0, bands: [
      { type: 0, f: 0.225, g: 0.5, q: 0.2394 },
      ...Array.from({ length: 5 }, () => ({ type: 2, f: 0.5, g: 0.4, q: 0.4 })),
    ] };
    const plan = planMixerEq([{ type: 'peak', frequency: 1000, gainDb: -3, q: 2 }], off);
    expect(plan.state.on).toBe(1);
    expect(plan.state.bands[0]).toEqual(off.bands[0]);
    expect(plan.state.bands.slice(1).map(b => Number(decodeGain(b.g).toFixed(2))).sort()).toEqual([-3, 0, 0, 0, 0]);
  });

  it('only touches the selected bus', async () => {
    eqAddresses('bus3').forEach(address => mixer.values.set(address, 0));
    await applyMixerEq('bus3', suggestion);
    expect(mixer.values.get('/bus/3/eq/1/g')).toBeCloseTo(0.1); // -12 dB
    expect(eqAddresses('lr').map(a => mixer.values.get(a))).toEqual(ORIGINAL);
  });
});
