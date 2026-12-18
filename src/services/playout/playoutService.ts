import {
  BroadcastSettings,
  CartSlot,
  DEFAULT_STREAM_SILENCE_SECONDS,
  NewsSource,
  FixedMode,
  DECK_IDS,
  DeckCount,
  DeckId,
  FaderStartLink,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_GRID,
  OutputAssignment,
  PlaylistItem,
  PlayoutSettings,
  PlayoutTrack,
  TAG_KEYS,
  TrackCues,
  VoiceInput,
  DashboardMic,
  activeDecks,
  faderEdge,
  formatNowPlaying,
  formatTimeOfDay,
  fixedTimeAt,
  fromStored,
  isStreamUrl,
  isChannelClosed,
  isChannelOpen,
  isFaderOpen,
  lastHourlyTime,
  moveItem,
  newId,
  nextItemToLoad,
  trimPlayed,
  normalizeCues,
  pickFallback,
  playWindow,
  resizeCarts,
  singleAutomationDeck,
  sameOutput,
  titleFromPath,
  toStorable,
} from '@/lib/playout/model';
import { isPlayoutOnly, subscribeAppMode } from '@/services/appModeService';
import { SettingsService } from '@/services/settingsService';
import { DEFAULT_NORMALIZE, normalizeGain } from '@/lib/playout/loudness';
import { SILENT, TrackAnalysis } from '@/lib/playout/analyze';
import { AUTO_CUE_VERSION } from '@/lib/playout/waveform';
import { LoadOptions, Voice, VoiceEvents, createVoice, outputs, probeDuration, trackUrl } from './audioEngine';
import { catalogService } from './catalogService';
import { ScheduledStart, planPlaylist, scheduledStarts } from '@/lib/playout/schedule';
import { analyzeTrack } from './analysis';

export type DeckStatus = 'empty' | 'ready' | 'playing' | 'paused' | 'error';

export interface DeckSnapshot {
  id: DeckId;
  item: PlaylistItem | null;
  status: DeckStatus;
  position: number;
  duration?: number;
  cues: TrackCues;
  /** Play window with cues applied. */
  start: number;
  end?: number;
  error?: string;
  /** Mixer channel the fader start listens to, or null when off / not found. */
  faderChannel: number | null;
  faderOpen: boolean;
  /** Loudness correction applied, dB. */
  gainDb: number;
  /** Where the mix points come from. */
  cueSource: CueSource;
  /** Automation through this player only: the item waiting to follow, preloaded. */
  next: PlaylistItem | null;
  /** Fading out (Fade button); stops when the fade is done. */
  fading: boolean;
  /** A stream on this player: the title it announces right now. */
  streamTitle?: string;
}

/** How a news file is doing, for the screens. */
export interface NewsStatus {
  id: string;
  name: string;
  path: string;
  /** When the file was last replaced (ms), null when it is not there. */
  modifiedAt: number | null;
  /** Its age in whole minutes, when it is there. */
  ageMinutes: number | null;
  /** Older than allowed while it is about to play (or at the next hour). */
  stale: boolean;
  /** Next time it is expected on air (ms), when it is in the playlist. */
  dueAt: number | null;
  /** Last download by the app, if it downloads this file. */
  lastDownload: { at: number; ok: boolean; error?: string; old?: boolean } | null;
  downloading: boolean;
}

export type CueSource = 'manual' | 'auto' | 'none';

export interface AnalysisProgress {
  running: boolean;
  done: number;
  total: number;
  /** Tracks analysed so far (all time). */
  analysed: number;
}

export interface CartSnapshot {
  slot: CartSlot;
  playing: boolean;
  position: number;
  duration?: number;
  start: number;
  end?: number;
  error?: string;
}

export interface PreviewSnapshot {
  track: PlayoutTrack | null;
  playing: boolean;
  position: number;
  duration?: number;
  error?: string;
  /** Second track while a transition is pre-listened. */
  next: { track: PlayoutTrack; playing: boolean; position: number } | null;
}

export interface LibraryState {
  entries: LibraryEntry[];
  scanning: boolean;
  progress: { done: number; total: number } | null;
  error?: string;
}

/** Clears when an item went on and off air, for one that will play again. */
const NOT_AIRED = { startedAt: undefined, endedAt: undefined, ended: undefined };

export interface PlayoutSnapshot {
  settings: PlayoutSettings;
  /** The players in use, in order. */
  deckIds: DeckId[];
  decks: Record<DeckId, DeckSnapshot>;
  carts: CartSnapshot[];
  cartwallFaderChannel: number | null;
  cartwallFaderOpen: boolean;
  preview: PreviewSnapshot;
  library: LibraryState;
  anyPlaying: boolean;
  analysis: AnalysisProgress;
  /** Paths of playlist items that cannot be read. */
  missing: ReadonlySet<string>;
  broadcast: BroadcastStatus;
  /** The news files (and other files that are replaced regularly). */
  news: NewsStatus[];
  /** Clearing, removing or moving playlist items can be undone. */
  canUndoPlaylist: boolean;
  /** Players and the cartwall whose audio output is not connected. */
  outputsLost: Array<DeckId | 'cartwall'>;
}

export interface BroadcastStatus {
  /** The last now-playing announcement and what failed. */
  nowPlaying: { at: number; text: string; errors: NowPlayingErrors } | null;
  /** Audio files found in the fallback folder (null: not looked yet). */
  fallbackFiles: number | null;
  /** Last thing the automation safety net did, for the settings screen. */
  lastAction: { at: number; text: string } | null;
}

const STORAGE_KEY = 'playout-settings';
const CUES_KEY = 'playout-cues';
/** What was on air a moment ago, to carry on after a crash. Removed on a normal close. */
const RESUME_KEY = 'playout-resume';
/** A crash longer ago than this is not resumed (the show has moved on). */
const RESUME_MAX_SECONDS = 300;
/** A fixed-time item is moved up and loaded this long before its time. */
const PREPARE_FIXED_MS = 15_000;
const BROADCAST_TICK_MS = 250;
const FALLBACK_RESCAN_MS = 10 * 60 * 1000;
const MIXER_SILENCE_PAUSE_MS = 10_000;
/** News files are looked at this often. */
const NEWS_CHECK_MS = 10_000;
/** A news file that plays within this time is checked for its age. */
const NEWS_DUE_WINDOW_MS = 5 * 60 * 1000;
/** A news download that failed, or brought an old bulletin, is tried again after this long… */
const NEWS_RETRY_MS = 30_000;
/** …and less often once it is this long past its time. */
const NEWS_RETRY_SOON_MS = 10 * 60 * 1000;
const NEWS_RETRY_LATER_MS = 5 * 60 * 1000;
/** A news source that plays every hour is put in the playlist this long before its time. */
const NEWS_INSERT_MS = 20_000;
/** A bed under the news fades out over this long when the news ends or is stopped. */
const BED_FADE_SECONDS = 2.5;
/** …and drops from its intro level to its level under the news over this long. */
const BED_DROP_SECONDS = 0.6;
/** Audio outputs are looked at this often (and whenever the browser reports a change). */
const OUTPUT_CHECK_MS = 5000;
const OUTPUT_SETTLE_MS = 500;
/** Automation: a file that plays but does not move on for this long is skipped (a dropped network drive). */
const STALL_MS = 6000;
/** Skipping a failed item waits at most this long for the check which files can be read. */
const FAIL_CHECK_MS = 1000;
const MAX_UNDO = 20;
/** A stream fades out over its last seconds, and the next item starts there. */
const STREAM_TAIL_SECONDS = 2;

/** Mix points of a stream item: it ends at its planned length, the next item overlapping its fade. */
export const streamCues = (duration: number | undefined): TrackCues =>
  duration && duration > STREAM_TAIL_SECONDS * 2
    ? { cueOut: duration, fadeOut: STREAM_TAIL_SECONDS, startNext: duration - STREAM_TAIL_SECONDS }
    : {};

/** How to load an item into a voice: streams play live. */
const loadOptions = (track: Pick<PlayoutTrack, 'kind' | 'silenceTimeout'>): LoadOptions =>
  track.kind === 'stream'
    ? { live: true, silenceTimeout: track.silenceTimeout ?? DEFAULT_STREAM_SILENCE_SECONDS }
    : {};

interface ResumeState {
  savedAt: number;
  decks: Array<{ id: DeckId; itemId: string; position: number; startedAt?: number }>;
}

/** The desktop app's broadcast API (absent in a plain browser and in tests). */
const broadcastApi = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.broadcast);

const clampGrid = (value: number, max: number) =>
  Math.min(max, Math.max(MIN_GRID, Math.round(Number.isFinite(value) ? value : MIN_GRID)));

/** The desktop app's playout API (absent in a plain browser and in tests). */
const playoutApi = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.playout);

const cueKey = (track: Pick<PlayoutTrack, 'path' | 'id'>) => track.path ?? track.id;

/** A voice that is created once its output is known (PipeWire outputs take a moment). */
class VoiceSlot {
  voice: Voice | null = null;
  outputError?: string;
  private pending: Promise<Voice | null> | null = null;
  private generation = 0;

  get(output: OutputAssignment, events: VoiceEvents, onReady: (voice: Voice) => void, onFail: () => void): Promise<Voice | null> {
    if (this.voice) return Promise.resolve(this.voice);
    if (!this.pending) {
      const generation = ++this.generation;
      this.pending = createVoice(output, events).then(
        voice => {
          if (generation !== this.generation) {
            voice.dispose();
            return this.voice;
          }
          this.voice = voice;
          this.outputError = undefined;
          this.pending = null;
          onReady(voice);
          return voice;
        },
        error => {
          if (generation === this.generation) {
            this.outputError = `Output unavailable: ${error instanceof Error ? error.message : String(error)}`;
            this.pending = null;
            onFail();
          }
          return null;
        },
      );
    }
    return this.pending;
  }

  dispose() {
    this.generation++;
    this.pending = null;
    this.voice?.dispose();
    this.voice = null;
  }

  /** The output went away: nothing to play on until it is back. */
  lost() {
    this.dispose();
    this.outputError = 'Output unavailable: This audio output is not connected';
  }

  /** Hands the voice out (it is no longer this slot's). */
  take(): Voice | null {
    const voice = this.voice;
    this.generation++;
    this.pending = null;
    this.voice = null;
    return voice;
  }

  /** Takes a voice over from another slot. */
  put(voice: Voice) {
    this.dispose();
    this.voice = voice;
    this.outputError = undefined;
  }
}

const newDeckRuntime = (): DeckRuntime => ({
  slot: new VoiceSlot(), started: false, handedOver: false, standby: new VoiceSlot(), standbyItemId: null, tails: new Set(), voiceTails: new Set(), fading: false,
});

interface DeckRuntime {
  slot: VoiceSlot;
  error?: string;
  /** True once the loaded item actually played; stopping it then counts as played. */
  started: boolean;
  /** Automation already started the next item for the item on this player. */
  handedOver: boolean;
  /** Automation through one player: a second voice with the next item, ready to take over. */
  standby: VoiceSlot;
  standbyItemId: string | null;
  /** Items that were handed over and still play out (their outro under the next item). */
  tails: Set<Voice>;
  /** Tails that are voice tracks (the item after them ducks until they end). */
  voiceTails: Set<Voice>;
  fading: boolean;
}

/** Automation checks the players this often (ms): the hand-over is this precise. */
const AUTOMATION_TICK_MS = 20;
const FILE_CHECK_MS = 60_000;
const DATA_SAVE_DELAY_MS = 1000;

/** Playlist items that were removed or moved, and the playlist before that. */
interface PlaylistUndo {
  before: PlaylistItem[];
  itemIds: string[];
}

interface CartRuntime {
  slot: VoiceSlot;
  error?: string;
}

/**
 * Two players and a cartwall inside the app. Runs outside React so playback
 * survives tab switches; the mixer's fader updates drive fader start.
 */
export class PlayoutService {
  private settings: PlayoutSettings;
  private cues: Record<string, TrackCues>;
  private decks: Record<DeckId, DeckRuntime> = {
    A: newDeckRuntime(),
    B: newDeckRuntime(),
    C: newDeckRuntime(),
  };
  private carts = new Map<string, CartRuntime>();
  private preview = { slot: new VoiceSlot(), track: null as PlayoutTrack | null, error: undefined as string | undefined, withCues: false };
  /** Second preview voice: the incoming track when pre-listening a transition. */
  private previewNext = { slot: new VoiceSlot(), track: null as PlayoutTrack | null, timer: undefined as ReturnType<typeof setTimeout> | undefined };
  /** Third preview voice: the item after a voice track, when pre-listening a voice track. */
  private previewThird = { slot: new VoiceSlot(), timers: [] as Array<ReturnType<typeof setTimeout>> };
  private library: LibraryState = { entries: [], scanning: false, progress: null };
  private faderValues = new Map<number, number>();
  /** Mute state per mixer channel (1-based), as the mixer reports it. */
  private muteStates = new Map<number, boolean>();
  private analysis: Record<string, TrackAnalysis> = {};
  private analysisProgress: AnalysisProgress = { running: false, done: 0, total: 0, analysed: 0 };
  private dataLoad: Promise<void> | null = null;
  private dataSaveTimer: ReturnType<typeof setTimeout> | undefined;
  private missing: ReadonlySet<string> = new Set();
  private fileCheckTimer: ReturnType<typeof setTimeout> | undefined;
  private fileCheckInterval: ReturnType<typeof setInterval> | undefined;
  private automationTimer: ReturnType<typeof setInterval> | undefined;
  private listeners = new Set<() => void>();
  /** Items on air now, for the as-run log (playlist item id → start). */
  private onAir = new Map<string, { startedAt: number; deck: DeckId }>();
  private cartsOnAir = new Map<string, number>();
  /** The air went quiet because someone stopped it (button, fader, mute): automation then waits. */
  private stoppedByHand = true;
  private silentSince: number | null = null;
  private lastMixerSilence = 0;
  private broadcastTimer: ReturnType<typeof setInterval> | undefined;
  private broadcastTicks = 0;
  private schedulePrepared = new Set<string>();
  private scheduleFired = new Set<string>();
  private fallbackFiles: { folder: string; paths: string[]; at: number } | null = null;
  private fallbackPending = false;
  /** Recently played files, so the fallback does not repeat them. */
  private recentPaths: string[] = [];
  private nowPlayingStatus: BroadcastStatus['nowPlaying'] = null;
  private lastAction: BroadcastStatus['lastAction'] = null;
  private resumed = false;
  /** Soft fixed times that reached their limit (fired once more, as hard). */
  private scheduleForced = new Set<string>();
  /** The title each stream (by its address) announces right now. */
  private streamTitles = new Map<string, string>();
  private streamTitleOff: (() => void) | null = null;
  /** News files: what was last seen on disk, and downloads. */
  private newsFiles = new Map<string, { mtimeMs: number; size: number } | null>();
  private newsDownloads = new Map<string, { at: number; ok: boolean; error?: string; old?: boolean }>();
  /** Hours (source@time) a news source was already put in for, or left out. */
  private newsInserted = new Set<string>();
  private newsDownloading = new Set<string>();
  private newsStale = new Set<string>();
  private newsDueAt = new Map<string, number | null>();
  private playlistUndo: PlaylistUndo[] = [];
  /** What played on an output that went away, to carry on when it is back. */
  private lostDecks = new Map<DeckId, { itemId: string; position: number; at: number; playing: boolean }>();
  private outputTimer: ReturnType<typeof setInterval> | undefined;
  private outputsChecking = false;
  /** Where each player's audio last moved on, to notice one that hangs. */
  private lastMoved = new Map<DeckId, { voice: Voice; position: number; at: number }>();
  /** A backup was put back: nothing may overwrite it until the window reloads. */
  private frozen = false;
  /** The page reloads after an error in the interface: what is on air must carry on afterwards. */
  private keepResume = false;
  private newsCheckedAt = 0;
  private newsChecking = false;
  /** Beds under the news, per player: the item they belong to. */
  private beds = new Map<DeckId, { itemId: string; voice: Voice; dropTimer?: ReturnType<typeof setTimeout> }>();
  /** Players whose bed is being made (creating a voice takes a moment). */
  private bedsStarting = new Set<DeckId>();

