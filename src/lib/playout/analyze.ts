import type { TrackCues } from './model';
import { AUTO_CUE_VERSION, autoCues, computeEnvelope } from './waveform';
import { integratedLoudness } from './loudness';

/** What the background analysis knows about a file. */
export interface TrackAnalysis {
  /** File state when analysed: a changed file is analysed again. */
  mtimeMs?: number;
  size?: number;
  /** Integrated loudness, LUFS (SILENT for a silent file). */
  lufs: number;
  /** Highest sample, dBFS (SILENT for a silent file). */
  peakDb: number;
  /** Suggested mix points (cue in, start next, cue out). */
  cues: TrackCues;
  /** AUTO_CUE_VERSION the cues were found with; an older one is analysed again. */
  cueVersion?: number;
}

/** Stored instead of -Infinity, which JSON cannot hold. */
export const SILENT = -99;

/** Loudness and suggested mix points of decoded audio. Pure: runs in a worker or in tests. */
export const analyzeAudio = (channels: Float32Array[], sampleRate: number): Omit<TrackAnalysis, 'mtimeMs' | 'size'> => {
  const env = computeEnvelope(channels, sampleRate);
  const { lufs, peakDb } = integratedLoudness(channels, sampleRate);
  return {
    lufs: Number.isFinite(lufs) ? Math.round(lufs * 10) / 10 : SILENT,
    peakDb: Number.isFinite(peakDb) ? Math.round(peakDb * 10) / 10 : SILENT,
    cues: autoCues(env),
    cueVersion: AUTO_CUE_VERSION,
  };
};
