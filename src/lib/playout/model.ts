/**
 * Playout model: two or three players (A/B/C) fed from one playlist, plus a cartwall.
 * Everything here is pure so the fader-start and playlist rules can be tested
 * without audio.
 */

export type DeckId = 'A' | 'B' | 'C';
/** Every player there can be; which are in use comes from `activeDecks`. */
export const DECK_IDS: readonly DeckId[] = ['A', 'B', 'C'];
export type DeckCount = 2 | 3;

/** The players in use: A and B, plus C when three players are switched on. */
export const activeDecks = (settings: Pick<PlayoutSettings, 'deckCount'>): DeckId[] => DECK_IDS.slice(0, settings.deckCount);

/** The player automation runs through on its own, when that mode is chosen and the player is in use. */
export const singleAutomationDeck = (settings: Pick<PlayoutSettings, 'deckCount' | 'automationDeck'>): DeckId | null =>
  settings.automationDeck && activeDecks(settings).includes(settings.automationDeck) ? settings.automationDeck : null;

export interface PlayoutTrack {
  id: string;
  title: string;
  artist?: string;
  /** Absolute file path (Electron). Persisted. */
  path?: string;
  /** Session-only object URL (browser without file paths). Never persisted. */
  blobUrl?: string;
  /** Seconds, once known. */
  duration?: number;
  /** Tags, when the file has them. */
  album?: string;
  year?: number;
  genre?: string;
  bpm?: number;
  /** A recorded voice track: the other players duck while it plays. */
  kind?: TrackKind;
  /** Added by automation from the fallback folder (the playlist had run out). */
  fallback?: boolean;
}

export type TrackKind = 'music' | 'voice';

/** Tag fields copied along with a track. */
export const TAG_KEYS = ['album', 'year', 'genre', 'bpm'] as const;

export interface PlaylistItem extends PlayoutTrack {
  played?: boolean;
  /** Automation starts this item at this time of day ("HH:MM" or "HH:MM:SS"). */
  fixedTime?: string;
  /** Hard: at the time, the item on air fades out. Soft: the item follows the one on air. */
  fixedMode?: FixedMode;
}

export type FixedMode = 'hard' | 'soft';

/** Where the item on air is announced (stream, website, studio screen). */
export interface NowPlayingOutput {
  /** A text file, rewritten on every new item, e.g. for a streaming encoder or OBS. */
  textFile: { enabled: boolean; path: string; template: string };
  /** POSTs the item as JSON. */
  webhook: { enabled: boolean; url: string };
  /** Icecast/Shoutcast 2 stream title (admin metadata update). */
  icecast: { enabled: boolean; url: string; mount: string; user: string; password: string };
}

export interface BroadcastSettings {
  /** After a crash or forced restart, carry on with what was on air. */
  resumeAfterCrash: boolean;
  /** Automation: nothing on air this many seconds starts the next item (also on the mixer's silence alarm). */
  deadAir: { enabled: boolean; seconds: number; onMixerSilence: boolean };
  /** Automation: when the playlist runs out, add random tracks from this folder. */
  fallback: { enabled: boolean; folder: string | null };
  /** Log every item that went on air (as-run log, for music rights reports). */
  asRun: boolean;
  /** How far the other players duck under a voice track, dB (negative). */
  duckDb: number;
  nowPlaying: NowPlayingOutput;
}


/** Where a source plays: an audio output device and the first channel of its stereo pair (0-based). */
export interface OutputAssignment {
  deviceId: string;
  channelOffset: number;
  /**
   * Linux: a channel pair of a multichannel PipeWire output (e.g. XR18 USB 9-10).
   * The app creates a stereo output for that pair; `label` is how it is listed.
   */
  pipewire?: { sink: string; offset: number; label: string };
}

/**
 * Where voice tracks are recorded from: an input device (browser), or on Linux one
 * channel of a multichannel PipeWire input (e.g. XR18 USB 9: the mic's channel).
 */
export interface VoiceInput {
  deviceId: string;
  pipewire?: { source: string; channel: number; label: string };
}

