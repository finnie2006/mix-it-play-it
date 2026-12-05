/// <reference types="vite/client" />

/** package.json version, set at build time. */
declare const __APP_VERSION__: string;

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
  /** Whether a player or cart is on air; closing the window then asks first. */
  reportOnAir?: (onAir: boolean) => void;
  /** On air or automation running: keeps the computer from going to sleep. */
  reportKeepAwake?: (keepAwake: boolean) => void;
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
  /** Linux: connected outputs by name; the serial changes when one is plugged in again. Null when not known. */
  pipewireSinkSerials?: () => Promise<Record<string, string> | null>;
  /** Linux: creates (or reuses) a stereo output on one channel pair; resolves with its device label. */
  ensurePairOutput: (sinkName: string, offset: number) =>
    Promise<{ success: true; label: string; serial: string } | { success: false; message: string }>;
  /** Mix points and analysis from the app's data folder; null on first run. */
  loadData: () => Promise<PlayoutDataFile | null>;
  saveData: (data: PlayoutDataFile) => Promise<boolean>;
  /** Save dialog; false when cancelled. */
  exportData: (data: PlayoutDataFile) => Promise<boolean>;
  /** Open dialog; null when cancelled. */
  importData: () => Promise<PlayoutDataFile | null>;
  /** The paths that cannot be read. */
  checkFiles: (paths: string[]) => Promise<string[]>;
  /** The title an internet stream announces, as it changes. */
  onStreamTitle?: (callback: (url: string, title: string) => void) => () => void;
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

/** One item that went on air, for the as-run log. */
interface AsRunEntry {
  startedAt: number;
  endedAt: number;
  /** Planned length, seconds. */
  duration?: number;
  source: 'player' | 'cart' | 'fallback' | 'voice' | 'stream';
  player?: string;
  artist?: string;
  title: string;
  album?: string;
  year?: number;
  genre?: string;
  path?: string;
  /** How it went off air. */
  ended: 'end' | 'stop' | 'handover' | 'eject';
  /** Part of a commercial block. */
  ad?: import('@/lib/playout/model').AdTag;
}

/** A line of a commercial block from the as-run log. */
interface AiredAd {
  /** ms since epoch. */
  at: number;
  /** Seconds on air. */
  played: number;
  /** Planned length, seconds (null: not known). */
  length: number | null;
  title: string;
  advertiser: string;
  path: string;
  ended: string;
  campaignId: string;
  campaign: string;
  block: string;
  kind: 'spot' | 'reminder' | 'jingle';
}

interface NowPlayingPayload {
  text: string;
  track: { artist?: string; title: string; album?: string; year?: number; genre?: string; duration?: number; kind?: string };
  outputs: import('@/lib/playout/model').NowPlayingOutput;
}

type NowPlayingErrors = Partial<Record<'textFile' | 'webhook' | 'icecast', string>>;

interface ElectronBroadcastAPI {
  asRunAppend: (entry: AsRunEntry) => Promise<boolean>;
  /** Days with a log ("YYYY-MM-DD"), newest first. */
  asRunDays: () => Promise<string[]>;
  /** Save dialog with the log of these days (inclusive). */
  asRunExport: (from: string, to: string) => Promise<{ saved: boolean; rows: number }>;
  asRunOpenFolder: () => Promise<string>;
  publishNowPlaying: (payload: NowPlayingPayload) => Promise<NowPlayingErrors>;
  pickNowPlayingFile: () => Promise<string | null>;
  /** Saves a WAV recording in the app data folder; resolves with its path. */
  saveVoiceTrack: (data: ArrayBuffer, name: string) => Promise<string>;
  /** Every audio file under a folder. */
  listFallback: (folder: string) => Promise<string[]>;
  /** News files: size and modification time (null when the file is not there). */
  newsStat?: (paths: string[]) => Promise<Array<{ path: string; mtimeMs: number; size: number } | null>>;
  /** Where the app keeps a downloaded news file when no file was chosen for it. */
  newsPath?: (id: string, url: string) => Promise<string>;
  /** Downloads a news file over the old one. */
  newsDownload?: (url: string, path: string, auth?: { user: string; password: string }) =>
    Promise<{ ok: true; bytes: number; modifiedAt?: number } | { ok: false; error: string }>;
  /** One channel of a multichannel PipeWire input (Linux), for voice tracks. */
  voiceCapture: {
    start: (options: { source: string; rate: number; channel: number }) =>
      Promise<{ success: true; label: string; channelCount: number } | { success: false; message: string }>;
    stop: () => Promise<void>;
    onData: (callback: (samples: Float32Array) => void) => () => void;
    onEnded: (callback: (reason: string) => void) => () => void;
  };
  /** The dashboard's microphone meter from one channel of a PipeWire input (Linux): peaks only. */
  micMeter?: {
    start: (options: { source: string; rate: number; channel: number }) =>
      Promise<{ success: true; label: string; channelCount: number } | { success: false; message: string }>;
    stop: () => Promise<void>;
    onLevel: (callback: (peak: number) => void) => () => void;
    onEnded: (callback: (reason: string) => void) => () => void;
  };
}

/** One time on air, from the as-run log. */
interface PlayHistoryEntry {
  at: number;
  source: string;
  player: string;
  artist: string;
  title: string;
  path: string;
}

