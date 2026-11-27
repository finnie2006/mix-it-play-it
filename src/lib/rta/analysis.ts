/**
 * Turns a 1/3-octave measurement into actionable feedback: how far the
 * response deviates from the target, what is probably causing it, and which
 * EQ moves (X-Air PEQ / 31-band GEQ) or acoustic fixes will help.
 */
import { BANDS, BAND_COUNT, formatFrequency } from './bands';
import { calibrationOffset, MicCalibration } from './calibration';
import { EqFilter, filtersResponseDb, qFromOctaves } from './eq';
import { TargetCurve, targetLevel } from './targets';

export type Severity = 'critical' | 'warning' | 'info' | 'success';

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  actions: string[];
  frequency?: number;
}

export type FlatnessRating = 'excellent' | 'good' | 'fair' | 'poor';

export interface AnalysisInput {
  /** Averaged band levels of the measurement (dB, 31 bands) */
  bandLevelsDb: number[];
  /** Ambient noise band levels captured with the test signal off */
  noiseFloorDb?: number[] | null;
  /** Individual measurement positions, used to judge position dependency */
  positionsDb?: number[][];
  target: TargetCurve;
  calibration: MicCalibration | null;
}

export interface AnalysisResult {
  /** Deviation from target per band in dB; null when unreliable or outside the analysed range */
  deviations: (number | null)[];
  /** Deviation after applying the suggested PEQ */
  correctedDeviations: (number | null)[];
  /** Target curve in measurement units (aligned to the measurement), for chart overlays */
  alignedTargetDb: number[];
  /** Usable bandwidth (-6 dB points relative to target) */
  lowCutoffHz: number;
  highCutoffHz: number;
  tiltDbPerOctave: number;
  rmsDeviationDb: number;
  rating: FlatnessRating;
  bandsWithinTolerance: number;
  bandsAnalysed: number;
  /** Overall verdict */
  summary: Finding;
  /** Specific problems and suggestions, most severe first */
  findings: Finding[];
  peq: EqFilter[];
  /** Suggested 31-band GEQ gains in dB */
  geq: number[];
  highPassHz: number | null;
}

export const TOLERANCE_DB = 3;
const MIN_SNR_DB = 10;
const MAX_CUT_DB = -12;
const MAX_BOOST_DB = 4;
const MAX_PEQ_BANDS = 6;
const MIN_CUT_DB = 2;
const MIN_BOOST_DB = 3;
/** Bands at each end of the usable range that are part of the speaker's roll-off */
const EDGE_BANDS = 2;

// Analysed range: 31.5 Hz .. 16 kHz. 20/25 Hz and 20 kHz are rarely reproducible or measurable.
const FIRST_BAND = 2;
const LAST_BAND = 29;

const bandIndex = (nominal: number) => BANDS.findIndex(b => b.nominal === nominal);
const REFERENCE_LOW = bandIndex(250);
const REFERENCE_HIGH = bandIndex(4000);