export const sameOutput = (a: OutputAssignment, b: OutputAssignment) =>
  a.deviceId === b.deviceId &&
  a.channelOffset === b.channelOffset &&
  a.pipewire?.sink === b.pipewire?.sink &&
  a.pipewire?.offset === b.pipewire?.offset;

/**
 * Mix points of a track, in seconds from the start of the file. All optional:
 * without them a track plays from 0 to its end.
 */
export interface TrackCues {
  /** Playback starts here. */
  cueIn?: number;
  /** End of the intro: the players count down to it (talk-up time). */
  introEnd?: number;
  /** Fade-in length from cue in. */
  fadeIn?: number;
  /** Where the next item should start: the players count down to it. */
  startNext?: number;
  /** Fade-out length, ending at cue out. */
  fadeOut?: number;
  /** Playback ends here. */
  cueOut?: number;
}

export const CUE_KEYS = ['cueIn', 'introEnd', 'startNext', 'cueOut'] as const;
export type CueMarker = typeof CUE_KEYS[number];

/** Cues limited to the file and to a sane order (cue in < intro/start next < cue out). */
export const normalizeCues = (cues: TrackCues, duration?: number): TrackCues => {
  const max = duration ?? Number.POSITIVE_INFINITY;
  const clamp = (v: number | undefined, lo: number, hi: number) =>
    v === undefined || !Number.isFinite(v) ? undefined : Math.min(hi, Math.max(lo, v));
  const cueIn = clamp(cues.cueIn, 0, max) ?? undefined;
  const start = cueIn ?? 0;
  const cueOut = clamp(cues.cueOut, start, max);
  const end = cueOut ?? max;
  const out: TrackCues = {};
  if (cueIn !== undefined && cueIn > 0) out.cueIn = cueIn;
  if (cueOut !== undefined && cueOut < max) out.cueOut = cueOut;
  const introEnd = clamp(cues.introEnd, start, end);
  if (introEnd !== undefined && introEnd > start) out.introEnd = introEnd;
  const startNext = clamp(cues.startNext, start, end);
  if (startNext !== undefined) out.startNext = startNext;
  const length = Number.isFinite(end - start) ? end - start : Number.POSITIVE_INFINITY;
  const fadeIn = clamp(cues.fadeIn, 0, length);
  if (fadeIn) out.fadeIn = fadeIn;
  const fadeOut = clamp(cues.fadeOut, 0, length);
  if (fadeOut) out.fadeOut = fadeOut;
  return out;
};

/** Play window of a track: where it starts and ends with its cues applied. */
export const playWindow = (cues: TrackCues | undefined, duration: number | undefined) => ({
  start: cues?.cueIn ?? 0,
  end: cues?.cueOut ?? duration,
});

/** "Artist – Title", or just the title. */
export const displayTitle = (track: Pick<PlayoutTrack, 'title' | 'artist'>) =>
  track.artist ? `${track.artist} – ${track.title}` : track.title;

export type FaderDownAction = 'stop' | 'pause' | 'none';

export interface FaderStartLink {
  enabled: boolean;
  /** Mixer channel, 1-based. */
  channel: number;
  /** Follow the channel's name instead of its position (like fader mappings). */
  followChannelName: boolean;
  channelName?: string;
  /** Fader position in percent at which the source starts. */
  startThreshold: number;
  /** Fader position in percent below which the fader-down action runs. */
  stopThreshold: number;
  onFaderDown: FaderDownAction;
  /**
   * The channel's mute button (mix.on, e.g. START/STOP in the Mixing Station layout)
   * works like the fader: on starts the source while the fader is open, mute runs the
   * fader-down action. A muted channel counts as closed.
   */
  listenToMute: boolean;
}