  constructor() {
    this.settings = this.load();
    this.cues = this.loadCues();
    subscribeAppMode(() => this.notify());
    // A normal close is not a crash: nothing to resume next time
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => {
      if (!this.keepResume) this.clearResume();
    });
  }

  // ---------- state & persistence ----------

  private load(): PlayoutSettings {
    try {
      return fromStored(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
    } catch {
      return fromStored(null);
    }
  }

  private loadCues(): Record<string, TrackCues> {
    try {
      const stored = JSON.parse(localStorage.getItem(CUES_KEY) || '{}');
      return stored && typeof stored === 'object' ? stored : {};
    } catch {
      return {};
    }
  }

  private save() {
    if (this.frozen) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toStorable(this.settings)));
    } catch (error) {
      console.error('Failed to save playout settings:', error);
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach(listener => listener());
  }

  private commit(next: Partial<PlayoutSettings>) {
    this.settings = { ...this.settings, ...next };
    if ((next.playlist || next.keepPlayed !== undefined) && this.settings.keepPlayed !== null) {
      const inUse = new Set([...Object.values(this.settings.deckItems).filter((id): id is string => !!id), ...this.onAir.keys()]);
      this.settings = { ...this.settings, playlist: trimPlayed(this.settings.playlist, this.settings.keepPlayed, inUse) };
    }
    this.save();
    if (next.playlist) this.scheduleFileCheck();
    if (next.playlist || next.deckItems || next.automation !== undefined || next.automationDeck !== undefined || next.deckCount) {
      this.refreshStandby();
    }
    if (this.settings.automation && this.settings.broadcast.fallback.enabled) setTimeout(() => void this.ensureFallback(), 0);
    this.notify();
  }

  /**
   * Opens the audio outputs and preloads the players and carts, so the first
   * fader start plays instantly. Safe to call more than once.
   */
  warmUp() {
    if (typeof AudioContext === 'undefined') return;
    this.fillEmptyDecks();
    for (const id of this.deckIds()) {
      if (this.deckItem(id)) void this.deckVoice(id);
    }
    for (const slot of this.settings.cartwall.carts) void this.cartVoice(slot);
    if (!this.library.entries.length && this.settings.libraryFolders.length) void this.rescanLibrary();
    void this.loadData().then(() => this.runAnalysis());
    this.scheduleFileCheck();
    if (!this.fileCheckInterval && playoutApi()) this.fileCheckInterval = setInterval(() => void this.checkFiles(), FILE_CHECK_MS);
    this.startBroadcastTimer();
    this.startOutputWatch();
    this.streamTitleOff ??= playoutApi()?.onStreamTitle?.((url, title) => this.onStreamTitle(url, title)) ?? null;
    void this.resumeAfterCrash();
    this.notify();
  }

  getSettings(): PlayoutSettings {
    return this.settings;
  }

  /** The players in use. */
  private deckIds(): DeckId[] {
    return activeDecks(this.settings);
  }

  /** The playout is in use: something in the playlist or loaded in a player. */
  inUse(): boolean {
    return this.settings.playlist.length > 0 || this.deckIds().some(id => !!this.settings.deckItems[id]);
  }

  /**
   * The players in use with the mixer channel their fader start is linked to, for the
   * dashboard's mapped channels. Empty while the playout is not in use.
   */
  dashboardPlayers(): Array<{ id: DeckId; channel: number; threshold: number }> {
    if (!this.inUse()) return [];
    return this.deckIds().flatMap(id => {
      const link = this.settings.decks[id].faderStart;
      const channel = this.linkedChannel(link);
      return channel === null ? [] : [{ id, channel, threshold: link.startThreshold }];
    });
  }

  /** The players in use whose fader start is on, with its mixer channel (as set up, whatever the app's mode). */
  faderStartChannels(): Array<{ id: DeckId; channel: number }> {
    return this.deckIds().flatMap(id => {
      const channel = this.configuredChannel(this.settings.decks[id].faderStart);
      return channel === null ? [] : [{ id, channel }];
    });
  }

  getSnapshot(): PlayoutSnapshot {
    const decks = {} as Record<DeckId, DeckSnapshot>;
    for (const id of DECK_IDS) decks[id] = this.deckSnapshot(id);
    const deckIds = this.deckIds();
    const carts = this.settings.cartwall.carts.map(slot => {
      const runtime = this.carts.get(slot.id);
      const voice = runtime?.slot.voice;
      const duration = voice?.duration ?? slot.track?.duration;
      const window = playWindow(slot.track ? this.getCues(slot.track) : undefined, duration);
      return {
        slot,
        playing: !!voice?.playing,
        position: voice?.position ?? 0,
        duration,
        ...window,
        error: runtime?.error ?? runtime?.slot.outputError,
      };
    });
    const cartLink = this.settings.cartwall.faderStart;
    const cartwallFaderChannel = this.linkedChannel(cartLink);
    const previewVoice = this.preview.slot.voice;
    const preview: PreviewSnapshot = {
      track: this.preview.track,
      playing: !!previewVoice?.playing,
      position: previewVoice?.position ?? 0,
      duration: previewVoice?.duration ?? this.preview.track?.duration,
      error: this.preview.error ?? this.preview.slot.outputError,
      next: this.previewNext.track
        ? {
            track: this.previewNext.track,
            playing: !!this.previewNext.slot.voice?.playing,
            position: this.previewNext.slot.voice?.position ?? 0,
          }
        : null,
    };
    return {
      settings: this.settings,
      deckIds,
      decks,
      carts,
      cartwallFaderChannel,
      cartwallFaderOpen: cartwallFaderChannel !== null && this.channelOpen(cartwallFaderChannel, cartLink),
      preview,
      library: this.library,
      anyPlaying: deckIds.some(id => decks[id].status === 'playing') || carts.some(c => c.playing) || preview.playing || !!preview.next?.playing,
      analysis: this.analysisProgress,
      missing: this.missing,
      broadcast: {
        nowPlaying: this.nowPlayingStatus,
        fallbackFiles: this.fallbackFiles?.paths.length ?? null,
        lastAction: this.lastAction,
      },
      news: this.settings.broadcast.news.map(source => {
        const download = this.newsDownloads.get(source.id);
        const modifiedAt = this.newsFiles.get(source.path)?.mtimeMs ?? null;
        return {
          id: source.id,
          name: source.name,
          path: source.path,
          modifiedAt,
          ageMinutes: modifiedAt === null ? null : Math.max(0, Math.round((Date.now() - modifiedAt) / 60_000)),
          stale: this.newsStale.has(source.id),
          dueAt: this.newsDueAt.get(source.id) ?? null,
          lastDownload: download ? { at: download.at, ok: download.ok, error: download.error, old: download.old } : null,
          downloading: this.newsDownloading.has(source.id),
        };
      }),
      canUndoPlaylist: this.playlistUndo.length > 0,
      outputsLost: [
        ...deckIds.filter(id => this.decks[id].slot.outputError),
        ...([...this.carts.values()].some(runtime => runtime.slot.outputError) ? ['cartwall' as const] : []),
      ],
    };
  }

  private deckSnapshot(id: DeckId): DeckSnapshot {
    const runtime = this.decks[id];
    const item = this.deckItem(id);
    const voice = runtime.slot.voice;
    const cues = item ? this.getCues(item) : {};
    const error = item ? runtime.error ?? runtime.slot.outputError : undefined;
    let status: DeckStatus = 'empty';
    if (item) {
      if (error) status = 'error';
      else if (voice?.playing) status = 'playing';
      else if (voice && voice.position > (cues.cueIn ?? 0) + 0.01) status = 'paused';
      else status = 'ready';
    }
    const duration = item ? voice?.duration ?? item.duration : undefined;
    const link = this.settings.decks[id].faderStart;
    const faderChannel = this.linkedChannel(link);
    return {
      id,
      item,
      status,
      position: item ? voice?.position ?? cues.cueIn ?? 0 : 0,
      duration,
      cues,
      ...playWindow(cues, duration),
      error,
      faderChannel,
      faderOpen: faderChannel !== null && this.channelOpen(faderChannel, link),
      gainDb: item ? this.trimFor(item) : 0,
      cueSource: item ? this.cueSource(item) : 'none',
      next: this.standbyItem(id),
      fading: runtime.fading && status === 'playing',
      streamTitle: item?.kind === 'stream' && item.streamUrl ? this.streamTitles.get(item.streamUrl) : undefined,
    };
  }

  private standbyItem(id: DeckId): PlaylistItem | null {
    const itemId = this.decks[id].standbyItemId;
    return itemId ? this.settings.playlist.find(item => item.id === itemId) ?? null : null;
  }

    private deckItem(id: DeckId): PlaylistItem | null {
    const itemId = this.settings.deckItems[id];
    return itemId ? this.settings.playlist.find(item => item.id === itemId) ?? null : null;
  }

  // ---------- configuration ----------

  updateDeckSettings(id: DeckId, update: { output?: OutputAssignment; faderStart?: Partial<FaderStartLink> }) {
    const current = this.settings.decks[id];
    const output = update.output ?? current.output;
    const outputChanged = !sameOutput(output, current.output);
    if (outputChanged && this.deckSnapshot(id).status === 'playing') {
      throw new Error(`Player ${id} is playing; stop it before changing its output`);
    }
    this.commit({
      decks: {
        ...this.settings.decks,
        [id]: { output, faderStart: { ...current.faderStart, ...update.faderStart } },
      },
    });
    if (outputChanged) {
      this.decks[id].slot.dispose();
      this.decks[id].standby.dispose();
      this.decks[id].standbyItemId = null;
      if (this.deckItem(id)) void this.deckVoice(id);
      this.refreshStandby();
      this.notify();
    }
  }

  updateCartwallSettings(update: { output?: OutputAssignment; faderStart?: Partial<FaderStartLink>; rows?: number; columns?: number }) {
    const current = this.settings.cartwall;
    const output = update.output ?? current.output;
    const outputChanged = !sameOutput(output, current.output);
    const rows = clampGrid(update.rows ?? current.rows, MAX_ROWS);
    const columns = clampGrid(update.columns ?? current.columns, MAX_COLUMNS);
    const carts = resizeCarts(current.carts, rows, columns);
    // Release carts that fell off the grid
    for (const cart of current.carts) {
      if (!carts.includes(cart)) this.disposeCart(cart.id);
    }
    this.commit({
      cartwall: { ...current, output, faderStart: { ...current.faderStart, ...update.faderStart }, rows, columns, carts },
    });
    if (outputChanged) {
      for (const cart of carts) {
        this.disposeCart(cart.id);
        void this.cartVoice(cart);
      }
    }
  }

  setVoiceInput(input: VoiceInput) {
    this.commit({ voiceInput: input });
  }

  setDashboardMic(mic: DashboardMic | null) {
    this.commit({ dashboardMic: mic });
  }

  updatePreviewOutput(output: OutputAssignment) {
    if (sameOutput(output, this.settings.preview)) return;
    this.preview.slot.dispose();
    clearTimeout(this.previewNext.timer);
    this.previewNext.slot.dispose();
    this.previewNext.track = null;
    this.clearPreviewThird();
    this.previewThird.slot.dispose();
    this.preview.track = null;
    this.commit({ preview: output });
  }

  /**
   * Two or three players. Switching player C off is refused while it plays;
   * whatever it had loaded goes back to the playlist.
   */
  setDeckCount(count: DeckCount) {
    if (count === this.settings.deckCount) return;
    if (count === 2) {
      if (this.deckSnapshot('C').status === 'playing') throw new Error('Player C is playing; stop it before switching it off');
      this.setDeckItem('C', null);
      this.decks.C.slot.dispose();
    }
    this.commit({ deckCount: count });
    this.fillEmptyDecks();
  }

  /** Keep only the most recent played items in the playlist; null: keep them all. */
  setKeepPlayed(count: number | null) {
    this.commit({ keepPlayed: count === null ? null : Math.max(0, Math.round(count)) });
  }

  setFollowOnAir(enabled: boolean) {
    this.commit({ followOnAir: enabled });
  }

  setAutoLoadNext(enabled: boolean) {
    this.commit({ autoLoadNext: enabled });
    if (enabled) this.fillEmptyDecks();
  }

  // ---------- mix points ----------

  /** Mix points of a track: set by hand, else (when allowed) the ones analysis found. */
  getCues(track: Pick<PlayoutTrack, 'path' | 'id'> & Partial<Pick<PlayoutTrack, 'kind' | 'duration'>>): TrackCues {
    if (track.kind === 'stream') return streamCues(track.duration);
    const key = cueKey(track);
    const manual = this.cues[key];
    if (manual) return manual;
    if (this.settings.autoCues) return this.analysis[key]?.cues ?? {};
    return {};
  }

  cueSource(track: Pick<PlayoutTrack, 'path' | 'id'> & Partial<Pick<PlayoutTrack, 'kind'>>): CueSource {
    if (track.kind === 'stream') return 'none';
    const key = cueKey(track);
    if (this.cues[key]) return 'manual';
    if (this.settings.autoCues && this.analysis[key]?.cues && Object.keys(this.analysis[key].cues).length) return 'auto';
    return 'none';
  }

  /** Measured loudness of a track (LUFS), when analysed. */
  getAnalysis(track: Pick<PlayoutTrack, 'path' | 'id'>): TrackAnalysis | undefined {
    return this.analysis[cueKey(track)];
  }

  /** Loudness correction for a player's track, dB. */
  trimFor(track: Pick<PlayoutTrack, 'path' | 'id'>): number {
    const { enabled, target } = this.settings.normalize;
    const a = this.analysis[cueKey(track)];
    if (!enabled || !a || a.lufs <= SILENT) return 0;
    return normalizeGain(a.lufs, a.peakDb, { ...DEFAULT_NORMALIZE, target });
  }

  /** Puts the current mix points and loudness correction on every loaded player and cart. */
  private applyToLoaded() {
    for (const id of this.deckIds()) {
      const item = this.deckItem(id);
      const voice = this.decks[id].slot.voice;
      if (!item || !voice) continue;
      voice.setCues(this.getCues(item));
      voice.setTrim(this.trimFor(item));
    }
    for (const id of this.deckIds()) {
      const runtime = this.decks[id];
      const item = runtime.standbyItemId ? this.settings.playlist.find(p => p.id === runtime.standbyItemId) : undefined;
      if (!item || !runtime.standby.voice) continue;
      runtime.standby.voice.setCues(this.getCues(item));
      runtime.standby.voice.setTrim(this.trimFor(item));
    }
    for (const slot of this.settings.cartwall.carts) {
      if (slot.track) this.carts.get(slot.id)?.slot.voice?.setCues(this.getCues(slot.track));
    }
  }

  /** Saves a track's mix points and applies them to wherever the track is loaded. */
  setCues(track: PlayoutTrack, cues: TrackCues, duration?: number) {
    const normalized = normalizeCues(cues, duration ?? track.duration);
    const key = cueKey(track);
    if (Object.keys(normalized).length) this.cues = { ...this.cues, [key]: normalized };
    else {
      const rest = { ...this.cues };
      delete rest[key];
      this.cues = rest;
    }
    this.persistData();
    // Cleared by hand: analysis mix points (if any) take over again
    const effective = this.getCues(track);
    for (const id of this.deckIds()) {
      const item = this.deckItem(id);
      if (item && cueKey(item) === key) this.decks[id].slot.voice?.setCues(effective);
    }
    for (const slot of this.settings.cartwall.carts) {
      if (slot.track && cueKey(slot.track) === key) this.carts.get(slot.id)?.slot.voice?.setCues(effective);
    }
    this.notify();
  }

  // ---------- mix points & analysis on disk ----------

  /** Reads the data file of the desktop app (once); moves browser-stored mix points into it on first run. */
  private loadData(): Promise<void> {
    const api = playoutApi();
    if (!api) return Promise.resolve();
    this.dataLoad ??= api.loadData().then(
      data => {
        if (data) {
          // The file wins; mix points only in browser storage (older versions) are kept too
          this.cues = { ...this.cues, ...(data.cues as Record<string, TrackCues>) };
          this.analysis = data.analysis as Record<string, TrackAnalysis>;
        }
        this.analysisProgress = { ...this.analysisProgress, analysed: Object.keys(this.analysis).length };
        if (!data) this.persistData();
        this.applyToLoaded();
        this.notify();
      },
      error => console.error('Could not read the mix points file:', error),
    );
    return this.dataLoad;
  }

  /** Saves mix points (browser storage, as a backup) and, in the desktop app, the data file. */
  private persistData() {
    if (this.frozen) return;
    try {
      localStorage.setItem(CUES_KEY, JSON.stringify(this.cues));
    } catch (error) {
      console.error('Failed to save mix points:', error);
    }
    const api = playoutApi();
    if (!api) return;
    clearTimeout(this.dataSaveTimer);
    this.dataSaveTimer = setTimeout(() => {
      void api.saveData(this.dataFile()).catch(error => console.error('Could not save the mix points file:', error));
    }, DATA_SAVE_DELAY_MS);
  }

  private dataFile(): PlayoutDataFile {
    return {
      version: 1,
      cues: this.cues as PlayoutDataFile['cues'],
      analysis: this.analysis as unknown as PlayoutDataFile['analysis'],
    };
  }

  /** The playout's part of a backup: everything but the analysis (that is measured again). */
  async backupData(): Promise<{ settings: unknown; cues: Record<string, TrackCues> }> {
    await this.loadData();
    return { settings: toStorable(this.settings), cues: this.cues };
  }

  /** Puts a backup's playout back in storage. The window has to reload after this. */
  async restoreData(backup: { settings?: unknown; cues?: unknown }) {
    const isObject = (value: unknown): value is object => !!value && typeof value === 'object' && !Array.isArray(value);
    // Checked before anything is written
    const settings = isObject(backup.settings) ? JSON.stringify(toStorable(fromStored(backup.settings))) : null;
    await this.loadData();
    const cues = isObject(backup.cues) ? { ...this.cues, ...(backup.cues as Record<string, TrackCues>) } : this.cues;
    clearTimeout(this.dataSaveTimer);
    await playoutApi()?.saveData({ ...this.dataFile(), cues: cues as PlayoutDataFile['cues'] });
    this.frozen = true;
    localStorage.setItem(CUES_KEY, JSON.stringify(cues));
    if (settings) localStorage.setItem(STORAGE_KEY, settings);
  }

  /** Save dialog with all mix points and analysis. */
  async exportData(): Promise<boolean> {
    const api = playoutApi();
    if (!api) return false;
    await this.loadData();
    return api.exportData(this.dataFile());
  }

  /** Open dialog; imported mix points replace those of the same files. Returns how many files it had, or null. */
  async importData(): Promise<number | null> {
    const api = playoutApi();
    if (!api) return null;
    await this.loadData();
    const data = await api.importData();
    if (!data) return null;
    this.cues = { ...this.cues, ...(data.cues as Record<string, TrackCues>) };
    this.analysis = { ...this.analysis, ...(data.analysis as Record<string, TrackAnalysis>) };
    this.persistData();
    this.applyToLoaded();
    this.notify();
    return Object.keys(data.cues).length;
  }

  /**
   * Analyses tracks that have no (or an outdated) analysis: the playlist first,
   * then the library when that is switched on. One at a time, in the background.
   */
  async runAnalysis() {
    if (this.analysisProgress.running || !playoutApi() || typeof OfflineAudioContext === 'undefined') return;
    const libraryState = new Map(this.library.entries.map(e => [e.path, e]));
    const stale = (path: string) => {
      const a = this.analysis[path];
      if (!a || (a.cueVersion ?? 1) < AUTO_CUE_VERSION) return true;
      const entry = libraryState.get(path);
      return !!entry && (a.mtimeMs !== entry.mtimeMs || a.size !== entry.size);
    };
    const queue: string[] = [];
    const seen = new Set<string>();
    const add = (path: string | undefined) => {
      if (path && !seen.has(path) && !this.missing.has(path) && stale(path)) {
        seen.add(path);
        queue.push(path);
      }
    };
    this.settings.playlist.forEach(item => add(item.path));
    this.settings.cartwall.carts.forEach(cart => add(cart.track?.path));
    if (this.settings.analyzeLibrary) this.library.entries.forEach(entry => add(entry.path));
    if (!queue.length) return;

    this.analysisProgress = { ...this.analysisProgress, running: true, done: 0, total: queue.length };
    this.notify();
    let lastNotify = 0;
    for (const path of queue) {
      // Switched off meanwhile: finish the playlist only
      if (!this.settings.analyzeLibrary && !this.settings.playlist.some(item => item.path === path)) continue;
      try {
        const result = await analyzeTrack({ id: path, title: path, path });
        const entry = libraryState.get(path);
        this.analysis = { ...this.analysis, [path]: { ...result, mtimeMs: entry?.mtimeMs, size: entry?.size } };
        if (this.isLoaded(path)) this.applyToLoaded();
      } catch (error) {
        // Unreadable or undecodable: remember as silent so it is not tried on every start
        console.warn('Analysis failed for', path, error);
        const entry = libraryState.get(path);
        this.analysis = { ...this.analysis, [path]: { lufs: SILENT, peakDb: SILENT, cues: {}, cueVersion: AUTO_CUE_VERSION, mtimeMs: entry?.mtimeMs, size: entry?.size } };
      }
      this.analysisProgress = {
        ...this.analysisProgress,
        done: this.analysisProgress.done + 1,
        analysed: Object.keys(this.analysis).length,
      };
      this.persistData();
      if (Date.now() - lastNotify > 500) {
        lastNotify = Date.now();
        this.notify();
      }
      // Leave room for everything else
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    this.analysisProgress = { ...this.analysisProgress, running: false };
    this.notify();
    // Things may have been added while this ran
    void this.runAnalysis();
  }

  private isLoaded(path: string) {
    return this.deckIds().some(id => this.deckItem(id)?.path === path || this.standbyItem(id)?.path === path)
      || this.settings.cartwall.carts.some(cart => cart.track?.path === path);
  }

  setNormalize(change: Partial<PlayoutSettings['normalize']>) {
    this.commit({ normalize: { ...this.settings.normalize, ...change } });
    this.applyToLoaded();
  }

  setAutoCues(enabled: boolean) {
    this.commit({ autoCues: enabled });
    this.applyToLoaded();
  }

  setAnalyzeLibrary(enabled: boolean) {
    this.commit({ analyzeLibrary: enabled });
    if (enabled) void this.runAnalysis();
  }

  // ---------- missing files ----------

  private scheduleFileCheck() {
    if (!playoutApi()) return;
    clearTimeout(this.fileCheckTimer);
    this.fileCheckTimer = setTimeout(() => void this.checkFiles(), 500);
  }

  /** Looks for playlist and player files that cannot be read, before they are due. */
  async checkFiles() {
    const api = playoutApi();
    if (!api) return;
    const paths = [...new Set([
      ...this.settings.playlist.filter(item => !item.played).map(item => item.path),
      ...this.settings.cartwall.carts.map(cart => cart.track?.path),
    ].filter((p): p is string => !!p))];
    try {
      const missing = new Set(await api.checkFiles(paths));
      const changed = missing.size !== this.missing.size || [...missing].some(p => !this.missing.has(p));
      if (!changed) return;
      this.missing = missing;
      this.refreshStandby();
      this.notify();
    } catch (error) {
      console.warn('File check failed:', error);
    }
  }

  // ---------- fader start ----------

  /** The mixer channel a link listens to now; none while the app is only a playout (no mixer). */
  private linkedChannel(link: FaderStartLink): number | null {
    return isPlayoutOnly() ? null : this.configuredChannel(link);
  }

  private configuredChannel(link: FaderStartLink): number | null {
    if (!link.enabled) return null;
    if (link.followChannelName && link.channelName) {
      const wanted = link.channelName.toLowerCase().trim();
      for (const [channel, name] of Object.entries(SettingsService.getAllChannelNames())) {
        if (name && name.toLowerCase().trim() === wanted) return Number(channel);
      }
    }
    return link.channel;
  }

  /** Forget fader positions (mixer disconnected): the next reading is a first reading again. */
  resetFaderReadings() {
    this.faderValues.clear();
    this.muteStates.clear();
    this.notify();
  }

  private channelOpen(channel: number, link: FaderStartLink) {
    return isChannelOpen(this.faderValues.get(channel), this.muteStates.get(channel), link);
  }

  /**
   * The player's linked channel is known to be closed (fader down or muted).
   * Automation does not load into or start such a player.
   */
  private deckClosed(id: DeckId): boolean {
    const link = this.settings.decks[id].faderStart;
    const channel = this.linkedChannel(link);
    if (channel === null) return false;
    return isChannelClosed(this.faderValues.get(channel), this.muteStates.get(channel), link);
  }

  /**
   * Player channels open or close: an empty player that opens gets the next item.
   * A player that closes keeps what is loaded in it; automation just does not start it.
   */
  private onDeckChannelsChanged(changed: DeckId[]) {
    if (!this.settings.automation || changed.length === 0) return;
    this.fillEmptyDecks();
  }

  private fadeDownAction(id: DeckId, link: FaderStartLink) {
    if (link.onFaderDown === 'stop') void this.stopDeck(id);
    else if (link.onFaderDown === 'pause') void this.pauseDeck(id);
  }

  /** Called for every fader move the mixer reports (channel 1-based, value in percent). */
  processFaderUpdate(channel: number, value: number) {
    const previous = this.faderValues.get(channel);
    const closedBefore = this.deckIds().filter(id => this.deckClosed(id));
    this.faderValues.set(channel, value);
    let touched = false;

    for (const id of this.deckIds()) {
      const link = this.settings.decks[id].faderStart;
      if (this.linkedChannel(link) !== channel) continue;
      touched = true;
      const edge = faderEdge(previous, value, link);
      if (edge === 'start') {
        if (link.listenToMute && this.muteStates.get(channel) === true) {
          console.log(`⏸️ Fader start ignored: player ${id} (channel ${channel} is muted)`);
        } else {
          console.log(`🎚️ Fader start: player ${id} (channel ${channel})`);
          void this.playDeck(id);
        }
      } else if (edge === 'stop') {
        this.fadeDownAction(id, link);
      }
    }

    const cartLink = this.settings.cartwall.faderStart;
    if (this.linkedChannel(cartLink) === channel) {
      touched = true;
      if (faderEdge(previous, value, cartLink) === 'stop' && cartLink.onFaderDown !== 'none') {
        console.log(`🎚️ Fader stop: cartwall (channel ${channel})`);
        this.stopAllCarts();
      }
    }

    this.onDeckChannelsChanged(this.deckIds().filter(id => closedBefore.includes(id) !== this.deckClosed(id)));
    // The first reading after connecting counts too: a fader already open must show as open
    if (touched && previous !== value) this.notify();
  }

  /**
   * Called for every mute change the mixer reports (channel 1-based). With "mute button"
   * on, a channel switched on starts the source while its fader is open (START in the
   * Mixing Station layout), and a muted channel runs the fader-down action (STOP).
   */
  processMuteUpdate(channel: number, muted: boolean) {
    const previous = this.muteStates.get(channel);
    const closedBefore = this.deckIds().filter(id => this.deckClosed(id));
    this.muteStates.set(channel, muted);
    if (previous === muted) return;
    let touched = false;

    for (const id of this.deckIds()) {
      const link = this.settings.decks[id].faderStart;
      if (!link.listenToMute || this.linkedChannel(link) !== channel) continue;
      touched = true;
      // The first reading after connecting only tells where things are
      if (previous === undefined) continue;
      if (!muted) {
        if (isFaderOpen(this.faderValues.get(channel), link)) {
          console.log(`🎚️ Channel on: start player ${id} (channel ${channel})`);
          void this.playDeck(id);
        } else {
          console.log(`⏸️ Channel on ignored: player ${id} (fader on channel ${channel} is closed)`);
        }
      } else {
        console.log(`🔇 Channel muted: player ${id} (channel ${channel})`);
        this.fadeDownAction(id, link);
      }
    }

    const cartLink = this.settings.cartwall.faderStart;
    if (cartLink.listenToMute && this.linkedChannel(cartLink) === channel) {
      touched = true;
      if (previous !== undefined && muted && cartLink.onFaderDown !== 'none') {
        console.log(`🔇 Channel muted: cartwall stops (channel ${channel})`);
        this.stopAllCarts();
      }
    }

    this.onDeckChannelsChanged(this.deckIds().filter(id => closedBefore.includes(id) !== this.deckClosed(id)));
    if (touched) this.notify();
  }

  // ---------- players ----------

  /**
   * Events of one of a player's voices. A voice can move from the standby slot to the
   * player and on to the tails, so what an event means depends on where it is now.
   */
  private deckVoiceEvents(id: DeckId, holder: { voice?: Voice }): VoiceEvents {
    const runtime = this.decks[id];
    return {
      onEnded: () => {
        const voice = holder.voice;
        if (voice && runtime.tails.has(voice)) {
          runtime.tails.delete(voice);
          runtime.voiceTails.delete(voice);
          voice.dispose();
          this.applyDucking();
          this.notify();
        } else if (voice && voice === runtime.slot.voice) {
          this.finishDeck(id, true);
        }
      },
      onError: (message, wasPlaying) => {
        const voice = holder.voice;
        if (voice && runtime.tails.delete(voice)) {
          runtime.voiceTails.delete(voice);
          voice.dispose();
          this.applyDucking();
          this.notify();
          return;
        }
        if (voice && voice !== runtime.slot.voice) return;
        runtime.error = message;
        this.notify();
        if (wasPlaying && runtime.started) void this.failDeck(id, message);
      },
      onChange: () => this.notify(),
    };
  }

  private deckVoice(id: DeckId): Promise<Voice | null> {
    const runtime = this.decks[id];
    const holder: { voice?: Voice } = {};
    return runtime.slot.get(
      this.settings.decks[id].output,
      this.deckVoiceEvents(id, holder),
      voice => {
        holder.voice = voice;
        this.syncDeckLoad(id);
      },
      () => this.notify(),
    );
  }

  private get automationDeck(): DeckId | null {
    return this.settings.automation ? singleAutomationDeck(this.settings) : null;
  }

  /** May this player load the next playlist item by itself? Not the others while automation runs through one player. */
  private autoLoads(id: DeckId) {
    const single = this.automationDeck;
    if (this.settings.automation && this.deckClosed(id)) return false;
    return this.settings.autoLoadNext && (!single || single === id);
  }

  /**
   * Automation through one player: keeps the item after the one on that player
   * loaded in a second voice on the same output, so the hand-over can overlap.
   */
  private refreshStandby() {
    const single = this.automationDeck;
    for (const id of DECK_IDS) {
      const runtime = this.decks[id];
      if (id !== single) {
        if (runtime.standbyItemId || runtime.standby.voice) {
          runtime.standby.dispose();
          runtime.standbyItemId = null;
        }
        continue;
      }
      const next = this.deckItem(id) ? nextItemToLoad(this.settings.playlist, this.settings.deckItems, this.missing) : null;
      const url = next ? trackUrl(next) : null;
      runtime.standbyItemId = next && url ? next.id : null;
      if (!next || !url) {
        runtime.standby.voice?.load(null);
        continue;
      }
      const voice = runtime.standby.voice;
      if (voice) {
        if (voice.url !== url) voice.load(url, this.getCues(next), loadOptions(next));
        voice.setTrim(this.trimFor(next));
      } else {
        const holder: { voice?: Voice } = {};
        void runtime.standby.get(
          this.settings.decks[id].output,
          this.deckVoiceEvents(id, holder),
          created => {
            holder.voice = created;
            // Loads whatever is next by now
            this.refreshStandby();
            this.notify();
          },
          () => this.notify(),
        );
      }
    }
  }

  /**
   * Automation through one player: the preloaded next item takes over the player,
   * the item on air plays out underneath. False when nothing is ready to take over.
   */
  private handOverWithin(id: DeckId): boolean {
    const runtime = this.decks[id];
    const nextId = runtime.standbyItemId;
    const next = nextId ? this.settings.playlist.find(p => p.id === nextId) : undefined;
    const incoming = runtime.standby.voice;
    if (!next || next.played || !incoming || incoming.url !== trackUrl(next)) return false;
    const current = this.deckItem(id);
    const outgoing = runtime.slot.take();
    if (outgoing?.playing) {
      runtime.tails.add(outgoing);
      if (current?.kind === 'voice') runtime.voiceTails.add(outgoing);
    } else outgoing?.dispose();
    runtime.standby.take();
    runtime.standbyItemId = null;
    runtime.slot.put(incoming);
    runtime.error = undefined;
    runtime.started = true;
    runtime.handedOver = false;
    console.log(`🤖 Automation: player ${id} → ${next.title}`);
    if (current) this.finishAsRun(current, 'handover');
    this.commit({
      playlist: current ? this.settings.playlist.map(p => (p.id === current.id ? { ...p, played: true } : p)) : this.settings.playlist,
      deckItems: { ...this.settings.deckItems, [id]: next.id },
    });
    this.stoppedByHand = false;
    this.goneOnAir(id, next);
    const intro = this.introFor(id, next, incoming);
    void (intro > 0 ? incoming.playAfter(intro) : incoming.play()).then(() => {
      this.applyDucking();
      this.notify();
    });
    this.ensureAutomationTimer();
    return true;
  }

  /** Puts the deck's current item into its voice (when the voice exists). */
  private syncDeckLoad(id: DeckId) {
    const voice = this.decks[id].slot.voice;
    if (!voice) return;
    const item = this.deckItem(id);
    const url = item ? trackUrl(item) : null;
    if (voice.url !== url) voice.load(url, item ? this.getCues(item) : {}, item ? loadOptions(item) : {});
    voice.setTrim(item ? this.trimFor(item) : 0);
    this.notify();
  }

  private setDeckItem(id: DeckId, item: PlaylistItem | null) {
    const runtime = this.decks[id];
    const previous = this.deckItem(id);
    if (previous && previous.id !== item?.id) this.finishAsRun(previous, 'eject');
    runtime.error = undefined;
    runtime.started = false;
    runtime.handedOver = false;
    runtime.fading = false;
    this.commit({ deckItems: { ...this.settings.deckItems, [id]: item?.id ?? null } });
    if (item && !trackUrl(item)) {
      runtime.error = item.kind === 'stream' ? 'The stream has no valid address' : 'File is not available (added in a browser session)';
    }
    if (runtime.slot.voice) this.syncDeckLoad(id);
    else if (item && typeof AudioContext !== 'undefined') void this.deckVoice(id);
    this.notify();
  }

  async playDeck(id: DeckId) {
    const item = this.deckItem(id);
    if (!item || this.decks[id].error) return;
    const voice = await this.deckVoice(id);
    if (!voice || voice.playing || this.deckItem(id)?.id !== item.id) return;
    this.decks[id].started = true;
    this.decks[id].fading = false;
    const intro = this.introFor(id, item);
    await (intro > 0 ? voice.playAfter(intro) : voice.play());
    if (voice.playing) {
      this.stoppedByHand = false;
      this.goneOnAir(id, item);
    }
    this.applyDucking();
    this.notify();
    this.ensureAutomationTimer();
  }

  // ---------- automation ----------

  /** Automation on: the next loaded item starts at the start-next point (or end) of the one on air. */
  setAutomation(enabled: boolean) {
    // Automation keeps the players fed from the playlist
    this.commit(enabled ? { automation: true, autoLoadNext: true } : { automation: false });
    if (enabled) {
      // What is on air now hands over when it gets there, not straight away when already past it
      for (const id of this.deckIds()) {
        const snap = this.deckSnapshot(id);
        const point = snap.cues.startNext ?? snap.end;
        this.decks[id].handedOver = snap.status === 'playing' && point !== undefined && snap.position >= point;
      }
      this.clearOtherDecks();
      this.fillEmptyDecks();
    }
    this.ensureAutomationTimer();
  }

  /** Automation through one player (null: alternate between the players). */
  setAutomationDeck(id: DeckId | null) {
    this.commit({ automationDeck: id });
    if (this.settings.automation) {
      this.clearOtherDecks();
      this.fillEmptyDecks();
    }
    this.ensureAutomationTimer();
  }

  /**
   * Automation through one player takes the playlist in order, so the other players
   * give back items they only have waiting (playing or paused ones stay).
   */
  private clearOtherDecks() {
    const single = this.automationDeck;
    if (!single) return;
    for (const id of this.deckIds()) {
      if (id !== single && this.deckSnapshot(id).status === 'ready' && !this.decks[id].started) this.setDeckItem(id, null);
    }
  }

  private ensureAutomationTimer() {
    // Automation, or an item linked to the next one (that hands over without automation too)
    const needed = this.deckIds().some(id =>
      this.decks[id].slot.voice?.playing && (this.settings.automation || !!this.deckItem(id)?.linkNext));
    // (tails need no timer: they end by themselves)
    if (needed && !this.automationTimer) {
      this.automationTimer = setInterval(() => this.checkAutomation(), AUTOMATION_TICK_MS);
    } else if (!needed && this.automationTimer) {
      clearInterval(this.automationTimer);
      this.automationTimer = undefined;
    }
  }

  /** One automation step: hands over from any player that reached its start-next point. */
  checkAutomation() {
    const auto = this.settings.automation;
    const single = this.automationDeck;
    for (const id of this.deckIds()) {
      const runtime = this.decks[id];
      if (runtime.handedOver) continue;
      const snap = this.deckSnapshot(id);
      if (snap.status !== 'playing') continue;
      // Without automation only linked items hand over; through one player only that one
      const linked = !auto && !!snap.item?.linkNext;
      if (!auto && !linked) continue;
      if (auto && single && id !== single) continue;
      const point = snap.cues.startNext ?? snap.end;
      // Without a start-next point the hand-over happens when the item ends (see finishDeck)
      if (snap.cues.startNext === undefined || point === undefined) continue;
      if (snap.position >= point - AUTOMATION_TICK_MS / 2000) {
        if (linked) {
          // The player with the next item takes over; none ready: at the end this player plays it
          const next = this.linkedTarget(id);
          if (next) {
            runtime.handedOver = true;
            console.log(`🔗 Linked: player ${id} → player ${next}`);
            void this.playDeck(next);
          }
        } else if (single) {
          // Keeps trying each tick until the next item is ready (or this one ends);
          // a closed player starts nothing
          if (!this.deckClosed(id)) this.handOverWithin(id);
        } else {
          // No open player ready yet: keeps trying each tick, and at the end this
          // player takes the next item itself (see finishDeck)
          const next = this.nextReadyDeck(id);
          if (next) {
            runtime.handedOver = true;
            console.log(`🤖 Automation: player ${id} → player ${next}`);
            void this.playDeck(next);
          }
        }
      }
    }
    this.ensureAutomationTimer();
  }

  /** The first item after this one that can play (not played, not missing). */
  private itemAfter(item: PlaylistItem): PlaylistItem | null {
    const playlist = this.settings.playlist;
    const index = playlist.findIndex(p => p.id === item.id);
    return playlist.slice(index + 1).find(p => !p.played && !(p.path && this.missing.has(p.path))) ?? null;
  }

  /** A linked item hands over to: the open player with exactly the next item ready. */
  private linkedTarget(from: DeckId): DeckId | null {
    const item = this.deckItem(from);
    const next = item ? this.itemAfter(item) : null;
    if (!next) return null;
    return this.deckIds().find(id =>
      id !== from && this.settings.deckItems[id] === next.id && this.deckSnapshot(id).status === 'ready' && !this.deckClosed(id),
    ) ?? null;
  }

  /** The open player holding the item that follows `from`'s item in the playlist. */
  private nextReadyDeck(from: DeckId | null): DeckId | null {
    const index = (itemId: string | null) => this.settings.playlist.findIndex(p => p.id === itemId);
    const fromIndex = from ? index(this.settings.deckItems[from]) : -1;
    const ready = this.deckIds()
      .filter(id => id !== from && this.deckSnapshot(id).status === 'ready' && !this.deckClosed(id))
      .map(id => ({ id, at: index(this.settings.deckItems[id]) }))
      .filter(d => d.at >= 0)
      .sort((a, b) => {
        // Items after the one on air first, in order; then anything earlier in the list
        const after = (x: number) => (x > fromIndex ? 0 : 1);
        return after(a.at) - after(b.at) || a.at - b.at;
      });
    return ready[0]?.id ?? null;
  }

  /** Output level of a player per channel (0..1), for its meter. */
  deckLevels(id: DeckId): [number, number] {
    const runtime = this.decks[id];
    const levels: [number, number] = runtime.slot.voice?.levels() ?? [0, 0];
    const bed = this.beds.get(id)?.voice;
    for (const voice of bed ? [...runtime.tails, bed] : runtime.tails) {
      const [l, r] = voice.levels();
      levels[0] = Math.max(levels[0], l);
      levels[1] = Math.max(levels[1], r);
    }
    return levels;
  }

  /** Output level of the cartwall per channel (0..1): the loudest cart. */
  cartwallLevels(): [number, number] {
    const levels: [number, number] = [0, 0];
    for (const runtime of this.carts.values()) {
      const voice = runtime.slot.voice;
      if (!voice?.playing) continue;
      const [l, r] = voice.levels();
      levels[0] = Math.max(levels[0], l);
      levels[1] = Math.max(levels[1], r);
    }
    return levels;
  }

  async pauseDeck(id: DeckId) {
    this.stoppedByHand = true;
    await this.decks[id].slot.voice?.pause();
    this.applyDucking();
    this.notify();
  }

  /**
   * "Next" from a button (Stream Deck): starts the player automation would start next and
   * fades out what is on air, unless that is already past its start-next point (then it
   * plays its outro under the new item, as at a normal hand-over).
   */
  async startNext(): Promise<{ ok: true; deck: DeckId } | { ok: false; error: string }> {
    if (this.settings.automation && this.automationDeck) {
      return { ok: false, error: `Automation runs through player ${this.automationDeck}: start next is for separate players` };
    }
    const playing = this.playingInPlaylistOrder();
    const next = this.nextReadyDeck(playing[playing.length - 1] ?? null);
    if (!next) return { ok: false, error: 'No player is ready (loaded, with its fader open)' };
    for (const id of playing) {
      const snap = this.deckSnapshot(id);
      const point = snap.cues.startNext ?? snap.end;
      // Automation must not hand over from it a second time
      this.decks[id].handedOver = true;
      if (point === undefined || snap.position < point) void this.fadeOutDeck(id);
    }
    console.log(`⏭️ Start next: player ${next}`);
    await this.playDeck(next);
    return { ok: true, deck: next };
  }

  /** The player "start next" would start now, for button feedback. */
  nextDeck(): DeckId | null {
    if (this.settings.automation && this.automationDeck) return null;
    const playing = this.playingInPlaylistOrder();
    return this.nextReadyDeck(playing[playing.length - 1] ?? null);
  }

  private playingInPlaylistOrder(): DeckId[] {
    const index = (id: DeckId) => this.settings.playlist.findIndex(p => p.id === this.settings.deckItems[id]);
    return this.deckIds().filter(id => this.deckSnapshot(id).status === 'playing').sort((a, b) => index(a) - index(b));
  }

  togglePlayDeck(id: DeckId) {
    return this.deckSnapshot(id).status === 'playing' ? this.pauseDeck(id) : this.playDeck(id);
  }

  /** Stops a player. Once the item has played it is marked played and the next one loads. */
  /** Stops a player. `byHand: false` for automation's own stops (the safety net keeps watching). */
  async stopDeck(id: DeckId, { byHand = true } = {}) {
    if (byHand) this.stoppedByHand = true;
    const runtime = this.decks[id];
    for (const tail of runtime.tails) tail.dispose();
    runtime.tails.clear();
    runtime.voiceTails.clear();
    runtime.fading = false;
    if (!this.deckItem(id)) return;
    await runtime.slot.voice?.stop();
    this.applyDucking();
    if (runtime.started) {
      // Stopped by hand (or by the fader): automation does not start the next one
      this.finishDeck(id, false);
    } else {
      this.notify();
    }
  }

  /**
   * Fades the player out (over the Fade time from the settings), then stops it like
   * the Stop button. Pressing it again while fading stops straight away.
   */
  async fadeOutDeck(id: DeckId, { byHand = true } = {}) {
    const runtime = this.decks[id];
    const voice = runtime.slot.voice;
    if (!voice || this.deckSnapshot(id).status !== 'playing') return;
    if (runtime.fading) return this.stopDeck(id, { byHand });
    runtime.fading = true;
    const itemId = this.settings.deckItems[id];
    this.notify();
    const seconds = this.settings.fadeOutSeconds;
    // The outgoing item of a one-player hand-over fades along
    for (const tail of runtime.tails) void tail.fadeOut(seconds);
    this.syncBeds();
    await voice.fadeOut(seconds);
    // Interrupted (played again, stopped or reloaded meanwhile)?
    if (!runtime.fading || runtime.slot.voice !== voice || this.settings.deckItems[id] !== itemId) return;
    runtime.fading = false;
    return this.stopDeck(id, { byHand });
  }

  setFadeOutSeconds(seconds: number) {
    this.commit({ fadeOutSeconds: Math.min(15, Math.max(0.5, seconds)) });
  }

  /** The item on a player is done: `ended` when it played to its end by itself. */
  private finishDeck(id: DeckId, ended: boolean) {
    const item = this.deckItem(id);
    if (!item) return;
    this.finishAsRun(item, ended ? 'end' : 'stop');
    // Ended by itself: if nothing follows, that is dead air, not a decision
    if (ended) this.stoppedByHand = false;
    const single = this.automationDeck;
    let playNext = false;
    /** Linked without automation and no other player was ready: this player plays the next item. */
    let linkedNext: PlaylistItem | null = null;
    if (ended && !this.settings.automation && item.linkNext && !this.decks[id].handedOver) {
      this.decks[id].handedOver = true;
      const target = this.linkedTarget(id);
      if (target) {
        console.log(`🔗 Linked: player ${id} → player ${target}`);
        void this.playDeck(target);
      } else if (!this.deckClosed(id)) {
        linkedNext = this.itemAfter(item);
      }
    } else if (ended && single === id) {
      // Automation through this player: the next item takes over now (it had no start next);
      // a closed player starts nothing
      if (!this.deckClosed(id) && this.handOverWithin(id)) return;
      playNext = !this.deckClosed(id);
    } else if (ended && this.settings.automation && !single && !this.decks[id].handedOver) {
      // Automation without a start-next point (or no open player was ready at it):
      // the next item starts when this one ends
      this.decks[id].handedOver = true;
      const next = this.nextReadyDeck(id);
      if (next) {
        console.log(`🤖 Automation: player ${id} → player ${next}`);
        void this.playDeck(next);
      } else {
        // The other players are closed (or have nothing): this player takes the next item
        playNext = !this.deckClosed(id);
      }
    }
    this.commit({
      playlist: this.settings.playlist.map(p => (p.id === item.id ? { ...p, played: true } : p)),
    });
    if (linkedNext && this.loadItemIntoDeck(id, linkedNext.id)) {
      console.log(`🔗 Linked: player ${id} plays the next item itself`);
      void this.playDeck(id);
      this.applyDucking();
      return;
    }
    if (this.autoLoads(id)) {
      this.loadNextIntoDeck(id);
      // Nothing was preloaded in time: start it as soon as it is loaded
      if (playNext && this.deckItem(id)) void this.playDeck(id);
    } else {
      this.setDeckItem(id, null);
    }
    this.applyDucking();
  }

  /**
   * The item on a player failed while it played (file unreadable, network drive gone).
   * Automation, or a link to the next item, goes on with what follows.
   */
  private async failDeck(id: DeckId, message: string) {
    const runtime = this.decks[id];
    const item = this.deckItem(id);
    if (!item) return;
    this.finishAsRun(item, 'stop');
    console.warn(`Player ${id}: “${item.title}” failed: ${message}`);
    this.note(`Player ${id}: “${item.title}” failed (${message})`);
    this.applyDucking();
    // Being faded out by hand: the fade's own end takes it from here
    if (runtime.fading || !(this.settings.automation || item.linkNext)) return;
    // With a whole drive gone, the rest of its files are skipped instead of tried one by one
    await Promise.race([this.checkFiles(), new Promise(resolve => setTimeout(resolve, FAIL_CHECK_MS))]);
    const voice = runtime.slot.voice;
    if (this.deckItem(id)?.id !== item.id || runtime.error !== message) return;
    if (voice?.playing) await voice.pause();
    if (this.deckItem(id)?.id !== item.id) return;
    this.finishDeck(id, true);
  }

  /** Automation: skips a file that plays but no longer moves on. */
  checkStalled(now = Date.now()) {
    for (const id of this.deckIds()) {
      const { slot, fading } = this.decks[id];
      const voice = slot.voice;
      if (!this.settings.automation || !voice?.playing || voice.isLive || fading || !voice.outputRunning) {
        this.lastMoved.delete(id);
        continue;
      }
      const last = this.lastMoved.get(id);
      if (!last || last.voice !== voice || last.position !== voice.position) {
        this.lastMoved.set(id, { voice, position: voice.position, at: now });
      } else if (now - last.at >= STALL_MS) {
        this.lastMoved.delete(id);
        const message = 'The audio stopped moving';
        this.decks[id].error = message;
        void this.failDeck(id, message);
      }
    }
  }

  ejectDeck(id: DeckId) {
    if (this.deckSnapshot(id).status === 'playing') return;
    this.setDeckItem(id, null);
  }

  seekDeck(id: DeckId, seconds: number) {
    this.decks[id].slot.voice?.seek(seconds);
  }

  /** Loads a specific playlist item. Refused while that player is playing. */
  loadItemIntoDeck(id: DeckId, itemId: string): boolean {
    if (this.deckSnapshot(id).status === 'playing') return false;
    const item = this.settings.playlist.find(p => p.id === itemId);
    if (!item) return false;
    if (!this.deckIds().includes(id)) return false;
    const other = this.deckIds().find(d => d !== id && this.settings.deckItems[d] === itemId);
    if (other) {
      if (this.deckSnapshot(other).status === 'playing') return false;
      this.setDeckItem(other, null);
    }
    if (item.played) {
      this.commit({ playlist: this.settings.playlist.map(p => (p.id === itemId ? { ...p, played: false, ...NOT_AIRED } : p)) });
    }
    this.setDeckItem(id, this.settings.playlist.find(p => p.id === itemId)!);
    return true;
  }

  private loadNextIntoDeck(id: DeckId) {
    const deckItems = { ...this.settings.deckItems, [id]: null };
    this.setDeckItem(id, nextItemToLoad(this.settings.playlist, deckItems, this.missing));
  }

  private fillEmptyDecks() {
    if (!this.settings.autoLoadNext) return;
    for (const id of this.deckIds()) {
      if (!this.settings.deckItems[id] && this.autoLoads(id)) {
        const next = nextItemToLoad(this.settings.playlist, this.settings.deckItems, this.missing);
        if (next) this.setDeckItem(id, next);
      }
    }
  }

  // ---------- broadcast: settings ----------

  updateBroadcast(next: BroadcastSettings) {
    const before = this.settings.broadcast;
    this.commit({ broadcast: next });
    if (next.fallback.folder !== before.fallback.folder) this.fallbackFiles = null;
    if (next.duckDb !== before.duckDb) this.applyDucking();
    // News sources changed: look at them straight away
    if (next.news !== before.news) this.newsCheckedAt = 0;
    this.startBroadcastTimer();
  }

  /** Folder dialog for the fallback; returns the folder or null. */
  async pickFallbackFolder(): Promise<string | null> {
    const folder = await playoutApi()?.pickFolder();
    if (!folder) return null;
    // Choosing a folder switches the fallback on
    this.updateBroadcast({ ...this.settings.broadcast, fallback: { enabled: true, folder } });
    void this.loadFallbackFiles(true);
    return folder;
  }

  private note(text: string) {
    console.log(`🤖 ${text}`);
    this.lastAction = { at: Date.now(), text };
    this.notify();
  }

  private startBroadcastTimer() {
    if (this.broadcastTimer || typeof window === 'undefined') return;
    this.broadcastTimer = setInterval(() => this.broadcastTick(), BROADCAST_TICK_MS);
  }

  private broadcastTick() {
    const now = Date.now();
    this.checkHourlyNews(now);
    this.checkSchedule(now);
    this.checkDeadAir(now);
    this.checkStalled(now);
    this.syncBeds();
    if (now - this.newsCheckedAt >= NEWS_CHECK_MS) {
      this.newsCheckedAt = now;
      void this.checkNews(now);
    }
    // Once a second: what is on air, for after a crash
    if (++this.broadcastTicks % Math.round(1000 / BROADCAST_TICK_MS) === 0) this.saveResume(now);
  }

  // ---------- broadcast: crash recovery ----------

  private saveResume(now = Date.now()) {
    if (this.frozen) return;
    const decks = this.deckIds()
      .filter(id => this.decks[id].slot.voice?.playing && this.settings.deckItems[id])
      .map(id => ({
        id,
        itemId: this.settings.deckItems[id]!,
        position: this.decks[id].slot.voice!.position,
        startedAt: this.onAir.get(this.settings.deckItems[id]!)?.startedAt,
      }));
    try {
      if (decks.length) localStorage.setItem(RESUME_KEY, JSON.stringify({ savedAt: now, decks } satisfies ResumeState));
      else localStorage.removeItem(RESUME_KEY);
    } catch {
      // Storage full or unavailable: nothing to resume then
    }
  }

  /**
   * Reloads the window after the interface failed. Like after a crash, the players carry on
   * where they were when "carry on after a crash" is on; otherwise this stops them.
   */
  reloadAfterError() {
    this.saveResume();
    this.keepResume = true;
    window.location.reload();
  }

  private clearResume() {
    try {
      localStorage.removeItem(RESUME_KEY);
    } catch {
      // ignore
    }
  }

  /**
   * After a crash (the window reloads) or a forced restart: plays on from where the
   * item on air was, plus the time the restart took. Once per start.
   */
  async resumeAfterCrash(now = Date.now()) {
    if (this.resumed) return;
    this.resumed = true;
    let saved: ResumeState | null;
    try {
      saved = JSON.parse(localStorage.getItem(RESUME_KEY) || 'null');
      localStorage.removeItem(RESUME_KEY);
    } catch {
      return;
    }
    if (!saved || !Array.isArray(saved.decks) || !this.settings.broadcast.resumeAfterCrash) return;
    const elapsed = (now - saved.savedAt) / 1000;
    if (!(elapsed >= 0 && elapsed <= RESUME_MAX_SECONDS)) return;
    for (const entry of saved.decks) {
      if (!this.deckIds().includes(entry.id) || this.settings.deckItems[entry.id] !== entry.itemId) continue;
      const item = this.deckItem(entry.id);
      const voice = await this.deckVoice(entry.id);
      if (!item || !voice) continue;
      if (entry.startedAt) this.onAir.set(item.id, { startedAt: entry.startedAt, deck: entry.id });
      await this.continueDeck(entry.id, item, voice, entry.position + elapsed, 'Restarted after a crash');
    }
  }

  /** Plays on at the position an interrupted item would have reached by now. */
  private async continueDeck(id: DeckId, item: PlaylistItem, voice: Voice, position: number, why: string) {
    const end = this.deckSnapshot(id).end ?? item.duration;
    this.decks[id].started = true;
    if (end !== undefined && position >= end - 0.5) {
      // It would have ended meanwhile: carry on with what follows
      this.note(`${why}: “${item.title}” had ended, continuing with the next item`);
      this.finishDeck(id, true);
      return;
    }
    voice.seek(position);
    await this.playDeck(id);
    this.note(`${why}: player ${id} continues “${item.title}” at ${Math.round(position)} s`);
  }

  // ---------- audio outputs that come and go ----------

  private startOutputWatch() {
    if (this.outputTimer) return;
    this.outputTimer = setInterval(() => void this.checkOutputs(), OUTPUT_CHECK_MS);
    navigator.mediaDevices?.addEventListener?.('devicechange', () => setTimeout(() => void this.checkOutputs(), OUTPUT_SETTLE_MS));
  }

  /** Notices outputs that were unplugged, and takes them into use again when they are back. */
  async checkOutputs(now = Date.now()) {
    if (this.outputsChecking) return;
    this.outputsChecking = true;
    try {
      const { decks, cartwall, preview } = this.settings;
      const used = [...this.deckIds().map(id => decks[id].output), cartwall.output, preview];
      const lost = await outputs.refresh(used.some(output => output.pipewire));
      if (lost.size) this.loseOutputs(lost, now);
      await this.recoverOutputs();
    } catch (error) {
      console.warn('Audio output check failed:', error);
    } finally {
      this.outputsChecking = false;
    }
  }

  private loseOutputs(lost: ReadonlySet<string>, now: number) {
    const gone = (slot: VoiceSlot) => !!slot.voice && lost.has(slot.voice.deviceId);
    const names: string[] = [];
    for (const id of DECK_IDS) {
      const runtime = this.decks[id];
      for (const tail of runtime.tails) {
        if (!lost.has(tail.deviceId)) continue;
        runtime.tails.delete(tail);
        runtime.voiceTails.delete(tail);
        tail.dispose();
      }
      const bed = this.beds.get(id);
      if (bed && lost.has(bed.voice.deviceId)) {
        this.beds.delete(id);
        bed.voice.dispose();
      }
      if (gone(runtime.standby)) {
        runtime.standby.dispose();
        runtime.standbyItemId = null;
      }
      if (!gone(runtime.slot)) continue;
      const voice = runtime.slot.voice!;
      const item = this.deckItem(id);
      // One that was being faded out by hand does not come back
      const playing = voice.playing && !runtime.fading;
      if (item) {
        this.lostDecks.set(id, { itemId: item.id, position: voice.position, at: now, playing });
        this.finishAsRun(item, 'stop');
      }
      if (playing) this.stoppedByHand = false;
      runtime.fading = false;
      runtime.slot.lost();
      names.push(`player ${id}`);
    }
    let carts = false;
    for (const [cartId, runtime] of this.carts) {
      if (!gone(runtime.slot)) continue;
      this.finishCartAsRun(cartId, 'stop');
      runtime.slot.lost();
      carts = true;
    }
    if (carts) names.push('the cartwall');
    if (gone(this.preview.slot)) this.preview.slot.dispose();
    if (gone(this.previewNext.slot)) this.previewNext.slot.dispose();
    if (gone(this.previewThird.slot)) this.previewThird.slot.dispose();
    if (names.length) {
      console.warn(`🔌 Audio output disconnected: ${names.join(', ')}`);
      this.note(`Audio output disconnected: ${names.join(', ')}`);
    }
    this.applyDucking();
    this.notify();
  }

  private async recoverOutputs() {
    // Something else plays meanwhile (another output): then nothing starts by itself
    const otherOnAir = this.playoutOnAir();
    for (const id of this.deckIds()) {
      const { slot } = this.decks[id];
      if (!slot.outputError || !outputs.isAvailable(this.settings.decks[id].output)) continue;
      const voice = await this.deckVoice(id);
      if (!voice) continue;
      console.log(`🔌 Player ${id}: audio output is back`);
      const lost = this.lostDecks.get(id);
      this.lostDecks.delete(id);
      const item = this.deckItem(id);
      if (!lost || !item || item.id !== lost.itemId) continue;
      const elapsed = (Date.now() - lost.at) / 1000;
      const resume = lost.playing && !otherOnAir && !this.stoppedByHand && !this.deckClosed(id)
        && this.settings.broadcast.resumeAfterCrash && elapsed <= RESUME_MAX_SECONDS;
      if (resume) await this.continueDeck(id, item, voice, lost.position + elapsed, 'Audio output is back');
      else voice.seek(lost.position);
    }
    if (outputs.isAvailable(this.settings.cartwall.output)) {
      for (const slot of this.settings.cartwall.carts) {
        if (this.carts.get(slot.id)?.slot.outputError) await this.cartVoice(slot);
      }
    }
    if (this.automationDeck && !this.decks[this.automationDeck].standby.voice) this.refreshStandby();
  }

  // ---------- broadcast: as-run log ----------

  /** Remembers that an item went on air (once per item, not again after a pause), and announces it. */
  private goneOnAir(id: DeckId, item: PlaylistItem) {
    if (this.onAir.has(item.id)) return;
    if (item.kind === 'stream' && item.streamUrl) this.streamTitles.delete(item.streamUrl);
    const startedAt = Date.now();
    this.onAir.set(item.id, { startedAt, deck: id });
    this.commit({ playlist: this.settings.playlist.map(p => (p.id === item.id ? { ...p, startedAt, endedAt: undefined, ended: undefined } : p)) });
    if (item.kind !== 'voice') this.announce(item);
    if (item.hourly || (item.planAt !== undefined && item.fixedTime)) this.dropOvertaken();
  }

  private finishAsRun(item: PlaylistItem, ended: AsRunEntry['ended']) {
    const entry = this.onAir.get(item.id);
    if (!entry) return;
    this.onAir.delete(item.id);
    const endedAt = Date.now();
    this.commit({ playlist: this.settings.playlist.map(p => (p.id === item.id ? { ...p, endedAt, ended } : p)) });
    if (item.path) catalogService.notePlayed(item.path, entry.startedAt);
    if (item.path) this.recentPaths = [item.path, ...this.recentPaths.filter(p => p !== item.path)].slice(0, 100);
    if (!this.settings.broadcast.asRun) return;
    void broadcastApi()?.asRunAppend({
      startedAt: entry.startedAt,
      endedAt,
      duration: item.duration,
      source: item.kind === 'voice' ? 'voice' : item.kind === 'stream' ? 'stream' : item.fallback ? 'fallback' : 'player',
      player: entry.deck,
      artist: item.artist,
      title: item.title,
      album: item.album,
      year: item.year,
      genre: item.genre,
      path: item.path ?? item.streamUrl,
      ended,
      ...(item.ad ? { ad: item.ad } : {}),
    }).catch(error => console.warn('As-run log failed:', error));
  }

  private finishCartAsRun(cartId: string, ended: AsRunEntry['ended']) {
    const startedAt = this.cartsOnAir.get(cartId);
    if (startedAt === undefined) return;
    this.cartsOnAir.delete(cartId);
    const track = this.cartSlot(cartId)?.track;
    if (track?.path) catalogService.notePlayed(track.path, startedAt);
    if (!track || !this.settings.broadcast.asRun) return;
    void broadcastApi()?.asRunAppend({
      startedAt,
      endedAt: Date.now(),
      duration: track.duration,
      source: 'cart',
      player: 'Cart',
      artist: track.artist,
      title: track.title,
      album: track.album,
      year: track.year,
      genre: track.genre,
      path: track.path,
      ended,
    }).catch(error => console.warn('As-run log failed:', error));
  }

  // ---------- broadcast: now playing ----------

  private announce(track: PlayoutTrack) {
    const outputs = this.settings.broadcast.nowPlaying;
    const api = broadcastApi();
    if (!api || !(outputs.textFile.enabled || outputs.webhook.enabled || outputs.icecast.enabled)) return;
    const text = formatNowPlaying(outputs.textFile.template, track);
    void api.publishNowPlaying({
      text,
      track: { artist: track.artist, title: track.title, album: track.album, year: track.year, genre: track.genre, duration: track.duration, kind: track.kind },
      outputs,
    }).then(
      errors => {
        this.nowPlayingStatus = { at: Date.now(), text, errors };
        if (Object.keys(errors).length) console.warn('Now playing not sent everywhere:', errors);
        this.notify();
      },
      error => {
        this.nowPlayingStatus = { at: Date.now(), text, errors: { webhook: error instanceof Error ? error.message : String(error) } };
        this.notify();
      },
    );
  }

  /** Sends the item on air (or a test line) to the now-playing outputs. */
  testNowPlaying() {
    const onAir = this.deckIds().map(id => this.deckItem(id)).find((item, i) => item && this.decks[this.deckIds()[i]].slot.voice?.playing);
    this.announce(onAir ?? { id: 'test', title: 'Test title', artist: 'Test artist' });
  }

  // ---------- broadcast: voice tracks ----------

  /** Ducks the other players (and outgoing items) while a voice track plays. */
  private applyDucking() {
    const duck = this.settings.broadcast.duckDb;
    // A voice track on a player, or one still playing out under the item after it
    const voiceOnAir = this.deckIds().some(id =>
      (this.deckItem(id)?.kind === 'voice' && this.decks[id].slot.voice?.playing)
      || [...this.decks[id].voiceTails].some(tail => tail.playing));
    for (const id of DECK_IDS) {
      const runtime = this.decks[id];
      const isVoice = this.deckItem(id)?.kind === 'voice';
      runtime.slot.voice?.setDuck(voiceOnAir && !isVoice ? duck : 0);
      for (const tail of runtime.tails) tail.setDuck(voiceOnAir && !runtime.voiceTails.has(tail) ? duck : 0);
    }
    this.syncBeds();
  }

  // ---------- broadcast: beds under the news ----------

  /** The bed set for this item's news source, if it has one. */
  private bedFor(item: PlaylistItem | null): { path: string; gainDb: number; newsAt: number } | null {
    if (!item?.path) return null;
    const bed = this.settings.broadcast.news.find(s => s.path === item.path && s.bed?.enabled && s.bed.path)?.bed;
    return bed ? { path: bed.path, gainDb: bed.gainDb, newsAt: bed.newsAt } : null;
  }

  /** Seconds of bed before this item comes in, when it starts from the top now (0: none). */
  private introFor(id: DeckId, item: PlaylistItem, voice = this.decks[id].slot.voice): number {
    const bed = this.bedFor(item);
    if (!bed || bed.newsAt <= 0 || !voice || voice.isLive) return 0;
    // Resuming halfway (after a pause or a crash) goes on without the intro
    return voice.position <= (this.getCues(item).cueIn ?? 0) + 0.05 ? bed.newsAt : 0;
  }

  private endBed(id: DeckId, seconds: number) {
    const bed = this.beds.get(id);
    if (!bed) return;
    this.beds.delete(id);
    clearTimeout(bed.dropTimer);
    void bed.voice.fadeOut(seconds).then(() => bed.voice.dispose());
  }

  /**
   * Keeps each player's bed in step with its news item: it starts when the news plays,
   * pauses with it, and fades out when the news ends, is stopped or faded, or hands over.
   * Called after every change on the players, and on the broadcast tick.
   */
  private syncBeds() {
    for (const id of DECK_IDS) {
      const runtime = this.decks[id];
      const item = this.deckItem(id);
      const playing = !!runtime.slot.voice?.playing && !runtime.fading;
      const live = item && !item.played ? item : null;
      const bed = this.beds.get(id);
      if (bed) {
        const deckVoice = runtime.slot.voice;
        // Paused (or stopped) during the intro: it starts over from the top next time
        const introBroken = !playing && !!live && !!deckVoice && deckVoice.position <= (this.getCues(live).cueIn ?? 0) + 0.05;
        if (bed.itemId !== live?.id || runtime.fading || !runtime.started || introBroken) {
          this.endBed(id, runtime.fading ? this.settings.fadeOutSeconds : introBroken ? 0.1 : BED_FADE_SECONDS);
        } else if (playing && !bed.voice.playing) {
          void bed.voice.play();
        } else if (!playing && bed.voice.playing) {
          void bed.voice.pause();
        }
        continue;
      }
      if (playing && live && !this.bedsStarting.has(id)) {
        const wanted = this.bedFor(live);
        if (wanted) void this.startBed(id, live.id, wanted);
      }
    }
  }

  private async startBed(id: DeckId, itemId: string, bed: { path: string; gainDb: number; newsAt: number }) {
    const track = tracksFromPaths([bed.path])[0];
    const url = trackUrl(track);
    if (!url) return;
    this.bedsStarting.add(id);
    let voice: Voice | null = null;
    try {
      voice = await createVoice(this.settings.decks[id].output, {
        onEnded: () => {},
        onError: message => {
          const current = this.beds.get(id);
          if (current?.voice !== voice) return;
          this.beds.delete(id);
          voice?.dispose();
          this.note(`News bed could not play: ${message}`);
          this.notify();
        },
        onChange: () => {},
      });
    } catch (error) {
      console.warn('News bed: no output', error);
    } finally {
      this.bedsStarting.delete(id);
    }
    if (!voice) return;
    // Still wanted now that the voice is there?
    const item = this.deckItem(id);
    if (item?.id !== itemId || item.played || this.beds.has(id) || !this.decks[id].slot.voice?.playing || this.decks[id].fading) {
      voice.dispose();
      return;
    }
    const cues = this.getCues(track);
    voice.load(url, cues);
    voice.loop = true;
    const deckVoice = this.decks[id].slot.voice!;
    // An intro plays at full level, then the bed drops under the news
    const intro = deckVoice.inIntro;
    voice.setTrim(this.trimFor(track) + (intro ? 0 : bed.gainDb));
    const entry: { itemId: string; voice: Voice; dropTimer?: ReturnType<typeof setTimeout> } = { itemId, voice };
    this.beds.set(id, entry);
    await voice.play(true);
    if (this.beds.get(id) !== entry) return;
    if (intro && deckVoice.inIntro) {
      // The bed took a moment to start: the news comes in at its point in the bed
      const left = Math.max(0, bed.newsAt - (voice.position - (cues.cueIn ?? 0)));
      deckVoice.retimeIntro(left);
      entry.dropTimer = setTimeout(() => voice.setTrim(this.trimFor(track) + bed.gainDb, BED_DROP_SECONDS), left * 1000);
    } else if (intro) {
      voice.setTrim(this.trimFor(track) + bed.gainDb, BED_DROP_SECONDS);
    }
    this.notify();
  }

  /**
   * Pre-listens a news bed on the preview output: the bed from `from` seconds (from its
   * cue in), at full level, and the news coming in at `newsAt` with the bed dropping to
   * `gainDb`. Uses the given, possibly unsaved, settings.
   */
  async previewNewsBed(bedPath: string, newsPath: string, newsAt: number, gainDb: number, from = 0) {
    await this.stopPreviewNext();
    const [bedVoice, newsVoice] = await Promise.all([this.previewVoice(), this.previewNextVoice()]);
    if (!bedVoice || !newsVoice) return;
    const [bedTrack, newsTrack] = tracksFromPaths([bedPath, newsPath]);
    const bedUrl = trackUrl(bedTrack);
    const newsUrl = trackUrl(newsTrack);
    if (!bedUrl || !newsUrl) {
      this.preview.error = 'File is not available';
      this.notify();
      return;
    }
    const bedCues = this.getCues(bedTrack);
    const newsCues = this.getCues(newsTrack);
    const bedIn = bedCues.cueIn ?? 0;
    const start = Math.min(from, newsAt);
    this.preview.track = bedTrack;
    this.preview.withCues = true;
    this.preview.error = undefined;
    bedVoice.load(bedUrl, bedCues);
    bedVoice.loop = true;
    this.previewNext.track = newsTrack;
    newsVoice.load(newsUrl, newsCues);
    newsVoice.setTrim(this.trimFor(newsTrack));
    const level = this.trimFor(bedTrack);
    bedVoice.setTrim(level + (from >= newsAt ? gainDb : 0));
    bedVoice.seek(bedIn + start);
    await bedVoice.play();
    const wait = Math.max(0, newsAt - start);
    const timer = setTimeout(() => {
      if (this.previewNext.timer !== timer) return;
      this.previewNext.timer = undefined;
      bedVoice.setTrim(level + gainDb, BED_DROP_SECONDS);
      if (from > newsAt) newsVoice.seek((newsCues.cueIn ?? 0) + from - newsAt);
      void newsVoice.play(from <= newsAt).then(() => this.notify());
    }, wait * 1000);
    this.previewNext.timer = timer;
    this.notify();
  }

  // ---------- broadcast: news ----------

  /**
   * News files (and other files that are replaced regularly): picks up a replaced file,
   * checks the age of one that is about to play, and runs scheduled downloads.
   */
  async checkNews(now = Date.now()) {
    const sources = this.settings.broadcast.news.filter(source => source.path);
    const api = broadcastApi();
    if (this.newsChecking || !api?.newsStat) return;
    // Only an address: the first download gives it a file
    for (const source of this.settings.broadcast.news) if (!source.path) this.maybeDownloadNews(source, now);
    if (!sources.length) return;
    this.newsChecking = true;
    try {
      const stats = await api.newsStat(sources.map(source => source.path));
      for (const [i, source] of sources.entries()) {
        const stat = stats[i] ?? null;
        const before = this.newsFiles.get(source.path);
        this.newsFiles.set(source.path, stat ? { mtimeMs: stat.mtimeMs, size: stat.size } : null);
        // Also on the first look: the file may have been replaced while the app was closed
        const replaced = !!stat && (before === undefined || !before || before.mtimeMs !== stat.mtimeMs || before.size !== stat.size);
        if (replaced) await this.newsReplaced(source, before !== undefined);
      }
      this.checkNewsAge(now);
      for (const source of sources) this.maybeDownloadNews(source, now);
    } catch (error) {
      console.warn('News check failed:', error);
    } finally {
      this.newsChecking = false;
      this.notify();
    }
  }

  /**
   * A news file was replaced: its new length goes to the playlist and the carts, mix points
   * set by hand keep their distance to the end, and players that have it waiting load it again.
   */
  private async newsReplaced(source: NewsSource, announce: boolean) {
    const path = source.path;
    let duration: number | undefined;
    try {
      duration = (await playoutApi()?.describe([path]))?.[0]?.duration ?? undefined;
    } catch {
      duration = undefined;
    }
    if (duration === undefined) {
      const url = trackUrl({ id: path, title: path, path });
      duration = url ? await probeDuration(url) : undefined;
    }
    const playingItem = (itemId: string) => this.isPlayingItem(itemId);
    const old = this.settings.playlist.find(p => p.path === path && p.duration !== undefined)?.duration
      ?? this.settings.cartwall.carts.find(c => c.track?.path === path)?.track?.duration;
    const manual = this.cues[path];
    if (duration !== undefined && old !== undefined && duration !== old && manual) {
      // "Start next 2 s before the end" stays 2 s before the end of the new file
      const delta = duration - old;
      const shifted: TrackCues = { ...manual };
      if (manual.startNext !== undefined) shifted.startNext = manual.startNext + delta;
      if (manual.cueOut !== undefined) shifted.cueOut = manual.cueOut + delta;
      this.cues = { ...this.cues, [path]: normalizeCues(shifted, duration) };
      this.persistData();
    }
    // The analysis was of the old file
    if (this.analysis[path]) {
      const rest = { ...this.analysis };
      delete rest[path];
      this.analysis = rest;
    }
    if (duration !== undefined) {
      this.commit({
        playlist: this.settings.playlist.map(p => (p.path === path && !playingItem(p.id) ? { ...p, duration } : p)),
        cartwall: {
          ...this.settings.cartwall,
          carts: this.settings.cartwall.carts.map(c => (c.track?.path === path ? { ...c, track: { ...c.track, duration } } : c)),
        },
      });
    }
    for (const id of this.deckIds()) {
      const item = this.deckItem(id);
      const runtime = this.decks[id];
      const voice = runtime.slot.voice;
      if (item?.path === path && voice && !voice.playing) voice.load(trackUrl(item), this.getCues(item), loadOptions(item));
      if (this.standbyItem(id)?.path === path && runtime.standby.voice && !runtime.standby.voice.playing) runtime.standby.voice.load(null);
    }
    this.refreshStandby();
    for (const slot of this.settings.cartwall.carts) {
      const voice = this.carts.get(slot.id)?.slot.voice;
      if (slot.track?.path === path && voice && !voice.playing) voice.load(trackUrl(slot.track), this.getCues(slot.track));
    }
    if (announce) this.note(`${source.name}: new file${duration !== undefined ? ` (${Math.round(duration)} s)` : ''}`);
    void this.runAnalysis();
  }

  /** When each news file is next expected on air, and whether it is too old for that. */
  private checkNewsAge(now: number) {
    const playlist = this.settings.playlist.filter(item => !(item.path && this.missing.has(item.path)));
    const plan = planPlaylist(
      playlist,
      this.deckIds().map(id => ({
        itemId: this.settings.deckItems[id],
        playing: !!this.decks[id].slot.voice?.playing,
        position: this.decks[id].slot.voice?.position ?? 0,
      })),
      item => this.getCues(item),
      now,
      { starts: this.scheduled(now), softMaxLate: this.settings.broadcast.softMaxLate },
    );
    for (const source of this.settings.broadcast.news) {
      const due = playlist
        .filter(item => item.path === source.path && !item.played && !this.isPlayingItem(item.id))
        .map(item => plan.starts.get(item.id))
        .filter((at): at is number => at !== undefined)
        .sort((a, b) => a - b)[0] ?? null;
      this.newsDueAt.set(source.id, due);
      const modified = this.newsFiles.get(source.path)?.mtimeMs;
      const old = this.newsTooOld(source, now);
      const stale = !!source.path && due !== null && due - now <= NEWS_DUE_WINDOW_MS && old;
      if (stale && !this.newsStale.has(source.id)) {
        const age = modified === undefined ? 'missing' : `${Math.round((now - modified) / 60_000)} min old`;
        this.note(`${source.name} plays at ${this.clockOf(due)} but the file is ${age}`);
      }
      if (stale) this.newsStale.add(source.id);
      else this.newsStale.delete(source.id);
    }
  }

  private newsTooOld(source: NewsSource, now: number) {
    const modified = this.newsFiles.get(source.path)?.mtimeMs;
    return modified === undefined || now - modified > source.maxAgeMinutes * 60_000;
  }

  /** Automation: puts news that plays every hour in the playlist, just before its time. */
  checkHourlyNews(now = Date.now()) {
    if (!this.settings.automation) return;
    for (const source of this.settings.broadcast.news) {
      if (!source.play?.enabled || !source.path || !this.newsFiles.has(source.path)) continue;
      const at = lastHourlyTime(source.play.minute, now) + 3600_000;
      const key = `${source.id}@${at}`;
      if (at - now > NEWS_INSERT_MS || this.newsInserted.has(key)) continue;
      this.newsInserted.add(key);
      const clock = this.clockOf(at);
      if (!this.newsFiles.get(source.path)) {
        this.note(`${source.name} of ${clock} left out: the file is not there`);
        continue;
      }
      if (source.skipWhenOld && this.newsTooOld(source, now)) {
        this.note(`${source.name} of ${clock} left out: the file is too old`);
        continue;
      }
      const { playlist } = this.settings;
      // Placed by hand already, or before a restart
      if (playlist.some(p => p.path === source.path && !p.played && fixedTimeAt(p.fixedTime, now) === at)) continue;
      const sameTime = (p: PlaylistItem) => {
        const fixed = p.planAt !== undefined && !p.played && !this.isPlayingItem(p.id) ? fixedTimeAt(p.fixedTime, now) : null;
        return fixed !== null && Math.abs(fixed - at) < 60_000;
      };
      // A planned hour that starts at this time follows the news instead of cutting it off
      const planned = playlist.find(sameTime);
      const kept = playlist.filter(p => !(p.hourly && p.played && p.path === source.path)).map(p => {
        if (!sameTime(p)) return p;
        const rest = { ...p };
        delete rest.fixedTime;
        delete rest.fixedMode;
        return rest;
      });
      if (planned || kept.length !== playlist.length) this.commit({ playlist: kept });
      // Right before that hour, so a fill block that led up to it now leads up to the news
      const before = planned ? kept.findIndex(p => p.id === planned.id) : -1;
      this.addToPlaylist([{
        ...tracksFromPaths([source.path])[0],
        title: source.name || titleFromPath(source.path),
        fixedTime: clock,
        fixedMode: source.play.mode,
        hourly: true,
      } as PlaylistItem], before >= 0 ? before : this.nextInsertIndex());
    }
  }

  /** A timed item whose news file is too old, with the source set to leave it out then. */
  private skipOldNews(item: PlaylistItem, now: number): boolean {
    const source = item.path ? this.settings.broadcast.news.find(s => s.path === item.path && s.skipWhenOld) : undefined;
    if (!source || !this.newsTooOld(source, now)) return false;
    this.commit({ playlist: this.settings.playlist.map(p => (p.id === item.id ? { ...p, played: true } : p)) });
    for (const id of this.deckIds()) {
      if (this.settings.deckItems[id] !== item.id) continue;
      if (this.autoLoads(id)) this.loadNextIntoDeck(id);
      else this.setDeckItem(id, null);
    }
    this.note(`${source.name} left out: the file is too old`);
    return true;
  }

  /** Scheduled download: every hour from the set minute on, until there is a fresh bulletin. */
  private maybeDownloadNews(source: NewsSource, now: number) {
    const { download } = source;
    if (!download.enabled || !isStreamUrl(download.url)) return;
    const due = lastHourlyTime(download.minute, now);
    const last = this.newsDownloads.get(source.id);
    if (last) {
      if (last.at >= due && last.ok && !last.old) return;
      if (now - last.at < (now - due < NEWS_RETRY_SOON_MS ? NEWS_RETRY_MS : NEWS_RETRY_LATER_MS)) return;
    }
    void this.downloadNews(source.id);
  }

  /** Downloads a news file now (also the "download now" button). */
  async downloadNews(sourceId: string) {
    const source = this.settings.broadcast.news.find(s => s.id === sourceId);
    const api = broadcastApi();
    if (!source || !api?.newsDownload || this.newsDownloading.has(sourceId)) return;
    if (!isStreamUrl(source.download.url)) return;
    this.newsDownloading.add(sourceId);
    this.notify();
    let result: { ok: true; bytes: number; modifiedAt?: number } | { ok: false; error: string };
    try {
      const path = source.path || await this.giveNewsPath(source);
      const { url, user = '', password = '' } = source.download;
      result = await (user || password ? api.newsDownload(url, path, { user, password }) : api.newsDownload(url, path));
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    this.newsDownloading.delete(sourceId);
    const old = result.ok && result.modifiedAt !== undefined && Date.now() - result.modifiedAt > source.maxAgeMinutes * 60_000;
    this.newsDownloads.set(sourceId, { at: Date.now(), ok: result.ok, error: result.ok ? undefined : result.error, old });
    this.note(!result.ok ? `${source.name}: download failed (${result.error})`
      : old ? `${source.name}: downloaded, but the server still has an old one` : `${source.name}: downloaded`);
    // Pick up the new file right away
    this.newsCheckedAt = 0;
    this.notify();
  }

  /** A news source with only an address: the app keeps its file in its own folder. */
  private async giveNewsPath(source: NewsSource): Promise<string> {
    const path = await broadcastApi()?.newsPath?.(source.id, source.download.url);
    if (!path) throw new Error('Choose a file to save the download in');
    const { broadcast } = this.settings;
    this.commit({ broadcast: { ...broadcast, news: broadcast.news.map(s => (s.id === source.id && !s.path ? { ...s, path } : s)) } });
    return path;
  }

  /** Puts a news file in the playlist (by default as the next item). */
  addNewsToPlaylist(sourceId: string, index = this.nextInsertIndex()) {
    const source = this.settings.broadcast.news.find(s => s.id === sourceId);
    if (!source?.path) return;
    this.addToPlaylist([{ ...tracksFromPaths([source.path])[0], title: source.name || titleFromPath(source.path) }], index);
  }

  // ---------- broadcast: streams ----------

  /**
   * Adds an internet stream (e.g. a programme relayed from elsewhere) for a planned length.
   * Returns the item, or null when the address is not an http(s) stream.
   */
  addStream(
    stream: { title: string; url: string; duration: number; silenceTimeout?: number },
    index = this.nextInsertIndex(),
  ): PlaylistItem | null {
    const url = stream.url.trim();
    if (!isStreamUrl(url) || !(stream.duration > 0)) return null;
    const item: PlaylistItem = {
      id: newId('stream'),
      title: stream.title.trim() || url,
      kind: 'stream',
      streamUrl: url,
      duration: stream.duration,
      silenceTimeout: stream.silenceTimeout ?? DEFAULT_STREAM_SILENCE_SECONDS,
    };
    this.addToPlaylist([item], index);
    return item;
  }

  /** A stream announced a new title: shown on its player and sent to now playing while on air. */
  private onStreamTitle(url: string, title: string) {
    if (!title) return;
    this.streamTitles.set(url, title);
    const onAir = this.deckIds()
      .map(id => this.deckItem(id))
      .find((item, i) => item?.kind === 'stream' && item.streamUrl === url && this.decks[this.deckIds()[i]].slot.voice?.playing);
    if (onAir) {
      const split = /^(.+?)\s+[-–]\s+(.+)$/.exec(title);
      this.announce(split ? { ...onAir, artist: split[1], title: split[2] } : { ...onAir, artist: undefined, title });
    }
    this.notify();
  }

  /** Adds a recorded voice track to the playlist (by default as the next item). */
  addVoiceTrack(path: string, duration: number, index = this.nextInsertIndex()): PlaylistItem {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const track: PlaylistItem = { id: newId('vt'), title: `Voice track ${time}`, path, duration, kind: 'voice' };
    this.addToPlaylist([track], index);
    return track;
  }

  // ---------- broadcast: fixed times ----------

  /** Gives an item a time of day ("HH:MM[:SS]") at which automation starts it; null clears it. */
  setFixedTime(itemId: string, time: string | null, mode: FixedMode = 'hard') {
    this.commit({
      playlist: this.settings.playlist.map(p => {
        if (p.id !== itemId) return p;
        const rest = { ...p };
        delete rest.fixedTime;
        delete rest.fixedMode;
        return time ? { ...rest, fixedTime: time, fixedMode: mode } : rest;
      }),
    });
  }

  private isPlayingItem(itemId: string) {
    return this.deckIds().some(id => this.settings.deckItems[id] === itemId && this.decks[id].slot.voice?.playing);
  }

  /** Sets an item's fill flag: it joins the block that ends exactly on the next fixed-time item. */
  setFill(itemId: string, fill: boolean) {
    this.commit({
      playlist: this.settings.playlist.map(p => {
        if (p.id !== itemId) return p;
        const rest = { ...p };
        delete rest.fill;
        return fill ? { ...rest, fill: true } : rest;
      }),
    });
  }

  /** Links an item to the next one: that one starts by itself at this one's start-next point (or end). */
  setLinkNext(itemId: string, linked: boolean) {
    this.commit({
      playlist: this.settings.playlist.map(p => {
        if (p.id !== itemId) return p;
        const rest = { ...p };
        delete rest.linkNext;
        return linked ? { ...rest, linkNext: true } : rest;
      }),
    });
    this.ensureAutomationTimer();
  }

  /** A passed time stays today's this long, so a soft item that runs late keeps its time. */
  private scheduleGrace() {
    return Math.max(60_000, (this.settings.broadcast.softMaxLate + 60) * 1000);
  }

  /** Every timed start in the playlist: fixed times, and fill blocks backtimed to them. */
  scheduled(now = Date.now()): ScheduledStart[] {
    return scheduledStarts(this.settings.playlist, item => this.getCues(item), now, this.scheduleGrace());
  }

  /**
   * Runs timed items (automation only): moved up and loaded shortly before, started at
   * their time. A soft item that still waits for the item on air starts after all once
   * the soft limit has passed.
   */
  checkSchedule(now = Date.now()) {
    if (!this.settings.automation) return;
    const limit = this.settings.broadcast.softMaxLate;
    for (const start of this.scheduled(now)) {
      const item = this.settings.playlist.find(p => p.id === start.itemId);
      if (!item || item.played || this.isPlayingItem(item.id)) continue;
      const key = `${start.itemId}@${start.at}`;
      if (now >= start.at - PREPARE_FIXED_MS && !this.schedulePrepared.has(key)) {
        this.schedulePrepared.add(key);
        if (this.skipOldNews(item, now)) continue;
        this.prepareFixed(start);
      }
      if (now >= start.at && !this.scheduleFired.has(key)) {
        this.scheduleFired.add(key);
        void this.fireFixed(start);
      }
      if (start.mode === 'soft' && limit > 0 && now >= start.at + limit * 1000 && !this.scheduleForced.has(key)) {
        this.scheduleForced.add(key);
        void this.fireFixed(start, { force: true });
      }
    }
  }

  /** "14:00" or "13:57:30" for a moment, for the notes. */
  private clockOf(at: number) {
    const d = new Date(at);
    return formatTimeOfDay(d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
  }

  /** The block (fill items and the fixed-time item) is on air now. */
  private blockOnAir(start: ScheduledStart) {
    return this.deckIds().some(id => this.decks[id].slot.voice?.playing && start.blockIds.includes(this.settings.deckItems[id] ?? ''));
  }

  /**
   * Puts a timed item (with the rest of its block) right after what is on air, and loads
   * it in a free player. A block that already plays stays as it is.
   */
  private prepareFixed(start: ScheduledStart) {
    const itemId = start.itemId;
    if (!this.blockOnAir(start)) {
      const playlist = this.settings.playlist;
      const from = playlist.findIndex(p => p.id === itemId);
      const to = playlist.findIndex(p => p.id === start.anchorId);
      if (from < 0 || to < from) return;
      const onAirIndexes = this.deckIds()
        .filter(id => this.decks[id].slot.voice?.playing)
        .map(id => playlist.findIndex(p => p.id === this.settings.deckItems[id]));
      const target = Math.max(-1, ...onAirIndexes) + 1;
      if (from > target) {
        const run = playlist.slice(from, to + 1);
        const rest = [...playlist.slice(0, from), ...playlist.slice(to + 1)];
        this.commit({ playlist: [...rest.slice(0, target), ...run, ...rest.slice(target)] });
      }
    }
    if (this.automationDeck) return; // the one player preloads it as the next item by itself
    if (this.deckIds().some(id => this.settings.deckItems[id] === itemId)) return;
    // Never push out another item of the same block: the block plays in order
    const free = this.deckIds()
      .filter(id => !this.deckClosed(id) && !this.decks[id].slot.voice?.playing && this.deckSnapshot(id).status !== 'paused')
      .filter(id => !start.blockIds.includes(this.settings.deckItems[id] ?? ''))
      .sort((a, b) => Number(!!this.settings.deckItems[a]) - Number(!!this.settings.deckItems[b]));
    if (free[0]) this.setDeckItem(free[0], this.settings.playlist.find(p => p.id === itemId)!);
  }

  /**
   * Starts a timed item. Hard: now, fading out what is on air. Soft: after the item on air
   * (automation hands over), or now when `force` (the soft limit passed). Never cuts off its
   * own block: the fixed-time item then follows the block's last item.
   */
  private async fireFixed(start: ScheduledStart, { force = false } = {}, attempt = 0) {
    const itemId = start.itemId;
    const item = this.settings.playlist.find(p => p.id === itemId);
    if (!item || item.played || this.isPlayingItem(itemId)) return;
    const clock = this.clockOf(start.at);
    let mode = force ? 'hard' : start.mode;
    if (this.blockOnAir(start)) {
      if (force) return;
      mode = 'soft';
    }
    const playing = this.deckIds().filter(id => this.decks[id].slot.voice?.playing);
    const late = force ? ` (${this.settings.broadcast.softMaxLate} s late at most)` : '';
    const single = this.automationDeck;
    if (single) {
      if (playing.includes(single)) {
        if (mode === 'hard' && this.handOverWithin(single)) {
          // The item that was on air fades out under the timed item
          for (const tail of this.decks[single].tails) {
            const runtime = this.decks[single];
            void tail.fadeOut(this.settings.fadeOutSeconds).then(() => {
              runtime.tails.delete(tail);
              runtime.voiceTails.delete(tail);
              tail.dispose();
              this.notify();
            });
          }
          this.note(`Fixed time ${clock}${late}: “${item.title}” started, the item on air faded out`);
        } else if (mode === 'hard' && attempt < 40) {
          // The preloaded voice is not ready yet: try again shortly (for up to 10 s)
          setTimeout(() => void this.fireFixed(start, { force }, attempt + 1), BROADCAST_TICK_MS);
        }
        return;
      }
      if (this.settings.deckItems[single] !== itemId) this.loadItemIntoDeck(single, itemId);
      await this.playDeck(single);
      this.note(`Fixed time ${clock}: “${item.title}” started`);
      return;
    }
    let deck = this.deckIds().find(id => this.settings.deckItems[id] === itemId);
    if (!deck) {
      this.prepareFixed(start);
      deck = this.deckIds().find(id => this.settings.deckItems[id] === itemId);
    }
    if (!deck) {
      this.note(`Fixed time ${clock}: no free player for “${item.title}”`);
      return;
    }
    // Soft: follows the item on air at its start-next point
    if (mode === 'soft' && playing.length > 0) return;
    for (const id of playing) this.decks[id].handedOver = true;
    await this.playDeck(deck);
    if (mode === 'hard') {
      for (const id of playing) if (id !== deck) void this.fadeOutDeck(id, { byHand: false });
    }
    this.note(`Fixed time ${clock}${late}: “${item.title}” started${mode === 'hard' && playing.length ? ', the item on air faded out' : ''}`);
  }

  // ---------- broadcast: dead air ----------

  /** Something is audible from the playout: a player, an outgoing item or a cart. */
  private playoutOnAir() {
    return this.deckIds().some(id => this.decks[id].slot.voice?.playing || this.decks[id].tails.size > 0)
      || [...this.carts.values()].some(runtime => runtime.slot.voice?.playing);
  }

  /**
   * Automation safety net: when the playout went quiet by itself (not stopped by hand)
   * for the set time, the next item starts.
   */
  checkDeadAir(now = Date.now()) {
    const { deadAir } = this.settings.broadcast;
    if (!this.settings.automation || !deadAir.enabled || this.stoppedByHand || this.playoutOnAir()) {
      this.silentSince = null;
      return;
    }
    this.silentSince ??= now;
    if (now - this.silentSince < deadAir.seconds * 1000) return;
    // Next try after another full wait
    this.silentSince = now;
    void this.startSomething().then(started => {
      this.note(started ? `Dead air for ${deadAir.seconds} s: started the next item` : `Dead air for ${deadAir.seconds} s: nothing left to start`);
    });
  }

  /** The mixer's silence alarm went off (main output silent). */
  onMixerSilence(now = Date.now()) {
    if (!this.settings.automation || !this.settings.broadcast.deadAir.onMixerSilence) return;
    if (now - this.lastMixerSilence < MIXER_SILENCE_PAUSE_MS) return;
    this.lastMixerSilence = now;
    const playing = this.deckIds().filter(id => this.decks[id].slot.voice?.playing);
    const single = this.automationDeck;
    if (single && playing.includes(single)) {
      if (this.handOverWithin(single)) this.note('Silence on the mixer: skipped to the next item');
      return;
    }
    if (playing.length) {
      const next = this.nextReadyDeck(playing[0]);
      if (!next) return;
      for (const id of playing) this.decks[id].handedOver = true;
      void this.playDeck(next).then(() => {
        for (const id of playing) void this.fadeOutDeck(id, { byHand: false });
      });
      this.note('Silence on the mixer: skipped to the next item');
      return;
    }
    void this.startSomething().then(started => {
      if (started) this.note('Silence on the mixer: started the next item');
    });
  }

  /** Starts the next item on an open player: one that is ready, else loads one. */
  private async startSomething(): Promise<boolean> {
    const single = this.automationDeck;
    const candidates = this.deckIds().filter(id => (!single || id === single) && !this.deckClosed(id));
    const ready = single
      ? (this.deckSnapshot(single).status === 'ready' && !this.deckClosed(single) ? single : null)
      : this.nextReadyDeck(null);
    if (ready) {
      await this.playDeck(ready);
      return !!this.decks[ready].slot.voice?.playing;
    }
    for (const id of candidates) {
      const snap = this.deckSnapshot(id);
      if (snap.status === 'playing' || snap.status === 'paused') continue;
      // Its output is not connected: nothing to blame the item for
      if (this.decks[id].slot.outputError) continue;
      // A player stuck on an unreadable item skips it
      if (snap.status === 'error' && snap.item) {
        this.commit({ playlist: this.settings.playlist.map(p => (p.id === snap.item!.id ? { ...p, played: true } : p)) });
      }
      const next = nextItemToLoad(this.settings.playlist, { ...this.settings.deckItems, [id]: null }, this.missing);
      if (!next) continue;
      this.setDeckItem(id, next);
      await this.playDeck(id);
      if (this.decks[id].slot.voice?.playing) return true;
    }
    await this.ensureFallback();
    return false;
  }

  // ---------- broadcast: fallback ----------

  private needsFallback() {
    const { fallback } = this.settings.broadcast;
    return this.settings.automation && fallback.enabled && !!fallback.folder
      && !nextItemToLoad(this.settings.playlist, this.settings.deckItems, this.missing);
  }

  private async loadFallbackFiles(force = false): Promise<string[]> {
    const folder = this.settings.broadcast.fallback.folder;
    const api = broadcastApi();
    if (!folder || !api) return [];
    const cache = this.fallbackFiles;
    if (!force && cache && cache.folder === folder && Date.now() - cache.at < FALLBACK_RESCAN_MS) return cache.paths;
    const paths = await api.listFallback(folder);
    this.fallbackFiles = { folder, paths, at: Date.now() };
    this.notify();
    return paths;
  }

  /** Automation and the playlist has run out: adds a random track from the fallback folder. */
  async ensureFallback() {
    if (this.fallbackPending || !this.needsFallback()) return;
    this.fallbackPending = true;
    try {
      const paths = (await this.loadFallbackFiles()).filter(p => !this.missing.has(p));
      const recent = [...this.recentPaths, ...this.settings.playlist.slice(-50).map(p => p.path).filter((p): p is string => !!p)];
      const path = pickFallback(paths, recent);
      if (!path || !this.needsFallback()) return;
      const track: PlaylistItem = { ...tracksFromPaths([path])[0], fallback: true };
      this.note(`Playlist ran out: added “${track.title}” from the fallback folder`);
      this.addToPlaylist([track]);
    } catch (error) {
      console.warn('Fallback failed:', error);
    } finally {
      this.fallbackPending = false;
    }
  }

  // ---------- broadcast: planned hours ----------

  /** Puts a planned hour at the end of the playlist. */
  addPlanned(items: PlaylistItem[], planAt: number) {
    this.addToPlaylist(items.map(item => ({ ...item, planAt })));
  }

  /** Something is still to come, apart from fallback tracks and what is on air. */
  hasUpcoming() {
    return this.settings.playlist.some(p => !p.played && !p.fallback && !this.isPlayingItem(p.id) && !(p.path && this.missing.has(p.path)));
  }

  /**
   * A new hour begins at its time: what is left of the planned hours before it goes, or it would
   * all play later on. Items that were not planned stay.
   */
  dropOvertaken(now = Date.now()) {
    if (!this.settings.automation) return;
    const { playlist } = this.settings;
    const current = Math.max(-Infinity, ...playlist.map(p => p.planAt ?? -Infinity).filter(at => at <= now + 60_000));
    const busy = (id: DeckId) => !!this.decks[id].slot.voice?.playing || this.deckSnapshot(id).status === 'paused';
    const gone = new Set(
      playlist
        .filter(p => p.planAt !== undefined && p.planAt < current && !p.played)
        .filter(p => !this.deckIds().some(id => this.settings.deckItems[id] === p.id && (busy(id) || this.onAir.has(p.id))))
        .map(p => p.id),
    );
    if (!gone.size) return;
    const waiting = this.deckIds().filter(id => gone.has(this.settings.deckItems[id] ?? ''));
    this.commit({ playlist: playlist.filter(p => !gone.has(p.id)) });
    for (const id of waiting) this.setDeckItem(id, null);
    this.fillEmptyDecks();
    this.note(`${gone.size} planned items left out: their hour is over`);
  }

  /** The start times of planned hours that have passed no longer count (they would come back tomorrow). */
  clearPassedPlanTimes(now = Date.now()) {
    // Only the hour's own start: another time was set by hand
    const passed = (p: PlaylistItem) => p.planAt !== undefined && p.planAt < now - this.scheduleGrace()
      && fixedTimeAt(p.fixedTime, p.planAt, 0) === p.planAt;
    if (!this.settings.playlist.some(passed)) return;
    this.commit({
      playlist: this.settings.playlist.map(p => {
        if (!passed(p)) return p;
        const rest = { ...p };
        delete rest.fixedTime;
        delete rest.fixedMode;
        return rest;
      }),
    });
  }

  // ---------- playlist ----------

  addToPlaylist(tracks: PlayoutTrack[], index = this.settings.playlist.length) {
    if (tracks.length === 0) return;
    const playlist = [...this.settings.playlist];
    playlist.splice(Math.max(0, Math.min(index, playlist.length)), 0, ...tracks);
    this.commit({ playlist });
    this.fillEmptyDecks();
    void this.enrichTracks(tracks).then(() => this.runAnalysis());
  }

  /** Index right after the items loaded in the players: "play next". */
  nextInsertIndex(): number {
    const loaded = this.deckIds().map(id => this.settings.playlist.findIndex(p => p.id === this.settings.deckItems[id]));
    const after = Math.max(-1, ...loaded);
    const firstUnplayed = this.settings.playlist.findIndex((p, i) => i > after && !p.played);
    return firstUnplayed < 0 ? this.settings.playlist.length : firstUnplayed;
  }

  /** Puts a saved or imported playlist in: in place of what is there, after it, or right after what is loaded. */
  insertPlaylist(items: PlaylistItem[], how: 'replace' | 'append' | 'next') {
    if (!items.length) return;
    const index = how === 'next' ? this.nextInsertIndex() : undefined;
    if (how === 'replace') this.clearPlaylist();
    this.addToPlaylist(items, index);
  }

  /** Remembers the playlist before items are removed from it (or one is moved). */
  private rememberPlaylist(itemIds: string[]) {
    if (!itemIds.length) return;
    this.playlistUndo = [...this.playlistUndo, { before: this.settings.playlist, itemIds }].slice(-MAX_UNDO);
  }

  /**
   * Undoes the last clear, remove or move. Only those items go back, behind the item they
   * followed: whatever else happened to the playlist since then stays.
   */
  undoPlaylist() {
    const undo = this.playlistUndo.at(-1);
    if (!undo) return;
    this.playlistUndo = this.playlistUndo.slice(0, -1);
    let playlist = [...this.settings.playlist];
    for (const itemId of undo.itemIds) {
      const was = undo.before.findIndex(p => p.id === itemId);
      const item = playlist.find(p => p.id === itemId) ?? undo.before[was];
      playlist = playlist.filter(p => p.id !== itemId);
      const ids = new Set(playlist.map(p => p.id));
      const previous = undo.before.slice(0, was).reverse().find(p => ids.has(p.id));
      playlist.splice(previous ? playlist.findIndex(p => p.id === previous.id) + 1 : 0, 0, item);
    }
    this.commit({ playlist });
    this.fillEmptyDecks();
  }

  removeFromPlaylist(itemId: string) {
    for (const id of this.deckIds()) {
      if (this.settings.deckItems[id] === itemId) {
        if (this.deckSnapshot(id).status === 'playing') return;
        this.setDeckItem(id, null);
      }
    }
    this.rememberPlaylist(this.settings.playlist.filter(p => p.id === itemId).map(p => p.id));
    this.commit({ playlist: this.settings.playlist.filter(p => p.id !== itemId) });
    this.fillEmptyDecks();
  }

  movePlaylistItem(from: number, to: number) {
    const playlist = moveItem(this.settings.playlist, from, to);
    if (playlist === this.settings.playlist) return;
    this.rememberPlaylist([this.settings.playlist[from].id]);
    this.commit({ playlist });
  }

  setPlayed(itemId: string, played: boolean) {
    if (this.deckIds().some(id => this.settings.deckItems[id] === itemId)) return;
    this.commit({ playlist: this.settings.playlist.map(p => (p.id === itemId ? { ...p, played, ...(played ? {} : NOT_AIRED) } : p)) });
    this.fillEmptyDecks();
  }

  clearPlayed() {
    const loaded = new Set(Object.values(this.settings.deckItems));
    const playlist = this.settings.playlist.filter(p => !p.played || loaded.has(p.id));
    this.rememberPlaylist(this.settings.playlist.filter(p => !playlist.includes(p)).map(p => p.id));
    this.commit({ playlist });
  }

  clearPlaylist() {
    for (const id of this.deckIds()) {
      if (this.deckSnapshot(id).status !== 'playing') this.setDeckItem(id, null);
    }
    const loaded = new Set(Object.values(this.settings.deckItems));
    const playlist = this.settings.playlist.filter(p => loaded.has(p.id));
    this.rememberPlaylist(this.settings.playlist.filter(p => !loaded.has(p.id)).map(p => p.id));
    this.commit({ playlist });
  }

  /** Fills in tags and duration for new tracks (from the library cache in the desktop app). */
  private async enrichTracks(tracks: PlayoutTrack[]) {
    const api = playoutApi();
    const withPath = tracks.filter(t => t.path);
    const updates = new Map<string, Partial<PlayoutTrack>>();
    if (api && withPath.length) {
      try {
        const entries = new Map((await api.describe(withPath.map(t => t.path!))).map(e => [e.path, e]));
        for (const track of withPath) {
          const entry = entries.get(track.path!);
          if (entry) updates.set(track.id, tagsFromEntry(catalogService.named(entry)));
        }
      } catch {
        // Fall back to probing below
      }
    }
    for (const track of tracks) {
      if (track.kind === 'stream' || track.duration !== undefined || updates.get(track.id)?.duration !== undefined) continue;
      const url = trackUrl(track);
      const duration = url ? await probeDuration(url) : undefined;
      if (duration !== undefined) updates.set(track.id, { ...updates.get(track.id), duration });
    }
    if (updates.size === 0) return;
    const apply = <T extends PlayoutTrack>(t: T): T => (updates.has(t.id) ? { ...t, ...updates.get(t.id) } : t);
    this.commit({
      playlist: this.settings.playlist.map(apply),
      cartwall: {
        ...this.settings.cartwall,
        carts: this.settings.cartwall.carts.map(c => (c.track ? { ...c, track: apply(c.track) } : c)),
      },
    });
  }

  // ---------- library ----------

  async addLibraryFolder() {
    const folder = await playoutApi()?.pickFolder();
    if (!folder || this.settings.libraryFolders.includes(folder)) return;
    this.commit({ libraryFolders: [...this.settings.libraryFolders, folder] });
    await this.rescanLibrary();
  }

  async setLibraryFolders(folders: string[]) {
    const { libraryFolders } = this.settings;
    if (folders.length === libraryFolders.length && folders.every(f => libraryFolders.includes(f))) return;
    this.commit({ libraryFolders: [...new Set(folders)] });
    await this.rescanLibrary();
  }

  async removeLibraryFolder(folder: string) {
    this.commit({ libraryFolders: this.settings.libraryFolders.filter(f => f !== folder) });
    await this.rescanLibrary();
  }

  async rescanLibrary() {
    const api = playoutApi();
    if (!api || this.library.scanning) return;
    this.library = { ...this.library, scanning: true, progress: null, error: undefined };
    this.notify();
    const stop = api.onLibraryProgress(progress => {
      this.library = { ...this.library, progress };
      this.notify();
    });
    try {
      const entries = await api.scanLibrary(this.settings.libraryFolders);
      this.library = { entries, scanning: false, progress: null };
      void catalogService.followMovedFiles(entries).catch(error => console.warn('Looking for moved files failed:', error));
      void this.loadData().then(() => this.runAnalysis());
    } catch (error) {
      this.library = { ...this.library, scanning: false, progress: null, error: error instanceof Error ? error.message : String(error) };
    } finally {
      stop();
      this.notify();
    }
  }

  // ---------- preview (PFL) ----------

  private previewVoice(): Promise<Voice | null> {
    return this.preview.slot.get(
      this.settings.preview,
      {
        onEnded: () => this.notify(),
        onError: message => {
          this.preview.error = message;
          this.notify();
        },
        onChange: () => this.notify(),
      },
      () => this.notify(),
      () => this.notify(),
    );
  }

  /** Pre-listens a track on the preview output, from a position in the file (no cues applied). */
  async previewPlay(track: PlayoutTrack, from = 0) {
    await this.stopPreviewNext();
    const voice = await this.previewVoice();
    if (!voice) return;
    const url = trackUrl(track);
    // Pre-listening plays the whole file: mix points (and their fades) off
    if (this.preview.track?.id !== track.id || voice.url !== url || this.preview.withCues) {
      this.preview.track = track;
      this.preview.withCues = false;
      this.preview.error = url ? undefined : 'File is not available';
      voice.load(url);
    }
    voice.seek(from);
    await voice.play();
    this.notify();
  }

  /**
   * Pre-listens a transition on the preview output: the outgoing track from
   * `lead` seconds before its start-next point, then the incoming track from its
   * cue in at start next. Uses the given (possibly unsaved) mix points and fades.
   */
  async previewTransition(outgoing: PlayoutTrack, outCues: TrackCues, incoming: PlayoutTrack, inCues: TrackCues, lead = 6) {
    await this.stopPreviewNext();
    const [outVoice, inVoice] = await Promise.all([this.previewVoice(), this.previewNextVoice()]);
    if (!outVoice || !inVoice) return;
    const outUrl = trackUrl(outgoing);
    const inUrl = trackUrl(incoming);
    if (!outUrl || !inUrl) {
      this.preview.error = 'File is not available';
      this.notify();
      return;
    }
    const end = outCues.cueOut ?? outVoice.duration ?? outgoing.duration ?? 0;
    const startNext = outCues.startNext ?? end;
    const from = Math.max(outCues.cueIn ?? 0, startNext - lead);
    this.preview.track = outgoing;
    this.preview.withCues = true;
    this.preview.error = undefined;
    outVoice.load(outUrl, outCues);
    this.previewNext.track = incoming;
    inVoice.load(inUrl, inCues);
    outVoice.seek(from);
    await outVoice.play();
    const timer = setTimeout(() => {
      if (this.previewNext.timer !== timer) return;
      this.previewNext.timer = undefined;
      void inVoice.play(true).then(() => this.notify());
    }, Math.max(0, startNext - from) * 1000);
    this.previewNext.timer = timer;
    this.notify();
  }

  private previewNextVoice(): Promise<Voice | null> {
    return this.previewNext.slot.get(
      this.settings.preview,
      { onEnded: () => this.notify(), onError: () => this.notify(), onChange: () => this.notify() },
      () => this.notify(),
      () => this.notify(),
    );
  }

  private async stopPreviewNext() {
    clearTimeout(this.previewNext.timer);
    this.previewNext.timer = undefined;
    this.clearPreviewThird();
    this.preview.slot.voice?.setDuck(0);
    // A news bed pre-listen loops and lowers the bed: a next pre-listen plays it plainly
    if (this.preview.slot.voice) this.preview.slot.voice.loop = false;
    await Promise.all([this.previewNext.slot.voice?.pause(), this.previewThird.slot.voice?.pause()]);
    this.previewNext.track = null;
  }

  private clearPreviewThird() {
    this.previewThird.timers.forEach(clearTimeout);
    this.previewThird.timers = [];
  }

  async previewStop() {
    await Promise.all([this.preview.slot.voice?.pause(), this.stopPreviewNext()]);
    this.notify();
  }

  /**
   * Pre-listens a voice track as it will go on air, on the preview output: the item
   * before it from `lead` seconds before its start-next point, the voice track coming
   * in there with the music ducked, and the item after it at the voice track's start
   * next. Uses the given (possibly unsaved) mix points. Resolves once it started.
   */
  async previewVoiceTrack(
    parts: {
      prev: { track: PlayoutTrack; cues: TrackCues; duration?: number } | null;
      voice: { track: PlayoutTrack; cues: TrackCues; duration?: number };
      next: { track: PlayoutTrack; cues: TrackCues } | null;
    },
    lead = 6,
  ) {
    await this.previewStop();
    const [prevVoice, voiceVoice, nextVoice] = await Promise.all([
      this.previewVoice(),
      this.previewNextVoice(),
      this.previewThird.slot.get(
        this.settings.preview,
        { onEnded: () => this.notify(), onError: () => this.notify(), onChange: () => this.notify() },
        () => this.notify(),
        () => this.notify(),
      ),
    ]);
    if (!prevVoice || !voiceVoice || !nextVoice) return;
    const duck = this.settings.broadcast.duckDb;
    const { prev, voice, next } = parts;

    // Seconds from now at which the voice track comes in
    let voiceAt = 0;
    if (prev) {
      const url = trackUrl(prev.track);
      if (url) {
        const end = prev.cues.cueOut ?? prev.duration ?? prev.track.duration ?? 0;
        const startNext = prev.cues.startNext ?? end;
        const from = Math.max(prev.cues.cueIn ?? 0, startNext - lead);
        this.preview.track = prev.track;
        this.preview.withCues = true;
        this.preview.error = undefined;
        prevVoice.load(url, prev.cues);
        prevVoice.setDuck(0);
        prevVoice.seek(from);
        await prevVoice.play();
        voiceAt = Math.max(0, startNext - from);
      }
    }
    const voiceUrl = trackUrl(voice.track);
    if (!voiceUrl) return;
    voiceVoice.load(voiceUrl, voice.cues);
    this.previewNext.track = voice.track;
    const voiceIn = voice.cues.cueIn ?? 0;
    const voiceEnd = voice.cues.cueOut ?? voice.duration ?? voice.track.duration ?? 0;
    const nextAt = voiceAt + Math.max(0, (voice.cues.startNext ?? voiceEnd) - voiceIn);
    const voiceOffAt = voiceAt + Math.max(0, voiceEnd - voiceIn);
    const nextUrl = next ? trackUrl(next.track) : null;
    if (next && nextUrl) nextVoice.load(nextUrl, next.cues);

    const at = (seconds: number, action: () => void) => {
      this.previewThird.timers.push(setTimeout(action, seconds * 1000));
    };
    at(voiceAt, () => {
      prevVoice.setDuck(duck);
      void voiceVoice.play(true).then(() => this.notify());
    });
    if (next && nextUrl) {
      at(nextAt, () => {
        nextVoice.setDuck(nextAt < voiceOffAt ? duck : 0);
        void nextVoice.play(true).then(() => this.notify());
      });
    }
    at(voiceOffAt, () => {
      prevVoice.setDuck(0);
      nextVoice.setDuck(0);
    });
    this.notify();
  }

  previewSeek(seconds: number) {
    this.preview.slot.voice?.seek(seconds);
  }

  // ---------- cartwall ----------

  private cartSlot(cartId: string) {
    return this.settings.cartwall.carts.find(c => c.id === cartId);
  }

  private cartRuntime(cartId: string): CartRuntime {
    let runtime = this.carts.get(cartId);
    if (!runtime) {
      runtime = { slot: new VoiceSlot() };
      this.carts.set(cartId, runtime);
    }
    return runtime;
  }

  private cartVoice(slot: CartSlot): Promise<Voice | null> {
    if (!slot.track) return Promise.resolve(null);
    const runtime = this.cartRuntime(slot.id);
    return runtime.slot.get(
      this.settings.cartwall.output,
      {
        onEnded: () => {
          this.finishCartAsRun(slot.id, 'end');
          this.notify();
        },
        onError: message => {
          runtime.error = message;
          this.finishCartAsRun(slot.id, 'stop');
          this.notify();
        },
        onChange: () => this.notify(),
      },
      voice => {
        const current = this.cartSlot(slot.id);
        if (!current?.track) return;
        const url = trackUrl(current.track);
        runtime.error = url ? undefined : 'File is not available (added in a browser session)';
        voice.load(url, this.getCues(current.track));
        voice.loop = current.loop;
        this.notify();
      },
      () => this.notify(),
    );
  }

  /** Press a cart: plays it from cue in, or stops it when it is playing. */
  async triggerCart(cartId: string) {
    const slot = this.cartSlot(cartId);
    if (!slot) return;
    const voice = await this.cartVoice(slot);
    if (!voice) return;
    if (voice.playing) {
      await voice.stop();
      this.finishCartAsRun(cartId, 'stop');
    } else {
      // A cart fired again while it plays starts over: log what played so far
      this.finishCartAsRun(cartId, 'stop');
      await voice.play(true);
      if (voice.playing) this.cartsOnAir.set(cartId, Date.now());
    }
    this.notify();
  }

  stopAllCarts() {
    for (const [cartId, runtime] of this.carts) {
      if (runtime.slot.voice?.playing) {
        void runtime.slot.voice.stop().then(() => {
          this.finishCartAsRun(cartId, 'stop');
          this.notify();
        });
      }
    }
  }

  private disposeCart(cartId: string) {
    this.carts.get(cartId)?.slot.dispose();
    this.carts.delete(cartId);
  }

  assignCart(cartId: string, track: PlayoutTrack) {
    this.disposeCart(cartId);
    this.updateCart(cartId, { track, label: undefined });
    const slot = this.cartSlot(cartId);
    if (slot) void this.cartVoice(slot);
    void this.enrichTracks([track]);
  }

  updateCart(cartId: string, update: Partial<Omit<CartSlot, 'id'>>) {
    this.commit({
      cartwall: {
        ...this.settings.cartwall,
        carts: this.settings.cartwall.carts.map(c => (c.id === cartId ? { ...c, ...update } : c)),
      },
    });
    const voice = this.carts.get(cartId)?.slot.voice;
    const slot = this.cartSlot(cartId);
    if (voice && slot) voice.loop = slot.loop;
  }

  clearCart(cartId: string) {
    this.disposeCart(cartId);
    this.updateCart(cartId, { track: null, label: undefined, loop: false });
  }

  swapCarts(fromId: string, toId: string) {
    const carts = [...this.settings.cartwall.carts];
    const from = carts.findIndex(c => c.id === fromId);
    const to = carts.findIndex(c => c.id === toId);
    if (from < 0 || to < 0 || from === to) return;
    [carts[from], carts[to]] = [carts[to], carts[from]];
    this.commit({ cartwall: { ...this.settings.cartwall, carts } });
  }
}

/** Makes playlist/cart tracks from file paths (Electron) or File objects (browser). */
export const tracksFromPaths = (paths: string[]): PlayoutTrack[] =>
  paths.map(path => ({ id: newId('trk'), title: titleFromPath(path), path }));

/** Title, artist, duration and tags of a library entry, as track fields. */
export const tagsFromEntry = (entry: LibraryEntry): Partial<PlayoutTrack> => {
  const tags: Partial<PlayoutTrack> = {
    title: entry.title,
    artist: entry.artist || undefined,
    duration: entry.duration ?? undefined,
  };
  for (const key of TAG_KEYS) {
    const value = entry[key];
    if (value !== null && value !== undefined && value !== '') (tags as Record<string, unknown>)[key] = value;
  }
  return tags;
};

export const trackFromEntry = (entry: LibraryEntry): PlayoutTrack => ({
  id: newId('trk'),
  title: entry.title,
  path: entry.path,
  ...tagsFromEntry(entry),
});

export const tracksFromFiles = (files: File[]): PlayoutTrack[] =>
  files
    .filter(file => file.type.startsWith('audio/') || /\.(mp3|wav|ogg|oga|opus|flac|m4a|aac|mp4|webm)$/i.test(file.name))
    .map(file => {
      const path = playoutApi()?.getPathForFile(file) || undefined;
      return {
        id: newId('trk'),
        title: titleFromPath(file.name),
        path,
        blobUrl: path ? undefined : URL.createObjectURL(file),
      };
    });

export const playoutService = new PlayoutService();