const round = (value: number, step: number) => Math.round(value / step) * step;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const fmtDb = (db: number) => `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;

/** Mean SNR across the 250 Hz – 4 kHz reference bands. */
export function midbandSnrDb(levelsDb: number[], noiseFloorDb: number[]): number {
  const snr: number[] = [];
  for (let i = REFERENCE_LOW; i <= REFERENCE_HIGH; i++) snr.push(levelsDb[i] - noiseFloorDb[i]);
  return mean(snr);
}

export function analyzeMeasurement(input: AnalysisInput): AnalysisResult {
  const { bandLevelsDb, noiseFloorDb, positionsDb = [], target, calibration } = input;
  const findings: Finding[] = [];

  const corrected = BANDS.map((band, i) => bandLevelsDb[i] - calibrationOffset(calibration, band.center));
  const targetDb = BANDS.map(band => targetLevel(target, band.center));
  const reliable = BANDS.map((_, i) =>
    i >= FIRST_BAND && i <= LAST_BAND && (!noiseFloorDb || bandLevelsDb[i] - noiseFloorDb[i] >= MIN_SNR_DB),
  );

  // Align target to the measurement using the midrange, where rooms behave best
  const referenceDiffs: number[] = [];
  for (let i = REFERENCE_LOW; i <= REFERENCE_HIGH; i++) {
    if (reliable[i]) referenceDiffs.push(corrected[i] - targetDb[i]);
  }

  if (referenceDiffs.length < 4) {
    return unusableResult(targetDb, bandLevelsDb);
  }

  const offset = mean(referenceDiffs);
  const alignedTargetDb = targetDb.map((t, i) => t + offset + calibrationOffset(calibration, BANDS[i].center));
  const rawDeviation = corrected.map((c, i) => c - targetDb[i] - offset);

  // Usable bandwidth: where the response stays within 6 dB of target
  const within6 = (i: number) => reliable[i] && rawDeviation[i] > -6;
  let lowIdx = FIRST_BAND;
  while (lowIdx < REFERENCE_LOW && !(within6(lowIdx) && within6(lowIdx + 1))) lowIdx++;
  let highIdx = LAST_BAND;
  while (highIdx > REFERENCE_HIGH && !(within6(highIdx) && within6(highIdx - 1))) highIdx--;

  const inRange = (i: number) => reliable[i] && i >= lowIdx && i <= highIdx;
  const deviations = rawDeviation.map((d, i) => (inRange(i) ? d : null));
  const analysed = deviations.map((d, i) => ({ d, i })).filter((x): x is { d: number; i: number } => x.d !== null);

  // Flatness statistics
  const rmsDeviationDb = Math.sqrt(mean(analysed.map(x => x.d ** 2)));
  const bandsWithinTolerance = analysed.filter(x => Math.abs(x.d) <= TOLERANCE_DB).length;
  const rating: FlatnessRating =
    rmsDeviationDb <= 2 ? 'excellent' : rmsDeviationDb <= 3.5 ? 'good' : rmsDeviationDb <= 5 ? 'fair' : 'poor';

  // Overall tilt (least squares slope vs. octaves) over 100 Hz – 10 kHz
  const tiltPoints = analysed.filter(x => BANDS[x.i].nominal >= 100 && BANDS[x.i].nominal <= 10000);
  const tiltDbPerOctave = slope(tiltPoints.map(x => [Math.log2(BANDS[x.i].center / 1000), x.d]));

  // Bands at the ends of the usable range are the speaker's natural roll-off: never boost them
  const isEdge = (i: number) => i < lowIdx + EDGE_BANDS || i > highIdx - EDGE_BANDS;
  const regions = findRegions(deviations).filter(r => r.sign > 0 || !regionWithin(r, isEdge));

  // Narrow dips are acoustic cancellations: EQ cannot fix them. A narrow notch
  // averaged over a 1/3-octave band shows up as a single band 5+ dB down.
  const cancellation = new Array<boolean>(BAND_COUNT).fill(false);
  for (const region of regions) {
    const depth = Math.min(...region.values);
    const isCancellation = region.sign < 0 && ((region.width === 1 && depth <= -5) || (region.width <= 2 && depth <= -8));
    if (isCancellation) {
      for (let i = region.start; i <= region.end; i++) cancellation[i] = true;
    }
  }

  const boostable = deviations.map((_, i) => !cancellation[i] && !isEdge(i));
  const peq = planParametricEq(deviations, boostable);
  const correctedDeviations = deviations.map((d, i) =>
    d === null ? null : d + filtersResponseDb(peq, BANDS[i].center),
  );

  const geq = deviations.map((d, i) =>
    d === null ? 0 : clamp(round(-d, 0.5), MAX_CUT_DB, boostable[i] ? MAX_BOOST_DB : 0),
  );

  const lowCutoffHz = BANDS[lowIdx].nominal;
  const highCutoffHz = BANDS[highIdx].nominal;
  const wantsFullRange = target.id !== 'speech';
  const highPassHz = wantsFullRange && lowCutoffHz >= 50 ? Math.round(lowCutoffHz * 0.8) : null;

  // ---- Findings ----------------------------------------------------------

  const summary = overallFinding(rating, rmsDeviationDb, bandsWithinTolerance, analysed.length, lowCutoffHz, highCutoffHz);

  for (const region of regions) {
    findings.push(regionFinding(region, cancellation[region.peakIndex], peq));
  }

  if (Math.abs(tiltDbPerOctave) >= 1) {
    findings.push(tiltFinding(tiltDbPerOctave));
  }

  if (wantsFullRange && lowCutoffHz >= 80) {
    findings.push({
      id: 'low-extension',
      severity: 'warning',
      title: `Limited bass extension (−6 dB at ${formatFrequency(lowCutoffHz)})`,
      detail: 'The speakers stop reproducing bass well below this point. Boosting below it only adds distortion and eats headroom.',
      actions: [
        `Set a high-pass (low cut) at about ${formatFrequency(highPassHz ?? lowCutoffHz)} on the bus feeding these speakers.`,
        'Add a subwoofer if full-range playback is required.',
      ],
      frequency: lowCutoffHz,
    });
  }

  if (highCutoffHz <= 8000) {
    findings.push({
      id: 'high-extension',
      severity: 'warning',
      title: `Treble rolls off above ${formatFrequency(highCutoffHz)}`,
      detail: 'A steep high-frequency roll-off is usually caused by tweeter aim or mic orientation rather than the speaker itself.',
      actions: [
        'Aim the tweeters at ear height towards the listening position.',
        'Point the measurement mic at the speakers (0°), unless your calibration file is for 90°.',
        calibration ? 'Check that the loaded calibration file matches this mic.' : 'Load the calibration file for your measurement mic.',
      ],
      frequency: highCutoffHz,
    });
  }

  const unreliableCount = BANDS.filter((_, i) => i >= FIRST_BAND && i <= LAST_BAND && !reliable[i]).length;
  if (noiseFloorDb && unreliableCount > 0) {
    findings.push({
      id: 'low-snr-bands',
      severity: 'info',
      title: `${unreliableCount} band${unreliableCount > 1 ? 's' : ''} ignored due to background noise`,
      detail: `These bands were less than ${MIN_SNR_DB} dB above the noise floor and were excluded from the analysis.`,
      actions: ['Raise the pink noise level, or reduce background noise (air-conditioning, computers) and re-measure.'],
    });
  }

  const spread = positionSpreadDb(positionsDb);
  if (spread !== null && spread.lowFrequency >= 4) {
    findings.push({
      id: 'position-dependency',
      severity: 'info',
      title: 'Bass response changes strongly between positions',
      detail: `Low-frequency bands vary by ${spread.lowFrequency.toFixed(1)} dB on average between positions. These are room modes: EQ can only correct the average.`,
      actions: ['Prioritise acoustic treatment (bass traps) and speaker placement over large low-frequency EQ moves.'],
    });
  } else if (positionsDb.length === 1) {
    findings.push({
      id: 'single-position',
      severity: 'info',
      title: 'Measured at a single position',
      detail: 'A single position over-emphasises local reflections and room modes.',
      actions: ['Capture 3–5 positions around the listening spot (30–50 cm apart) for a reliable average before applying EQ.'],
    });
  }

  if (!calibration) {
    findings.push({
      id: 'no-calibration',
      severity: 'info',
      title: 'No mic calibration loaded',
      detail: 'Uncalibrated measurement mics can be off by several dB above 10 kHz and below 40 Hz.',
      actions: ['Load the calibration file (.txt/.cal) that came with your measurement mic.'],
    });
  }

  findings.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

  return {
    deviations,
    correctedDeviations,
    alignedTargetDb,
    lowCutoffHz,
    highCutoffHz,
    tiltDbPerOctave,
    rmsDeviationDb,
    rating,
    bandsWithinTolerance,
    bandsAnalysed: analysed.length,
    summary,
    findings,
    peq,
    geq,
    highPassHz,
  };
}

// ---- Live input coaching ---------------------------------------------------

export interface LiveInputState {
  inputActive: boolean;
  noiseActive: boolean;
  rmsDbfs: number;
  peakDbfs: number;
  /** Midband SNR, available once a noise floor has been captured */
  snrDb: number | null;
}

export interface LiveStatus {
  severity: Severity;
  title: string;
  detail: string;
  readyToMeasure: boolean;
}

export function assessLiveInput({ inputActive, noiseActive, rmsDbfs, peakDbfs, snrDb }: LiveInputState): LiveStatus {
  if (!inputActive) {
    return { severity: 'info', title: 'Measurement mic off', detail: 'Start the measurement mic input to begin.', readyToMeasure: false };
  }
  if (peakDbfs >= -1) {
    return {
      severity: 'critical',
      title: 'Input clipping',
      detail: 'The mic signal hits 0 dBFS. Lower the mic preamp gain or the pink noise level.',
      readyToMeasure: false,
    };
  }
  if (rmsDbfs < -70) {
    return {
      severity: 'critical',
      title: 'No signal from measurement mic',
      detail: 'Check the selected input device and channel, and enable 48 V phantom power for condenser measurement mics.',
      readyToMeasure: false,
    };
  }
  if (!noiseActive) {
    return {
      severity: 'info',
      title: 'Mic is live — start the pink noise',
      detail: 'Optionally capture the noise floor first (pink noise off), then start pink noise to measure the system.',
      readyToMeasure: false,
    };
  }
  if (rmsDbfs < -45) {
    return {
      severity: 'warning',
      title: 'Input level low',
      detail: `Mic level is ${rmsDbfs.toFixed(0)} dBFS. Aim for −35 to −15 dBFS by raising the mic gain or pink noise level.`,
      readyToMeasure: true,
    };
  }
  if (snrDb !== null && snrDb < 15) {
    return {
      severity: 'warning',
      title: 'Pink noise barely above room noise',
      detail: `Only ${snrDb.toFixed(0)} dB above the noise floor. Raise the pink noise level for at least 15–20 dB SNR.`,
      readyToMeasure: true,
    };
  }
  if (peakDbfs > -6) {
    return {
      severity: 'warning',
      title: 'Input level high',
      detail: 'Peaks are close to clipping. Leave some headroom by lowering the mic gain slightly.',
      readyToMeasure: true,
    };
  }
  return {
    severity: 'success',
    title: 'Signal good — ready to measure',
    detail: 'Place the mic at the listening position, ear height, pointing at the speakers, and capture a measurement.',
    readyToMeasure: true,
  };
}

// ---- Helpers --------------------------------------------------------------

interface Region {
  start: number;
  end: number;
  width: number;
  sign: 1 | -1;
  peakIndex: number;
  peakDb: number;
  values: number[];
}

/** Contiguous runs of bands deviating beyond tolerance in the same direction. */
function findRegions(deviations: (number | null)[]): Region[] {
  const regions: Region[] = [];
  let current: Region | null = null;

  for (let i = 0; i < deviations.length; i++) {
    const d = deviations[i];
    const sign = d === null || Math.abs(d) <= TOLERANCE_DB ? 0 : d > 0 ? 1 : -1;
    if (current && d !== null && sign === current.sign) {
      current.end = i;
      current.width++;
      current.values.push(d);
      if (Math.abs(d) > Math.abs(current.peakDb)) {
        current.peakIndex = i;
        current.peakDb = d;
      }
      continue;
    }
    if (current) regions.push(current);
    current = d === null || sign === 0 ? null : { start: i, end: i, width: 1, sign, peakIndex: i, peakDb: d, values: [d] };
  }
  if (current) regions.push(current);
  return regions;
}

/**
 * Greedy PEQ planner: repeatedly places a filter on the largest remaining
 * deviation, sized to the width of that region, and re-evaluates the residual
 * using the real biquad response. Each band gets at most one filter, boosts
 * are capped and only allowed where `boostable` is set.
 */
function planParametricEq(deviations: (number | null)[], boostable: boolean[]): EqFilter[] {
  const residual = deviations.map(d => d ?? 0);
  const available = deviations.map(d => d !== null);
  const filters: EqFilter[] = [];

  // Cutting peaks is safer and more effective than boosting, so dips weigh less
  const weight = (i: number) => {
    if (!available[i]) return -Infinity;
    if (residual[i] >= MIN_CUT_DB) return residual[i];
    if (residual[i] <= -MIN_BOOST_DB && boostable[i]) return -residual[i] * 0.75;
    return -Infinity;
  };

  for (let n = 0; n < MAX_PEQ_BANDS; n++) {
    let peak = -1;
    for (let i = 0; i < BAND_COUNT; i++) {
      if (weight(i) > (peak < 0 ? -Infinity : weight(peak))) peak = i;
    }
    if (peak < 0 || weight(peak) === -Infinity) break;

    const sign = Math.sign(residual[peak]);
    const half = Math.abs(residual[peak]) / 2;
    const belongsToRegion = (i: number) =>
      available[i] && (sign > 0 || boostable[i]) && Math.sign(residual[i]) === sign && Math.abs(residual[i]) >= half;
    let start = peak;
    let end = peak;
    while (start > 0 && belongsToRegion(start - 1)) start--;
    while (end < BAND_COUNT - 1 && belongsToRegion(end + 1)) end++;

    const filter: EqFilter = {
      type: 'peak',
      frequency: BANDS[peak].nominal,
      gainDb: clamp(round(-residual[peak], 0.5), MAX_CUT_DB, MAX_BOOST_DB),
      q: Number(clamp(qFromOctaves((end - start + 1) / 3), 0.7, 6).toFixed(1)),
    };
    filters.push(filter);
    available[peak] = false;

    for (let i = 0; i < BAND_COUNT; i++) {
      residual[i] += filtersResponseDb([filter], BANDS[i].center);
    }
  }

  return filters.sort((a, b) => a.frequency - b.frequency);
}

const regionWithin = (region: Region, predicate: (i: number) => boolean) => {
  for (let i = region.start; i <= region.end; i++) if (!predicate(i)) return false;
  return true;
};

function slope(points: Array<[number, number]>): number {
  if (points.length < 3) return 0;
  const mx = mean(points.map(p => p[0]));
  const my = mean(points.map(p => p[1]));
  let num = 0;
  let den = 0;
  for (const [x, y] of points) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

function positionSpreadDb(positionsDb: number[][]): { lowFrequency: number } | null {
  if (positionsDb.length < 2) return null;
  const lowBands = BANDS.map((b, i) => i).filter(i => i >= FIRST_BAND && BANDS[i].nominal <= 250);
  const spreads = lowBands.map(i => {
    const values = positionsDb.map(p => p[i]);
    return Math.max(...values) - Math.min(...values);
  });
  return { lowFrequency: mean(spreads) };
}

const severityRank = (severity: Severity) =>
  ({ critical: 0, warning: 1, info: 2, success: 3 })[severity];

function overallFinding(
  rating: FlatnessRating,
  rms: number,
  within: number,
  total: number,
  low: number,
  high: number,
): Finding {
  const range = `${formatFrequency(low)} – ${formatFrequency(high)}`;
  const summary = `${within} of ${total} bands within ±${TOLERANCE_DB} dB of target (RMS deviation ${rms.toFixed(1)} dB) over ${range}.`;
  switch (rating) {
    case 'excellent':
      return { id: 'overall', severity: 'success', title: 'Excellent response', detail: summary, actions: ['No EQ needed. Save this as your reference measurement.'] };
    case 'good':
      return { id: 'overall', severity: 'success', title: 'Good response', detail: summary, actions: ['Only fine-tune the largest deviations listed below.'] };
    case 'fair':
      return { id: 'overall', severity: 'warning', title: 'Noticeable coloration', detail: summary, actions: ['Work through the suggestions below, largest deviation first, and re-measure after each change.'] };
    case 'poor':
      return { id: 'overall', severity: 'critical', title: 'Strongly uneven response', detail: summary, actions: ['Fix speaker placement and acoustics first; EQ alone will not make this sound right.'] };
  }
}

function regionFinding(region: Region, isCancellation: boolean, peq: EqFilter[]): Finding {
  const band = BANDS[region.peakIndex];
  const freq = formatFrequency(band.nominal);
  const range = region.width > 1
    ? `${formatFrequency(BANDS[region.start].nominal)} – ${formatFrequency(BANDS[region.end].nominal)}`
    : freq;
  const severity: Severity = Math.abs(region.peakDb) >= 6 ? 'warning' : 'info';
  const matchingFilter = peq.find(f => f.frequency >= BANDS[region.start].nominal && f.frequency <= BANDS[region.end].nominal);
  const eqAction = matchingFilter
    ? `EQ: ${matchingFilter.gainDb < 0 ? 'cut' : 'boost'} ${fmtDb(matchingFilter.gainDb)} at ${formatFrequency(matchingFilter.frequency)}, Q ${matchingFilter.q.toFixed(1)}.`
    : null;
  const id = `region-${band.nominal}`;

  if (region.sign > 0) {
    const f = band.nominal;
    // A broad, strong lift that stays in the sub range is a level problem, not a room mode
    const subTooLoud = region.width >= 3 && region.peakDb >= 8 && BANDS[region.end].nominal <= 125;
    const [title, cause, acoustic] =
      subTooLoud
        ? [
            `Too much sub-bass ${range}`,
            'A broad lift this large below 125 Hz usually means the subwoofer level is set too high (or the speakers boost bass), rather than a room mode.',
            [
              `With subwoofers: turn the sub level down by about ${Math.round(mean(region.values))} dB first (on the sub or its amp/bus), then re-measure.`,
              'Check the crossover and polarity of the sub against the tops, and the speakers’ own bass/boundary switches.',
            ],
          ]
        : f < 300
        ? [
            region.width <= 2 ? `Room resonance at ${freq}` : `Bass build-up ${range}`,
            'Low-frequency peaks are almost always room modes or boundary gain from walls and corners.',
            ['Move the speakers 20–50 cm away from the rear wall and out of corners.', 'Add bass traps in the room corners.'],
          ]
        : f < 1000
          ? [
              `Boxy / muddy midrange ${range}`,
              'Excess low-mids make voices sound boxy and reduce clarity.',
              ['Check for reflections off the desk or console: use stands or tilt the speakers.'],
            ]
          : f < 5000
            ? [
                `Harsh presence ${range}`,
                'Excess presence makes voices sound harsh and causes listening fatigue.',
                ['Treat the first reflection points on the side walls.', 'Check that the tweeters are not aimed above or past the listener.'],
              ]
            : [
                `Bright / sibilant treble ${range}`,
                'Excess treble exaggerates sibilance and hiss.',
                ['Check the speakers’ HF trim switch and toe-in angle.'],
              ];
    return {
      id,
      severity,
      title,
      detail: `${fmtDb(region.peakDb)} above target at ${freq}. ${cause}`,
      actions: subTooLoud
        ? [...acoustic, ...(eqAction ? [`Only if a lift remains after that: ${eqAction}`] : [])]
        : [...(eqAction ? [eqAction] : []), ...acoustic],
      frequency: f,
    };
  }

  if (isCancellation) {
    return {
      id,
      severity,
      title: `Narrow dip at ${freq} (cancellation)`,
      detail: `${fmtDb(region.peakDb)} below target. Narrow, deep dips are caused by reflections cancelling the direct sound (boundary interference or a room null). EQ boosts won't fill them and only waste headroom.`,
      actions: [
        'Move the speaker or listening position by 20–30 cm and re-measure.',
        'Measure several positions: if the dip moves, it is acoustic.',
        'Absorb the reflecting surface (wall behind the speaker, desk surface).',
      ],
      frequency: band.nominal,
    };
  }

  return {
    id,
    severity,
    title: `Broad dip ${range}`,
    detail: `${fmtDb(region.peakDb)} below target at ${freq}.`,
    actions: [
      ...(eqAction ? [eqAction] : []),
      band.nominal >= 5000
        ? 'Check tweeter aim and mic orientation before boosting treble.'
        : `Keep boosts gentle (max +${MAX_BOOST_DB} dB); larger boosts cost headroom.`,
    ],
    frequency: band.nominal,
  };
}