export const CART_COLORS = ['grey', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple'] as const;
export type CartColor = typeof CART_COLORS[number];

export interface CartSlot {
  id: string;
  track: PlayoutTrack | null;
  label?: string;
  color: CartColor;
  loop: boolean;
}

export interface DeckSettings {
  output: OutputAssignment;
  faderStart: FaderStartLink;
}

export interface CartwallSettings {
  output: OutputAssignment;
  /** Fader down stops every cart ('stop') or does nothing ('none'). */
  faderStart: FaderStartLink;
  rows: number;
  columns: number;
  carts: CartSlot[];
}

export interface PlayoutSettings {
  /** Two or three players. */
  deckCount: DeckCount;
  decks: Record<DeckId, DeckSettings>;
  /** Pre-listen (PFL) output for the mix editor and library. */
  preview: OutputAssignment;
  /** Microphone input for recording voice tracks. */
  voiceInput: VoiceInput;
  /** Library folders, scanned for audio. */
  libraryFolders: string[];
  cartwall: CartwallSettings;
  /** After a player stops or finishes, load the next playlist item into it. */
  autoLoadNext: boolean;
  /** Automation: start the next loaded item at the start-next point (or end) of the one on air. */
  automation: boolean;
  /** The players' Fade button fades out over this many seconds. */
  fadeOutSeconds: number;
  /** Automation runs everything through this one player (null: it alternates between the players). */
  automationDeck: DeckId | null;
  /** Play the players' tracks at an even loudness (measured per track). */
  normalize: { enabled: boolean; target: number };
  /** Use the mix points found by analysis for tracks without mix points of their own. */
  autoCues: boolean;
  /** Analyse library tracks in the background (loudness and mix points). */
  analyzeLibrary: boolean;
  playlist: PlaylistItem[];
  /** Playlist item id loaded in each player. */
  deckItems: Record<DeckId, string | null>;
  broadcast: BroadcastSettings;
}

export const MIN_GRID = 1;
export const MAX_ROWS = 8;
export const MAX_COLUMNS = 8;

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const defaultLink = (channel: number): FaderStartLink => ({
  enabled: false,
  channel,
  followChannelName: false,
  startThreshold: 5,
  stopThreshold: 2,
  onFaderDown: 'stop',
  listenToMute: true,
});

const emptyCart = (): CartSlot => ({ id: newId('cart'), track: null, color: 'grey', loop: false });

export const defaultPlayoutSettings = (): PlayoutSettings => ({
  deckCount: 2,
  decks: {
    A: { output: { deviceId: '', channelOffset: 0 }, faderStart: defaultLink(9) },
    B: { output: { deviceId: '', channelOffset: 0 }, faderStart: defaultLink(11) },
    C: { output: { deviceId: '', channelOffset: 0 }, faderStart: defaultLink(15) },
  },
  cartwall: {
    output: { deviceId: '', channelOffset: 0 },
    faderStart: { ...defaultLink(13), onFaderDown: 'stop' },
    rows: 3,
    columns: 4,
    carts: Array.from({ length: 12 }, emptyCart),
  },
  preview: { deviceId: '', channelOffset: 0 },
  voiceInput: { deviceId: '' },
  libraryFolders: [],
  autoLoadNext: true,
  automation: false,
  automationDeck: null,
  fadeOutSeconds: 3,
  normalize: { enabled: true, target: -18 },
  autoCues: true,
  analyzeLibrary: true,
  playlist: [],
  deckItems: { A: null, B: null, C: null },
  broadcast: defaultBroadcastSettings(),
});

export const DEFAULT_NOW_PLAYING_TEMPLATE = '{artist} - {title}';

export const defaultBroadcastSettings = (): BroadcastSettings => ({
  resumeAfterCrash: true,
  deadAir: { enabled: true, seconds: 5, onMixerSilence: false },
  fallback: { enabled: false, folder: null },
  asRun: true,
  duckDb: -10,
  nowPlaying: {
    textFile: { enabled: false, path: '', template: DEFAULT_NOW_PLAYING_TEMPLATE },
    webhook: { enabled: false, url: '' },
    icecast: { enabled: false, url: '', mount: '/stream', user: 'admin', password: '' },
  },
});

/** Grows or shrinks the cart list to rows × columns, keeping existing carts in order. */
export const resizeCarts = (carts: CartSlot[], rows: number, columns: number): CartSlot[] => {
  const count = clampInt(rows, MIN_GRID, MAX_ROWS) * clampInt(columns, MIN_GRID, MAX_COLUMNS);
  if (carts.length >= count) return carts.slice(0, count);
  return [...carts, ...Array.from({ length: count - carts.length }, emptyCart)];
};

const clampInt = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)));

