import type { PlayoutTrack } from '@/lib/playout/model';
import { TrackAnalysis, analyzeAudio } from '@/lib/playout/analyze';
import { decodeTrack } from './audioEngine';

type Result = Omit<TrackAnalysis, 'mtimeMs' | 'size'>;

let worker: Worker | null | undefined;
let nextId = 0;
const pending = new Map<number, { resolve: (r: Result) => void; reject: (e: Error) => void }>();

const getWorker = (): Worker | null => {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./analysisWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ id: number; result?: Result; error?: string }>) => {
      const job = pending.get(event.data.id);
      pending.delete(event.data.id);
      if (!job) return;
      if (event.data.result) job.resolve(event.data.result);
      else job.reject(new Error(event.data.error ?? 'Analysis failed'));
    };
    worker.onerror = () => {
      // The worker could not start (e.g. not allowed here): analyse on the main thread from now on
      worker?.terminate();
      worker = null;
      for (const job of pending.values()) job.reject(new Error('worker unavailable'));
      pending.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
};

const inWorker = (channels: Float32Array[], sampleRate: number): Promise<Result> => {
  const w = getWorker();
  if (!w) return Promise.resolve(analyzeAudio(channels, sampleRate));
  const id = ++nextId;
  return new Promise<Result>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, channels, sampleRate }, channels.map(c => c.buffer as ArrayBuffer));
  }).catch(() => analyzeAudio(channels, sampleRate));
};

/** Decodes a track and measures its loudness and mix points. */
export const analyzeTrack = async (track: PlayoutTrack): Promise<Result> => {
  const buffer = await decodeTrack(track);
  // Copies: the worker takes ownership of what it is sent
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
  return inWorker(channels, buffer.sampleRate);
};
