import { describe, expect, it } from 'vitest';
import { BANDS, BAND_COUNT, formatFrequency, powerToDb, spectrumToBandPowers } from './bands';
import { parseCalibrationFile } from './calibration';
import { filterResponseDb, qFromOctaves } from './eq';
import { analyzeMeasurement, assessLiveInput } from './analysis';
import { TARGET_CURVES } from './targets';
import { decodeFrequency, decodeGain, decodeQ, encodeFrequency, encodeGain, encodeQ, planMixerEq } from './mixerEq';

const SAMPLE_RATE = 48000;
const FFT_SIZE = 16384;

const bandIndex = (nominal: number) => BANDS.findIndex(b => b.nominal === nominal);
const flatMeasurement = (level = -40) => new Array<number>(BAND_COUNT).fill(level);

describe('spectrumToBandPowers', () => {
  it('measures pink noise (power ∝ 1/f) as flat in 1/3-octave bands', () => {
    const bins = FFT_SIZE / 2;
    const binWidth = SAMPLE_RATE / FFT_SIZE;
    const spectrum = new Float32Array(bins);
    for (let k = 1; k < bins; k++) spectrum[k] = -10 * Math.log10(k * binWidth);

    const levels = Array.from(spectrumToBandPowers(spectrum, SAMPLE_RATE, FFT_SIZE), powerToDb);
    const analysed = levels.slice(bandIndex(31.5), bandIndex(16000) + 1);
    const spread = Math.max(...analysed) - Math.min(...analysed);

    expect(spread).toBeLessThan(0.5);
  });

  it('puts a pure tone in the band containing its frequency', () => {
    const spectrum = new Float32Array(FFT_SIZE / 2).fill(-Infinity);
    spectrum[Math.round(1000 / (SAMPLE_RATE / FFT_SIZE))] = 0;

    const powers = spectrumToBandPowers(spectrum, SAMPLE_RATE, FFT_SIZE);
    const loudest = powers.indexOf(Math.max(...powers));

    expect(BANDS[loudest].nominal).toBe(1000);
  });
});

describe('EQ filters', () => {
  it('peaking filter reaches its gain at the center frequency', () => {
    expect(filterResponseDb({ type: 'peak', frequency: 1000, gainDb: -6, q: 2 }, 1000)).toBeCloseTo(-6, 1);
  });

  it('converts bandwidth in octaves to Q', () => {
    expect(qFromOctaves(1)).toBeCloseTo(1.414, 2);
    expect(qFromOctaves(1 / 3)).toBeCloseTo(4.32, 1);
  });
});

describe('parseCalibrationFile', () => {
  it('reads UMIK-style files with a sensitivity header', () => {
    const cal = parseCalibrationFile(
      'umik.txt',
      '"Sens Factor =-1.378dB, SERNO: 7000000"\n10.054\t-2.4\n1000.0\t0.0\n20000.0  1.5\n',
    );
    expect(cal.sensitivityDb).toBeCloseTo(-1.378);
    expect(cal.points).toEqual([[10.054, -2.4], [1000, 0], [20000, 1.5]]);
  });

  it('reads files with old Mac (CR-only) line endings and a phase column, like the ECM999 file', () => {
    const cal = parseCalibrationFile(
      'ECM999 calibration file.TXT',
      '      Hz      dB    phase\n\n    11.7  -11.03    24.4\r    17.6   -0.62    11.8\r  1002.0    0.42    -5.0\r 20003.9   -1.91  -112.1',
    );
    expect(cal.points).toEqual([[11.7, -11.03], [17.6, -0.62], [1002, 0.42], [20003.9, -1.91]]);
  });

  it('rejects files without data', () => {
    expect(() => parseCalibrationFile('empty.txt', 'hello')).toThrow();
  });
});

