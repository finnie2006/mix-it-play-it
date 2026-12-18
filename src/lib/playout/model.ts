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
  /** A recorded voice track: the other players duck while it plays. A stream: an internet stream relayed live. */
  kind?: TrackKind;
  /** Stream items: the http(s) address of the internet stream. Its planned length is `duration`. */
  streamUrl?: string;
  /** Stream items: this many seconds of silence count as the stream being lost (0: never). */
  silenceTimeout?: number;
  /** Added by automation from the fallback folder (the playlist had run out). */
  fallback?: boolean;
}

export type TrackKind = 'music' | 'voice' | 'stream';

/** A stream's silence detection when none is set: this many seconds below -40 dB. */
export const DEFAULT_STREAM_SILENCE_SECONDS = 15;

/** Only plain web streams; anything else is refused. */
export const isStreamUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Tag fields copied along with a track. */
export const TAG_KEYS = ['album', 'year', 'genre', 'bpm'] as const;

/** How an item went off air: played to its end, stopped or faded, taken over by the next, ejected. */
export type PlayEnd = 'end' | 'stop' | 'handover' | 'eject';

export interface PlaylistItem extends PlayoutTrack {
  played?: boolean;
  /** When it went on air (ms since epoch): shown as its start time once played. */
  startedAt?: number;
  /** When it went off air (ms since epoch), and how: as in the as-run log. */
  endedAt?: number;
  ended?: PlayEnd;
  /** Automation starts this item at this time of day ("HH:MM" or "HH:MM:SS"). */
  fixedTime?: string;
  /** Hard: at the time, the item on air fades out. Soft: the item follows the one on air. */
  fixedMode?: FixedMode;
  /**
   * Fill ("uitvullend"): part of the block that ends exactly when the fixed-time item after
   * it starts. The block starts at that time minus its own length (e.g. ads before the news).
   */
  fill?: boolean;
  /** Linked to the next item: that one starts by itself when this one hands over, also without automation. */
  linkNext?: boolean;
  /** Put in by a news source that plays every hour. */
  hourly?: boolean;
  /** Put in from the day's plan: when its block starts (ms since epoch). */
  planAt?: number;
  /** Part of a commercial block. */
  ad?: AdTag;
}

/** What an item of a commercial block is, for the playlist and the as-run log. */
export interface AdTag {
  kind: 'spot' | 'reminder' | 'jingle';
  /** The name of the block. */
  block: string;
  campaignId?: string;
  campaign?: string;
  advertiser?: string;
}

const AD_KINDS: ReadonlyArray<AdTag['kind']> = ['spot', 'reminder', 'jingle'];

/** A stored ad tag; undefined when it is not one. */
export const adTagFrom = (raw: unknown): AdTag | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  if (!AD_KINDS.includes(value.kind as AdTag['kind']) || typeof value.block !== 'string') return undefined;
  const tag: AdTag = { kind: value.kind as AdTag['kind'], block: value.block.slice(0, 120) };
  for (const key of ['campaignId', 'campaign', 'advertiser'] as const) {
    if (typeof value[key] === 'string' && value[key]) tag[key] = (value[key] as string).slice(0, 120);
  }
  return tag;
};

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
  /**
   * Soft fixed times ("semi-vast"): the item on air may run on at most this many seconds
   * past the time; then it fades out after all. 0: no limit.
   */
  softMaxLate: number;
  nowPlaying: NowPlayingOutput;
  /** Files that are replaced regularly, such as the news: watched, and optionally downloaded. */
  news: NewsSource[];
}

/**
 * A file that another program (or the app itself) replaces regularly, such as the hourly
 * news. Its length follows the new file, and the app warns when it is too old when due.
 */
export interface NewsSource {
  id: string;
  name: string;
  /** The audio file that gets replaced. */
  path: string;
  /** Older than this when it is about to play (or at the hour): a warning. */
  maxAgeMinutes: number;
  /** Optional: the app fetches the file itself, every hour at this minute (0-59); with a login if the server asks for one. */
  download: { enabled: boolean; url: string; minute: number; user?: string; password?: string };
  /** Optional: automation plays it every hour at this minute (0-59), as a fixed time. */
  play?: { enabled: boolean; minute: number; mode: FixedMode };
  /** Too old when a fixed time (or the hour) comes: leave it out instead of playing it. */
  skipWhenOld?: boolean;
  /** Optional: a music bed under it, looped on the same player, faded out when it ends. */
  bed?: NewsBed;
}

/** A bed under a news item: a looped file at a lower level. */
export interface NewsBed {
  enabled: boolean;
  path: string;
  /** Level of the bed under the news in dB, relative to its loudness-corrected level (negative). */
  gainDb: number;
  /**
   * Where in the bed the news comes in (seconds from its cue in). 0: they start together.
   * Before that the bed plays at full level, as an intro; then it drops to `gainDb`.
   */
  newsAt: number;
}

export const MAX_BED_INTRO_SECONDS = 120;

export const DEFAULT_BED_GAIN_DB = -14;

/** The last time it was this minute of the hour (ms). */
export const lastHourlyTime = (minute: number, now: number) => {
  const at = new Date(now);
  at.setMinutes(minute, 0, 0);
  return at.getTime() > now ? at.getTime() - 3600_000 : at.getTime();
};

export const newNewsSource = (): NewsSource => ({
  id: newId('news'),
  name: 'News',
  path: '',
  maxAgeMinutes: 20,
  download: { enabled: false, url: '', minute: 58 },
});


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

