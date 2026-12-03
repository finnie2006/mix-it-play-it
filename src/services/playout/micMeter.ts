import type { VoiceInput } from '@/lib/playout/model';

/** PipeWire channel capture runs at this rate (as for voice tracks). */
const NATIVE_RATE = 48000;

export interface MicMeter {
  /** Peak since the previous call, 0..1. */
  level(): number;
  stop(): void;
}

/**
 * Listens to a microphone for its level only: nothing is recorded or played. Like voice
 * tracks, an input device or one channel of a multichannel PipeWire input.
 */
export function startMicMeter(input: VoiceInput, onEnded: (reason: string) => void): Promise<MicMeter> {
  return input.pipewire ? startNative(input.pipewire, onEnded) : startDevice(input.deviceId, onEnded);
}

async function startDevice(deviceId: string, onEnded: (reason: string) => void): Promise<MicMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      // The level as it is, without call processing
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const buffer = new Float32Array(analyser.fftSize);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    source.disconnect();
    stream.getTracks().forEach(track => track.stop());
    void ctx.close();
  };
  // Unplugged: the meter says so instead of showing silence
  stream.getAudioTracks()[0]?.addEventListener('ended', () => {
    if (stopped) return;
    stop();
    onEnded('The input was disconnected');
  });
  return {
    level() {
      if (stopped) return 0;
      analyser.getFloatTimeDomainData(buffer);
      let max = 0;
      for (let i = 0; i < buffer.length; i++) max = Math.max(max, Math.abs(buffer[i]));
      return max;
    },
    stop,
  };
}

async function startNative(pw: NonNullable<VoiceInput['pipewire']>, onEnded: (reason: string) => void): Promise<MicMeter> {
  const api = window.electronAPI?.broadcast?.micMeter;
  if (!api) throw new Error('This input needs the desktop app');
  let peak = 0;
  const stopLevel = api.onLevel(value => {
    peak = Math.max(peak, value);
  });
  const stopEnded = api.onEnded(onEnded);
  const result = await api.start({ source: pw.source, rate: NATIVE_RATE, channel: pw.channel });
  if (!result.success) {
    stopLevel();
    stopEnded();
    throw new Error(result.message);
  }
  return {
    level() {
      const value = peak;
      peak = 0;
      return value;
    },
    stop() {
      stopLevel();
      stopEnded();
      void api.stop();
    },
  };
}
