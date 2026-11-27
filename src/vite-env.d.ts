/// <reference types="vite/client" />

interface ElectronFullscreenState {
  isFullScreen: boolean;
}

interface ElectronFullscreenAPI {
  setFullscreen: (enabled: boolean) => Promise<{ success?: boolean } | void>;
  getState: () => Promise<ElectronFullscreenState>;
  onRequestExit: (callback: () => void) => () => void;
  onFullscreenChanged: (
    callback: (event: unknown, isFullScreen: boolean) => void
  ) => () => void;
}

interface NativeAudioSource {
  /** PipeWire node name */
  name: string;
  description: string;
  channels: number;
  /** 'playback': records what the computer plays into this output (e.g. the mixer's USB returns) */
  kind: 'input' | 'playback';
}

interface ElectronNativeAudioAPI {
  listSources: () => Promise<NativeAudioSource[]>;
  start: (options: { source: string; rate: number; channel: number | 'mix' }) =>
    Promise<{ success: true; label: string; channelCount: number } | { success: false; message: string }>;
  setChannel: (channel: number | 'mix') => Promise<void>;
  stop: () => Promise<void>;
  onData: (callback: (samples: Float32Array) => void) => () => void;
  onEnded: (callback: (reason: string) => void) => () => void;
}

interface ElectronAPI {
  fullscreen: ElectronFullscreenAPI;
  nativeAudio?: ElectronNativeAudioAPI;
}

interface Window {
  electronAPI?: ElectronAPI;
}