/** A microphone shown on the dashboard when the app is only a playout (there is no mixer to meter it). */
export interface DashboardMic {
  input: VoiceInput;
  /** Shown under its meter. */
  name: string;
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
  /** Microphone meter on the dashboard in playout-only mode; null: none. */
  dashboardMic: DashboardMic | null;
  /** Library folders, scanned for audio. */
  libraryFolders: string[];
  cartwall: CartwallSettings;
  /** After a player stops or finishes, load the next playlist item into it. */
  autoLoadNext: boolean;
  /** Keep only this many played items in the playlist, the most recent; null: keep them all. */
  keepPlayed: number | null;
  /** The playlist scrolls along when the next item goes on air. */
  followOnAir: boolean;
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
  dashboardMic: null,
  libraryFolders: [],
  autoLoadNext: true,
  keepPlayed: null,
  followOnAir: true,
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
  softMaxLate: 120,
  news: [],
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

/**
 * Leaves out played items beyond the most recent `keep` (later in the playlist is more recent).
 * Items in `inUse` (loaded or on air) stay, and do not count.
 */
export const trimPlayed = (playlist: PlaylistItem[], keep: number | null, inUse: ReadonlySet<string>): PlaylistItem[] => {
  if (keep === null) return playlist;
  const played = playlist.filter(item => item.played && !inUse.has(item.id));
  if (played.length <= keep) return playlist;
  const gone = new Set(played.slice(0, played.length - keep).map(item => item.id));
  return playlist.filter(item => !gone.has(item.id));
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
    if (!track?.path && !track?.streamUrl) return null;
    const { id, title, artist, path, duration, album, year, genre, bpm, kind, fallback, streamUrl, silenceTimeout } = track;
    return { id, title, artist, path, duration, album, year, genre, bpm, kind, fallback, streamUrl, silenceTimeout };
  };
  const playlist = settings.playlist
    .filter(item => item.path || item.streamUrl)
    .map(item => ({
      ...storableTrack(item)!,
      played: item.played,
      startedAt: item.startedAt,
      endedAt: item.endedAt,
      ended: item.ended,
      fixedTime: item.fixedTime,
      fixedMode: item.fixedMode,
      fill: item.fill,
      linkNext: item.linkNext,
      hourly: item.hourly,
      planAt: item.planAt,
      ad: item.ad,
    }));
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
  const playlist = Array.isArray(stored.playlist)
    ? stored.playlist.filter(item => item && item.id && (item.path || (item.kind === 'stream' && isStreamUrl(item.streamUrl))))
    : [];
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
    dashboardMic: stored.dashboardMic && typeof stored.dashboardMic === 'object'
      ? { input: voiceInputFromStored(stored.dashboardMic.input), name: text(stored.dashboardMic.name, '').slice(0, 40) }
      : null,
    libraryFolders: Array.isArray(stored.libraryFolders) ? stored.libraryFolders.filter(f => typeof f === 'string') : [],
    autoLoadNext: stored.autoLoadNext ?? defaults.autoLoadNext,
    keepPlayed: Number.isInteger(stored.keepPlayed) && stored.keepPlayed! >= 0 ? Math.min(stored.keepPlayed!, 500) : null,
    followOnAir: stored.followOnAir ?? defaults.followOnAir,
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

const newsFromStored = (raw: Partial<NewsSource> | null | undefined): NewsSource[] => {
  if (!raw || typeof raw !== 'object') return [];
  const d = newNewsSource();
  const download = raw.download ?? ({} as Partial<NewsSource['download']>);
  return [{
    id: text(raw.id, d.id) || d.id,
    name: text(raw.name, d.name),
    path: text(raw.path, ''),
    maxAgeMinutes: finite(raw.maxAgeMinutes, d.maxAgeMinutes, 1, 24 * 60),
    download: {
      enabled: bool(download.enabled, false),
      url: text(download.url, ''),
      minute: Math.round(finite(download.minute, d.download.minute, 0, 59)),
      user: text(download.user, '') || undefined,
      password: text(download.password, '') || undefined,
    },
    play: raw.play && typeof raw.play === 'object'
      ? {
          enabled: bool(raw.play.enabled, false),
          minute: Math.round(finite(raw.play.minute, 0, 0, 59)),
          mode: raw.play.mode === 'soft' ? 'soft' : 'hard',
        }
      : undefined,
    skipWhenOld: raw.skipWhenOld === true || undefined,
    bed: raw.bed && typeof raw.bed === 'object'
      ? {
          enabled: bool(raw.bed.enabled, false),
          path: text(raw.bed.path, ''),
          gainDb: Math.round(finite(raw.bed.gainDb, DEFAULT_BED_GAIN_DB, -40, 0)),
          newsAt: Math.round(finite(raw.bed.newsAt, 0, 0, MAX_BED_INTRO_SECONDS) * 100) / 100,
        }
      : undefined,
  }];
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
    softMaxLate: finite(raw.softMaxLate, d.softMaxLate, 0, 900),
    news: Array.isArray(raw.news) ? raw.news.flatMap(newsFromStored) : [],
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

/** A length typed by hand: "90" (minutes), "45:00" (min:sec) or "1:30:00" (h:min:sec) → seconds; null when not a length. */
export const parseLength = (value: string): number | null => {
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) > 0 ? Number(text) * 60 : null;
  const parts = text.split(':');
  if (parts.length < 2 || parts.length > 3 || !parts.every(p => /^\d{1,2}$/.test(p) || /^\d+$/.test(p))) return null;
  const numbers = parts.map(Number);
  const [h, m, sec] = numbers.length === 3 ? numbers : [0, numbers[0], numbers[1]];
  if (sec > 59 || (numbers.length === 3 && m > 59)) return null;
  const total = h * 3600 + m * 60 + sec;
  return total > 0 ? total : null;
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
  // By the clock, also on a day the clock changes
  const at = new Date(now);
  at.setHours(0, 0, seconds, 0);
  if (at.getTime() < now - grace) at.setDate(at.getDate() + 1);
  return at.getTime();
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
