// Analyses decoded audio off the main thread, so the UI (and the countdowns) stay smooth.
import { analyzeAudio } from '@/lib/playout/analyze';

self.onmessage = (event: MessageEvent<{ id: number; channels: Float32Array[]; sampleRate: number }>) => {
  const { id, channels, sampleRate } = event.data;
  try {
    self.postMessage({ id, result: analyzeAudio(channels, sampleRate) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