function tiltFinding(tilt: number): Finding {
  const bright = tilt > 0;
  const shelfGain = clamp(round(-tilt * 2.5, 0.5), -6, 3);
  return {
    id: 'tilt',
    severity: Math.abs(tilt) >= 2 ? 'warning' : 'info',
    title: bright ? 'Overall too bright' : 'Overall dull / dark',
    detail: `The response tilts ${tilt > 0 ? '+' : ''}${tilt.toFixed(1)} dB per octave relative to the target.`,
    actions: [
      `Use a high shelf of ${fmtDb(shelfGain)} at 3 kHz instead of many narrow bands.`,
      bright
        ? 'Check the speakers’ HF trim switch, or reduce toe-in towards the listener.'
        : 'Check that the speakers are aimed at the listening position (toe-in) and nothing blocks the tweeters.',
    ],
  };
}

function unusableResult(targetDb: number[], levels: number[]): AnalysisResult {
  const midbandLevel = mean(levels.slice(REFERENCE_LOW, REFERENCE_HIGH + 1));
  const unusable: Finding = {
    id: 'unusable',
    severity: 'critical',
    title: 'Measurement unusable',
    detail: 'The test signal was not loud enough above the background noise in the midrange to analyse the response.',
    actions: ['Raise the pink noise level until the live status shows "ready to measure", then capture again.'],
  };
  return {
    deviations: new Array(BAND_COUNT).fill(null),
    correctedDeviations: new Array(BAND_COUNT).fill(null),
    alignedTargetDb: targetDb.map(t => t + midbandLevel),
    lowCutoffHz: BANDS[FIRST_BAND].nominal,
    highCutoffHz: BANDS[LAST_BAND].nominal,
    tiltDbPerOctave: 0,
    rmsDeviationDb: 0,
    rating: 'poor',
    bandsWithinTolerance: 0,
    bandsAnalysed: 0,
    summary: unusable,
    findings: [],
    peq: [],
    geq: new Array(BAND_COUNT).fill(0),
    highPassHz: null,
  };
}