describe('analyzeMeasurement', () => {
  const analyse = (levels: number[], extra: Partial<Parameters<typeof analyzeMeasurement>[0]> = {}) =>
    analyzeMeasurement({ bandLevelsDb: levels, target: TARGET_CURVES.flat, calibration: null, ...extra });

  it('rates a flat response as excellent and suggests no EQ', () => {
    const result = analyse(flatMeasurement());
    expect(result.rating).toBe('excellent');
    expect(result.peq).toHaveLength(0);
    expect(result.geq.every(g => g === 0)).toBe(true);
  });

  it('is independent of absolute level', () => {
    const levels = flatMeasurement(-55);
    levels[bandIndex(125)] += 8;
    expect(analyse(levels).deviations[bandIndex(125)]).toBeCloseTo(8, 5);
  });

  it('finds a room resonance and suggests a matching cut', () => {
    const levels = flatMeasurement();
    levels[bandIndex(100)] += 4;
    levels[bandIndex(125)] += 8;
    levels[bandIndex(160)] += 4;

    const result = analyse(levels);
    const cut = result.peq.find(f => f.frequency === 125);

    expect(result.findings.some(f => f.title.includes('Room resonance') || f.title.includes('Bass build-up'))).toBe(true);
    expect(cut?.gainDb).toBeLessThanOrEqual(-6);
    expect(Math.abs(result.correctedDeviations[bandIndex(125)]!)).toBeLessThan(2.5);
  });

  it('never boosts a narrow deep dip (cancellation)', () => {
    const levels = flatMeasurement();
    levels[bandIndex(200)] -= 14;

    const result = analyse(levels);

    expect(result.findings.some(f => f.title.includes('cancellation'))).toBe(true);
    expect(result.peq.some(f => f.gainDb > 0)).toBe(false);
    expect(result.geq[bandIndex(200)]).toBe(0);
  });

  it('treats a single-band dip as a cancellation (a narrow notch averaged over 1/3 octave)', () => {
    const levels = flatMeasurement();
    levels[bandIndex(200)] -= 5.5;

    const result = analyse(levels);
    expect(result.findings.some(f => f.title.includes('cancellation'))).toBe(true);
    expect(result.peq.some(f => f.gainDb > 0)).toBe(false);
  });

  it('never places two filters on the same frequency', () => {
    const levels = flatMeasurement();
    for (const f of [400, 500, 630]) levels[bandIndex(f)] -= 9;

    const frequencies = analyse(levels).peq.map(f => f.frequency);
    expect(new Set(frequencies).size).toBe(frequencies.length);
  });

  it('does not boost the roll-off at the edges of the usable range', () => {
    const levels = BANDS.map(b => -40 - 10 * Math.log10(1 + (45 / b.center) ** 4) + (b.center > 6000 ? -6 * Math.log2(b.center / 6000) : 0));

    const result = analyse(levels);
    expect(result.peq.filter(f => f.gainDb > 0)).toEqual([]);
    expect(result.geq[bandIndex(40)]).toBeLessThanOrEqual(0);
  });

  it('caps boosts for broad dips', () => {
    const levels = flatMeasurement();
    for (const f of [2000, 2500, 3150, 4000, 5000]) levels[bandIndex(f)] -= 7;

    const result = analyse(levels);
    expect(Math.max(...result.peq.map(f => f.gainDb))).toBeLessThanOrEqual(4);
    expect(Math.max(...result.geq)).toBeLessThanOrEqual(4);
  });

  it('detects limited bass extension and suggests a high-pass', () => {
    const levels = flatMeasurement();
    for (let i = 0; i < bandIndex(100); i++) levels[i] -= 15;

    const result = analyse(levels);
    expect(result.lowCutoffHz).toBe(100);
    expect(result.highPassHz).toBe(80);
    expect(result.findings.some(f => f.id === 'low-extension')).toBe(true);
  });

  it('ignores bands too close to the noise floor', () => {
    const levels = flatMeasurement(-40);
    const noise = flatMeasurement(-80);
    noise[bandIndex(40)] = -45;
    levels[bandIndex(40)] -= 20; // would look like a huge dip

    const result = analyse(levels, { noiseFloorDb: noise });
    expect(result.deviations[bandIndex(40)]).toBeNull();
    expect(result.findings.some(f => f.id === 'low-snr-bands')).toBe(true);
  });

  it('reports an unusable measurement when the midrange is buried in noise', () => {
    const result = analyse(flatMeasurement(-80), { noiseFloorDb: flatMeasurement(-78) });
    expect(result.summary.id).toBe('unusable');
  });

  it('measures overall tilt', () => {
    const levels = BANDS.map(b => -40 + 2 * Math.log2(b.center / 1000));
    expect(analyse(levels).tiltDbPerOctave).toBeCloseTo(2, 1);
  });
});

