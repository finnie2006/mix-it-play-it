import type { VoiceInput } from '@/lib/playout/model';
import { joinChunks } from '@/lib/playout/wav';

/** PipeWire channel capture runs at this rate (what the XR18 runs at). */
const NATIVE_RATE = 48000;

export interface Capture {
  /** Peak of the most recent audio, 0..1. */
  level(): number;
  /** Stops and hands over what was recorded (mono). */
  stop(): Promise<{ samples: Float32Array; sampleRate: number }>;
}

const peak = (samples: Float32Array) => {
  let max = 0;
  for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i]));
  return max;
};

/** Starts recording a voice track from the chosen input. */
export async function startCapture(input: VoiceInput, onEnded?: (reason: string) => void): Promise<Capture> {
  return input.pipewire ? startNative(input.pipewire, onEnded) : startDevice(input.deviceId);
}

/** A browser input device (USB mic, sound card), recorded without call processing. */
async function startDevice(deviceId: string): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      // A voice track goes on air as recorded: no phone-call processing
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let last = 0;
  processor.onaudioprocess = event => {
    const data = new Float32Array(event.inputBuffer.getChannelData(0));
    chunks.push(data);
    last = peak(data);
  };
  source.connect(processor);
  // The processor only runs when connected; its output is silent (nothing is monitored)
  processor.connect(ctx.destination);
  return {
    level: () => last,
    async stop() {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach(t => t.stop());
      const sampleRate = ctx.sampleRate;
      await ctx.close();
      return { samples: joinChunks(chunks), sampleRate };
    },
  };
}

/** One channel of a multichannel PipeWire input (e.g. XR18 USB 9), via the desktop app. */
async function startNative(pw: NonNullable<VoiceInput['pipewire']>, onEnded?: (reason: string) => void): Promise<Capture> {
  const api = window.electronAPI?.broadcast?.voiceCapture;
  if (!api) throw new Error('This input needs the desktop app');
  const chunks: Float32Array[] = [];
  let last = 0;
  const stopData = api.onData(samples => {
    const data = new Float32Array(samples);
    chunks.push(data);
    last = peak(data);
  });
  const stopEnded = api.onEnded(reason => onEnded?.(reason));
  const result = await api.start({ source: pw.source, rate: NATIVE_RATE, channel: pw.channel });
  if (!result.success) {
    stopData();
    stopEnded();
    throw new Error(result.message);
  }
  return {
    level: () => last,
    async stop() {
      stopEnded();
      await api.stop();
      stopData();
      return { samples: joinChunks(chunks), sampleRate: NATIVE_RATE };
    },
  };
}