/**
 * What a fader move means for a linked source.
 * The first reading of a channel never triggers: connecting to a mixer with the
 * fader already open must not start a song.
 */
export const faderEdge = (
  previous: number | undefined,
  value: number,
  link: Pick<FaderStartLink, 'startThreshold' | 'stopThreshold'>,
): 'start' | 'stop' | null => {
  if (previous === undefined) return null;
  const start = link.startThreshold;
  const stop = Math.min(link.stopThreshold, start);
  if (previous < start && value >= start) return 'start';
  if (previous >= stop && value < stop) return 'stop';
  return null;
};

export const isFaderOpen = (value: number | undefined, link: Pick<FaderStartLink, 'startThreshold'>) =>
  value !== undefined && value >= link.startThreshold;

/** Fader open and (when the mute button counts) the channel not muted. */
export const isChannelOpen = (
  value: number | undefined,
  muted: boolean | undefined,
  link: Pick<FaderStartLink, 'startThreshold' | 'listenToMute'>,
) => isFaderOpen(value, link) && !(link.listenToMute && muted === true);

/**
 * Known to be closed: the fader is down or the channel is muted. Unknown readings
 * (no mixer) do not count as closed, so automation keeps running without a mixer.
 */
export const isChannelClosed = (
  value: number | undefined,
  muted: boolean | undefined,
  link: Pick<FaderStartLink, 'startThreshold' | 'listenToMute'>,
) => (value !== undefined && value < link.startThreshold) || (link.listenToMute && muted === true);

/**
 * The next playlist item for a player: the first one not played, not loaded in any
 * player and not known to be missing on disk.
 */
export const nextItemToLoad = (
  playlist: PlaylistItem[],
  deckItems: Partial<Record<DeckId, string | null>>,
  missing: ReadonlySet<string> = new Set(),
): PlaylistItem | null => {
  const loaded = new Set(Object.values(deckItems).filter(Boolean));
  return playlist.find(item => !item.played && !loaded.has(item.id) && !(item.path && missing.has(item.path))) ?? null;
};

/** Moves an item; `to` is the index it ends up at. */
export const moveItem = <T>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || from >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(Math.max(0, Math.min(copy.length, to)), 0, item);
  return copy;
};

/** "Artist - Title.mp3" → "Artist - Title". Works with / and \ paths. */
export const titleFromPath = (path: string) => {
  const name = path.split(/[\\/]/).pop() || path;
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name).replace(/_/g, ' ').trim() || name;
};

