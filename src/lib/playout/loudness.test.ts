import { describe, expect, it } from 'vitest';
import { integratedLoudness, kWeighting, normalizeGain } from './loudness';

const sine = (seconds: number, rate: number, amplitude: number, freq = 1000) => {
  const data = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < data.length; i++) data[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / rate);
  return data;
};

describe('integratedLoudness', () => {
  it('measures the EBU reference: a 0 dBFS 1 kHz sine in one channel is -3.01 LUFS', () => {
    const rate = 48000;
    const { lufs, peakDb } = integratedLoudness([sine(5, rate, 1), new Float32Array(5 * rate)], rate);
    expect(lufs).toBeCloseTo(-3.01, 1);
    expect(peakDb).toBeCloseTo(0, 1);
  });

  it('stays close at the 22.05 kHz analysis rate, and follows the level', () => {
    const rate = 22050;
    const loud = integratedLoudness([sine(5, rate, 1), sine(5, rate, 1)], rate).lufs;
    const quiet = integratedLoudness([sine(5, rate, 0.1), sine(5, rate, 0.1)], rate).lufs;
    expect(Math.abs(loud - 0)).toBeLessThan(0.3); // both channels: +3 dB
    expect(loud - quiet).toBeCloseTo(20, 1);
  });

  it('matches the BS.1770 filter coefficients at 48 kHz', () => {
    const [shelf, hp] = kWeighting(48000);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 10);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 10);
    expect(hp.a1).toBeCloseTo(-1.99004745483398, 10);
    expect(hp.a2).toBeCloseTo(0.99007225036621, 10);
  });

  it('ignores silence (gating) and reports silence as -Infinity', () => {
    const rate = 22050;
    const withGap = new Float32Array(10 * rate);
    withGap.set(sine(5, rate, 1));
    const tone = integratedLoudness([sine(5, rate, 1)], rate).lufs;
    // Only the few blocks that straddle the tone's end count with less: within 0.2 dB
    expect(Math.abs(integratedLoudness([withGap], rate).lufs - tone)).toBeLessThan(0.2);
    expect(integratedLoudness([new Float32Array(rate * 2)], rate).lufs).toBe(-Infinity);
  });
});

describe('normalizeGain', () => {
  it('turns loud tracks down and quiet ones up, within limits', () => {
    expect(normalizeGain(-9, -0.1)).toBe(-9);
    expect(normalizeGain(-21, -10)).toBe(3);
    expect(normalizeGain(-40, -20)).toBe(6); // max boost
    expect(normalizeGain(-22, -2)).toBe(1); // peak ceiling -1 dBFS
    expect(normalizeGain(-Infinity, -Infinity)).toBe(0);
  });
});