describe('sub-bass level', () => {
  it('blames the subwoofer level for a broad, strong lift below 125 Hz', () => {
    const levels = new Array<number>(BAND_COUNT).fill(-40);
    for (const f of [31.5, 40, 50, 63, 80]) levels[bandIndex(f)] = -25;
    const result = analyzeMeasurement({ bandLevelsDb: levels, target: TARGET_CURVES.flat, calibration: null });
    const finding = result.findings.find(f => f.title.startsWith('Too much sub-bass'));
    expect(finding?.actions[0]).toContain('turn the sub level down by about 15 dB');
  });

  it('still calls a narrow low peak a room resonance', () => {
    const levels = new Array<number>(BAND_COUNT).fill(-40);
    levels[bandIndex(50)] = -30;
    const result = analyzeMeasurement({ bandLevelsDb: levels, target: TARGET_CURVES.flat, calibration: null });
    expect(result.findings.some(f => f.title === 'Room resonance at 50 Hz')).toBe(true);
  });
});

describe('assessLiveInput', () => {
  const base = { inputActive: true, noiseActive: true, rmsDbfs: -25, peakDbfs: -12, snrDb: 30 };

  it('flags clipping first', () => {
    expect(assessLiveInput({ ...base, peakDbfs: -0.2 }).title).toBe('Input clipping');
  });

  it('flags a missing signal', () => {
    expect(assessLiveInput({ ...base, rmsDbfs: -90, peakDbfs: -80 }).severity).toBe('critical');
  });

  it('flags poor SNR', () => {
    expect(assessLiveInput({ ...base, snrDb: 8 }).severity).toBe('warning');
  });

  it('is ready with a healthy signal', () => {
    const status = assessLiveInput(base);
    expect(status.severity).toBe('success');
    expect(status.readyToMeasure).toBe(true);
  });
});

describe('formatFrequency', () => {
  it('formats band labels', () => {
    expect(formatFrequency(31.5)).toBe('31.5 Hz');
    expect(formatFrequency(125)).toBe('125 Hz');
    expect(formatFrequency(1250)).toBe('1.25 kHz');
    expect(formatFrequency(16000)).toBe('16 kHz');
  });
});

describe('X Air EQ scaling', () => {
  // Values read from a real XR18
  it('matches the mixer for frequency, gain and Q', () => {
    expect(decodeFrequency(0.49)).toBeCloseTo(590, -1);
    expect(encodeFrequency(1000)).toBeCloseTo(0.565, 3);
    expect(decodeGain(0.4583333)).toBeCloseTo(-1.25, 2);
    expect(encodeGain(-12)).toBeCloseTo(0.1, 5);
    expect(encodeQ(2)).toBeCloseTo(0.4647887, 5);
    expect(encodeQ(10)).toBe(0);
    expect(encodeQ(0.3)).toBe(1);
  });

  it('round-trips within one mixer step', () => {
    for (const hz of [31.5, 40, 200, 4000]) expect(decodeFrequency(encodeFrequency(hz)) / hz).toBeCloseTo(1, 1);
    expect(decodeGain(encodeGain(-3.5))).toBeCloseTo(-3.5, 5);
    expect(decodeQ(encodeQ(4.3))).toBeCloseTo(4.3, 0);
  });

  it('fills unused bands with 0 dB so old settings do not linger', () => {
    const { state } = planMixerEq([{ type: 'peak', frequency: 40, gainDb: -12, q: 1 }]);
    expect(state.on).toBe(1);
    expect(state.bands).toHaveLength(6);
    expect(state.bands.slice(1).every(b => b.type === 2 && b.g === 0.5)).toBe(true);
  });
});