/** m:ss, or h:mm:ss for an hour or longer. Rounds up so a countdown reads 0:00 only at the very end. */
export const formatTime = (seconds: number | undefined, roundUp = false) => {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = roundUp ? Math.ceil(seconds - 0.05) : Math.floor(seconds);
  const s = Math.max(0, total);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** Persisted form: no session-only tracks, no runtime fields. */
export const toStorable = (settings: PlayoutSettings): PlayoutSettings => {
  const storableTrack = (track: PlayoutTrack | null): PlayoutTrack | null => {
    if (!track?.path) return null;
    const { id, title, artist, path, duration, album, year, genre, bpm, kind, fallback } = track;
    return { id, title, artist, path, duration, album, year, genre, bpm, kind, fallback };
  };
  const playlist = settings.playlist
    .filter(item => item.path)
    .map(item => ({ ...storableTrack(item)!, played: item.played, fixedTime: item.fixedTime, fixedMode: item.fixedMode }));
  const kept = new Set(playlist.map(item => item.id));
  return {
    ...settings,
    playlist,
    deckItems: Object.fromEntries(
      DECK_IDS.map(id => [id, settings.deckItems[id] && kept.has(settings.deckItems[id]!) ? settings.deckItems[id] : null]),
    ) as Record<DeckId, string | null>,
    cartwall: {
      ...settings.cartwall,
      carts: settings.cartwall.carts.map(cart => ({ ...cart, track: storableTrack(cart.track) })),
    },
  };
};

/** Reads stored settings, filling in anything missing or malformed with defaults. */
export const fromStored = (raw: unknown): PlayoutSettings => {
  const defaults = defaultPlayoutSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const stored = raw as Partial<PlayoutSettings>;
  const deck = (id: DeckId): DeckSettings => ({
    output: { ...defaults.decks[id].output, ...stored.decks?.[id]?.output },
    faderStart: { ...defaults.decks[id].faderStart, ...stored.decks?.[id]?.faderStart },
  });
  const rows = clampInt(stored.cartwall?.rows ?? defaults.cartwall.rows, MIN_GRID, MAX_ROWS);
  const columns = clampInt(stored.cartwall?.columns ?? defaults.cartwall.columns, MIN_GRID, MAX_COLUMNS);
  const carts = Array.isArray(stored.cartwall?.carts)
    ? stored.cartwall.carts.map(cart => ({ ...emptyCart(), ...cart, color: CART_COLORS.includes(cart.color) ? cart.color : 'grey' }))
    : [];
  const playlist = Array.isArray(stored.playlist) ? stored.playlist.filter(item => item && item.id && item.path) : [];
  const ids = new Set(playlist.map(item => item.id));
  const deckItem = (id: DeckId) => {
    const itemId = stored.deckItems?.[id];
    return itemId && ids.has(itemId) ? itemId : null;
  };
  const deckCount: DeckCount = stored.deckCount === 3 ? 3 : 2;
  const deckItems = { A: null, B: null, C: null } as Record<DeckId, string | null>;
  const used = new Set<string>();
  for (const id of DECK_IDS.slice(0, deckCount)) {
    const itemId = deckItem(id);
    // One item is never loaded in two players
    if (itemId && !used.has(itemId)) {
      deckItems[id] = itemId;
      used.add(itemId);
    }
  }
  return {
    deckCount,
    decks: { A: deck('A'), B: deck('B'), C: deck('C') },
    cartwall: {
      output: { ...defaults.cartwall.output, ...stored.cartwall?.output },
      faderStart: { ...defaults.cartwall.faderStart, ...stored.cartwall?.faderStart },
      rows,
      columns,
      carts: resizeCarts(carts, rows, columns),
    },
    preview: { ...defaults.preview, ...stored.preview },
    voiceInput: voiceInputFromStored(stored.voiceInput),
    libraryFolders: Array.isArray(stored.libraryFolders) ? stored.libraryFolders.filter(f => typeof f === 'string') : [],
    autoLoadNext: stored.autoLoadNext ?? defaults.autoLoadNext,
    automation: stored.automation === true,
    fadeOutSeconds: Number.isFinite(stored.fadeOutSeconds) ? Math.min(15, Math.max(0.5, stored.fadeOutSeconds!)) : defaults.fadeOutSeconds,
    automationDeck: DECK_IDS.includes(stored.automationDeck as DeckId) ? (stored.automationDeck as DeckId) : null,
    normalize: {
      enabled: stored.normalize?.enabled ?? defaults.normalize.enabled,
      target: Number.isFinite(stored.normalize?.target) ? Math.min(-10, Math.max(-30, stored.normalize!.target)) : defaults.normalize.target,
    },
    autoCues: stored.autoCues ?? defaults.autoCues,
    analyzeLibrary: stored.analyzeLibrary ?? defaults.analyzeLibrary,
    playlist,
    deckItems,
    broadcast: broadcastFromStored(stored.broadcast),
  };
};

const finite = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

const voiceInputFromStored = (raw: Partial<VoiceInput> | undefined): VoiceInput => {
  const deviceId = typeof raw?.deviceId === 'string' ? raw.deviceId : '';
  const pw = raw?.pipewire;
  if (pw && typeof pw.source === 'string' && pw.source && Number.isInteger(pw.channel) && pw.channel >= 0) {
    return { deviceId: '', pipewire: { source: pw.source, channel: pw.channel, label: typeof pw.label === 'string' ? pw.label : pw.source } };
  }
  return { deviceId };
};

const broadcastFromStored = (raw: Partial<BroadcastSettings> | undefined): BroadcastSettings => {
  const d = defaultBroadcastSettings();
  if (!raw || typeof raw !== 'object') return d;
  const np = raw.nowPlaying ?? ({} as Partial<NowPlayingOutput>);
  return {
    resumeAfterCrash: bool(raw.resumeAfterCrash, d.resumeAfterCrash),
    deadAir: {
      enabled: bool(raw.deadAir?.enabled, d.deadAir.enabled),
      seconds: finite(raw.deadAir?.seconds, d.deadAir.seconds, 2, 60),
      onMixerSilence: bool(raw.deadAir?.onMixerSilence, d.deadAir.onMixerSilence),
    },
    fallback: {
      enabled: bool(raw.fallback?.enabled, d.fallback.enabled),
      folder: typeof raw.fallback?.folder === 'string' && raw.fallback.folder ? raw.fallback.folder : null,
    },
    asRun: bool(raw.asRun, d.asRun),
    duckDb: finite(raw.duckDb, d.duckDb, -30, 0),
    nowPlaying: {
      textFile: {
        enabled: bool(np.textFile?.enabled, false),
        path: text(np.textFile?.path, ''),
        template: text(np.textFile?.template, d.nowPlaying.textFile.template) || d.nowPlaying.textFile.template,
      },
      webhook: { enabled: bool(np.webhook?.enabled, false), url: text(np.webhook?.url, '') },
      icecast: {
        enabled: bool(np.icecast?.enabled, false),
        url: text(np.icecast?.url, ''),
        mount: text(np.icecast?.mount, d.nowPlaying.icecast.mount),
        user: text(np.icecast?.user, d.nowPlaying.icecast.user),
        password: text(np.icecast?.password, ''),
      },
    },
  };
};

// ---------- scheduling ----------

/** 24-hour "14:00", "14:00:30", "1400" or "140030" → seconds since midnight; null when not a valid time. */
export const parseTimeOfDay = (value: string | undefined): number | null => {
  const text = (value ?? '').trim();
  const digits = /^\d{3,6}$/.test(text) ? text.padStart(text.length % 2 ? text.length + 1 : text.length, '0') : null;
  const match = digits
    ? /^(\d{2})(\d{2})(\d{2})?$/.exec(digits)
    : /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(text);
  if (!match) return null;
  const [h, m, sec] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (h > 23 || m > 59 || sec > 59) return null;
  return h * 3600 + m * 60 + sec;
};

/** "14:00:30" from seconds since midnight (seconds left out when zero). */
export const formatTimeOfDay = (seconds: number) => {
  const h = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const sec = seconds % 60;
  return sec ? `${h}:${m}:${String(sec).padStart(2, '0')}` : `${h}:${m}`;
};

/**
 * When a fixed time comes up (ms since epoch): today at that time, or tomorrow
 * once it lies more than `grace` ms in the past.
 */
export const fixedTimeAt = (time: string | undefined, now: number, grace = 60_000): number | null => {
  const seconds = parseTimeOfDay(time);
  if (seconds === null) return null;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const at = today.getTime() + seconds * 1000;
  return at < now - grace ? at + 24 * 3600 * 1000 : at;
};

// ---------- now playing ----------

/** Fills a now-playing template: {artist}, {title}, {album}, {year}, {genre}, {duration}. */
export const formatNowPlaying = (template: string, track: PlayoutTrack) => {
  const values: Record<string, string> = {
    artist: track.artist ?? '',
    title: track.title,
    album: track.album ?? '',
    year: track.year ? String(track.year) : '',
    genre: track.genre ?? '',
    duration: track.duration ? formatTime(track.duration) : '',
  };
  const filled = template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? values[key] : whole));
  // Without an artist, "{artist} - {title}" should not start with " - "
  return filled.replace(/^\s*[-–:|]\s*/, '').replace(/\s*[-–:|]\s*$/, '').trim();
};

// ---------- fallback ----------

/**
 * A random track for the fallback, avoiding the most recently played ones while
 * there is a choice. `random` returns 0..1 (Math.random in the app).
 */
export const pickFallback = (paths: string[], recent: readonly string[], random: () => number = Math.random): string | null => {
  if (!paths.length) return null;
  const avoid = new Set(recent);
  const fresh = paths.filter(p => !avoid.has(p));
  const pool = fresh.length ? fresh : paths;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
};
