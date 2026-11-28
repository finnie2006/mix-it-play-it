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

interface ElectronPlayoutAPI {
  /** Opens a file dialog; resolves with the chosen absolute paths (empty when cancelled). */
  pickFiles: (multiple?: boolean) => Promise<string[]>;
  /** Absolute path of a dropped File ('' when it has none). */
  getPathForFile: (file: File) => string;
  pickFolder: () => Promise<string | null>;
  /** Scans folders recursively; tags and duration come from a cache when files are unchanged. */
  scanLibrary: (folders: string[]) => Promise<LibraryEntry[]>;
  /** Tags and duration for specific files. */
  describe: (paths: string[]) => Promise<LibraryEntry[]>;
  onLibraryProgress: (callback: (progress: { done: number; total: number }) => void) => () => void;
  /** Linux: PipeWire outputs with more than two channels. */
  listMultichannelSinks: () => Promise<Array<{ name: string; description: string; channels: number }>>;
  /** Linux: creates (or reuses) a stereo output on one channel pair; resolves with its device label. */
  ensurePairOutput: (sinkName: string, offset: number) =>
    Promise<{ success: true; label: string } | { success: false; message: string }>;
  /** Mix points and analysis from the app's data folder; null on first run. */
  loadData: () => Promise<PlayoutDataFile | null>;
  saveData: (data: PlayoutDataFile) => Promise<boolean>;
  /** Save dialog; false when cancelled. */
  exportData: (data: PlayoutDataFile) => Promise<boolean>;
  /** Open dialog; null when cancelled. */
  importData: () => Promise<PlayoutDataFile | null>;
  /** The paths that cannot be read. */
  checkFiles: (paths: string[]) => Promise<string[]>;
}

interface PlayoutDataFile {
  version: number;
  /** Mix points set by hand, per file path. */
  cues: Record<string, Record<string, number>>;
  /** Analysis per file path: loudness, peak and suggested mix points. */
  analysis: Record<string, { mtimeMs?: number; size?: number; lufs?: number; peakDb?: number; cues: Record<string, number> }>;
}

interface LibraryEntry {
  path: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number | null;
  bpm?: number | null;
  duration: number | null;
  mtimeMs: number;
  size: number;
}

interface ElectronAPI {
  fullscreen: ElectronFullscreenAPI;
  nativeAudio?: ElectronNativeAudioAPI;
  playout?: ElectronPlayoutAPI;
}

interface Window {
  electronAPI?: ElectronAPI;
}