/** The music database. The catalog is checked by catalogFrom() before use. */
interface ElectronCatalogAPI {
  /** null when there is none yet. */
  load: () => Promise<unknown>;
  save: (catalog: unknown) => Promise<boolean>;
  /** Per file path, from the as-run log. */
  playStats: () => Promise<Record<string, { last: number; count: number }>>;
  /** Times on air of a track or an artist, newest first. */
  history: (query: { path: string } | { artist: string }) => Promise<PlayHistoryEntry[]>;
  /** Save dialog; false when cancelled. */
  exportCsv: (name: string, rows: Array<Array<string | number>>) => Promise<boolean>;
}

interface ElectronPlannerAPI {
  /** null when there is none yet. */
  load: () => Promise<unknown>;
  save: (planner: unknown) => Promise<boolean>;
  /** Everything on air since then (ms since epoch), from the as-run log. */
  recent: (since: number) => Promise<Array<{ at: number; path: string; artist: string; title: string }>>;
  /** The dates ("2026-12-03") that were planned, oldest first. */
  days: () => Promise<string[]>;
  /** null when that date was not planned. */
  loadDay: (date: string) => Promise<unknown>;
  saveDay: (date: string, plan: unknown) => Promise<boolean>;
  deleteDay: (date: string) => Promise<void>;
}

interface ElectronAdsAPI {
  /** null when there is none yet. */
  load: () => Promise<unknown>;
  save: (ads: unknown) => Promise<boolean>;
  /** The dates ("2026-12-03") with a schedule, oldest first. */
  days: () => Promise<string[]>;
  /** null when that date has none. */
  loadDay: (date: string) => Promise<unknown>;
  saveDay: (date: string, day: unknown) => Promise<boolean>;
  deleteDay: (date: string) => Promise<void>;
  /** The commercials that were on air on these days (inclusive), oldest first. */
  aired: (from: string, to: string) => Promise<AiredAd[]>;
}

interface SavedPlaylistInfo {
  name: string;
  savedAt: number;
  count: number;
  /** Seconds. */
  duration: number;
}

/** Saved playlists, and M3U files. Items are checked by fromSavedItems() before use. */
interface ElectronPlaylistsAPI {
  list: () => Promise<SavedPlaylistInfo[]>;
  all: () => Promise<Array<{ name: string; savedAt: number; items: unknown[] }>>;
  load: (name: string) => Promise<unknown[]>;
  /** Replaces a playlist with the same name. */
  save: (name: string, items: unknown[]) => Promise<void>;
  remove: (name: string) => Promise<void>;
  /** Open dialog; null when cancelled. */
  importM3u: () => Promise<{ name: string; items: unknown[] } | null>;
  /** Save dialog; false when cancelled. */
  exportM3u: (name: string, items: unknown[]) => Promise<boolean>;
}

/** Daily backups in the app's data folder. */
interface ElectronBackupAPI {
  hasToday: () => Promise<boolean>;
  saveToday: (json: string) => Promise<void>;
  openFolder: () => Promise<string>;
}

type UpdateStatus = 'idle' | 'unsupported' | 'checking' | 'none' | 'available' | 'downloading' | 'downloaded' | 'error';

interface UpdateState {
  status: UpdateStatus;
  /** The version on offer. */
  version: string | null;
  /** The version running now. */
  current: string;
  /** Download progress, percent. */
  progress: number | null;
  message: string | null;
  notes: string | null;
}

interface ElectronUpdaterAPI {
  getState: () => Promise<UpdateState>;
  check: () => Promise<UpdateState>;
  download: () => Promise<UpdateState>;
  /** Quits and installs; false when nothing is downloaded. */
  install: () => Promise<boolean>;
  onState: (callback: (state: UpdateState) => void) => () => void;
}

interface ElectronWindowControlsAPI {
  /** True when the app draws its own title bar (Linux on Wayland). */
  customFrame: boolean;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  isMaximized: () => Promise<boolean>;
  close: () => Promise<void>;
  onMaximized: (callback: (maximized: boolean) => void) => () => void;
}

interface DashboardDisplay {
  id: number;
  label: string;
  width: number;
  height: number;
  primary: boolean;
  /** The dashboard window is on this screen now. */
  current: boolean;
}

interface ElectronDashboardWindowAPI {
  /** Opens (or moves to the given screen, or brings forward) the dashboard window. */
  open: (displayId?: number) => Promise<boolean>;
  close: () => Promise<boolean>;
  getState: () => Promise<{ open: boolean; displays: DashboardDisplay[] }>;
  onChanged: (callback: (open: boolean) => void) => () => void;
}

interface ElectronAPI {
  /** Port of the built-in bridge (8080 unless another program holds it). */
  bridgePort?: number;
  /** The bridge moved off 8080 at this start. */
  bridgePortMoved?: boolean;
  fullscreen: ElectronFullscreenAPI;
  dashboardWindow?: ElectronDashboardWindowAPI;
  setLanguage?: (language: string) => void;
  windowControls?: ElectronWindowControlsAPI;
  nativeAudio?: ElectronNativeAudioAPI;
  playout?: ElectronPlayoutAPI;
  broadcast?: ElectronBroadcastAPI;
  catalog?: ElectronCatalogAPI;
  planner?: ElectronPlannerAPI;
  ads?: ElectronAdsAPI;
  playlists?: ElectronPlaylistsAPI;
  backup?: ElectronBackupAPI;
  updater?: ElectronUpdaterAPI;
}

interface Window {
  electronAPI?: ElectronAPI;
  /** Only in the desktop app's dashboard window: its fullscreen state, which the page cannot leave by itself. */
  dashboardWindow?: {
    isFullscreen: () => Promise<boolean>;
    setFullscreen: (enabled: boolean) => Promise<boolean>;
    onFullscreenChanged: (callback: (fullscreen: boolean) => void) => () => void;
  };
}
