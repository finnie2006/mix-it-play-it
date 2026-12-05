import { COLUMN_IDS, ColumnId, LabelColumn, MAX_NAME, Row, hourOn, labelsOf, nameKey } from './catalog';
import { FixedMode, PlaylistItem, formatTimeOfDay, isStreamUrl, newId, parseTimeOfDay } from './model';
import { fromSavedItems } from './savedPlaylist';

/**
 * The format planner: an hour format is a list of lines, each saying what kind of track comes
 * there; planning an hour chooses tracks for those lines. Everything here is pure.
 */

// ---------- format ----------

/** Wanted, unwanted, or good enough when nothing wanted is left. */
export type Mark = 'yes' | 'alt' | 'no';
export type Marks = Partial<Record<ColumnId, Record<string, Mark>>>;

export const SHUFFLE_GROUPS = [1, 2, 3, 4] as const;
export type ShuffleGroup = typeof SHUFFLE_GROUPS[number];

interface LineOptions {
  id: string;
  /** Lines of the same group change places at random. */
  shuffle?: ShuffleGroup;
  /** Starts the next item by itself, also without automation. */
  link?: true;
  /** The last lines of a format: they end exactly when the hour does. */
  fill?: true;
  /** An hour that is not full yet goes on from this line. */
  restart?: true;
}

export type CriteriaLine = LineOptions & { type: 'criteria'; marks: Marks };
/** `duration`: the length to plan with instead of the file's own, seconds. */
export type TrackLine = LineOptions & { type: 'track'; path: string; title: string; artist?: string; duration?: number };
export type StreamLine = LineOptions & { type: 'stream'; url: string; title: string; duration: number };
/** Where a commercial block comes, instead of on its time. */
export type BreakLine = LineOptions & { type: 'break'; blockId: string };
export type FormatLine = CriteriaLine | TrackLine | StreamLine | BreakLine;

export interface HourFormat {
  id: string;
  name: string;
  lines: FormatLine[];
  /** Seconds left free at the start of the hour, for what comes by itself (the hourly news). */
  reserve: number;
}

// ---------- rules ----------

export const RULE_IDS = ['separation', 'artist', 'title', 'yesterday', 'week', 'season'] as const;
export type RuleId = typeof RULE_IDS[number];
export type RuleMode = 'hard' | 'soft' | 'off';
export const RULE_MODES: readonly RuleMode[] = ['hard', 'soft', 'off'];

export interface PlannerSettings {
  /** Most important first: of the soft rules the last one gives way first. */
  rules: Array<{ id: RuleId; mode: RuleMode }>;
  titleMinutes: number;
  /** For artists without a separation of their own. */
  artistMinutes: number;
  /** Not this close to the time of day it was on yesterday or the day before. */
  yesterdayMinutes: number;
}

/** How a block starts: on its time, after the item on air, or whenever the one before ends. */
export type BlockMode = 'slide' | FixedMode;
export const BLOCK_MODES: readonly BlockMode[] = ['slide', 'soft', 'hard'];

export interface DayEntry {
  id: string;
  /** "HH:MM" or "HH:MM:SS". The block lasts until the next entry, or midnight. */
  time: string;
  mode: BlockMode;
  formatId: string;
}

export interface DayFormat {
  id: string;
  name: string;
  entries: DayEntry[];
}

export interface PlannerData {
  version: 1;
  formats: HourFormat[];
  days: DayFormat[];
  /** The day format of each weekday, Monday first. */
  weekdays: Array<string | null>;
  /** Automation puts the planned hours in the playlist. */
  play: boolean;
  /** Plans tomorrow at 23:45 when that has not been done. */
  autoPlan: boolean;
  settings: PlannerSettings;
}

export const defaultSettings = (): PlannerSettings => ({
  rules: RULE_IDS.map(id => ({ id, mode: id === 'week' || id === 'season' ? 'hard' : 'soft' })),
  titleMinutes: 240,
  artistMinutes: 60,
  yesterdayMinutes: 60,
});

export const emptyPlanner = (): PlannerData => ({
  version: 1, formats: [], days: [], weekdays: Array(7).fill(null), play: false, autoPlan: false, settings: defaultSettings(),
});

export const MAX_LINES = 200;
export const MAX_FORMATS = 200;
export const MAX_ENTRIES = 96;
export const MAX_SECONDS = 24 * 3600;
export const MAX_RULE_MINUTES = 7 * 24 * 60;

// ---------- reading stored data ----------

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const number = (value: unknown, max: number, fallback = 0) =>
  (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(max, Math.round(value)) : fallback);

const marksFrom = (raw: unknown): Marks => {
  const marks: Marks = {};
  if (!isObject(raw)) return marks;
  for (const column of COLUMN_IDS) {
    const value = raw[column];
    if (!isObject(value)) continue;
    const entries = Object.entries(value).filter((e): e is [string, Mark] => e[1] === 'yes' || e[1] === 'alt' || e[1] === 'no');
    if (entries.length) marks[column] = Object.fromEntries(entries);
  }
  return marks;
};

const lineFrom = (raw: unknown): FormatLine | null => {
  if (!isObject(raw)) return null;
  const options: LineOptions = {
    id: text(raw.id, MAX_NAME) || newId('line'),
    ...(SHUFFLE_GROUPS.includes(raw.shuffle as ShuffleGroup) ? { shuffle: raw.shuffle as ShuffleGroup } : {}),
    ...(raw.link === true ? { link: true } : {}),
    ...(raw.fill === true ? { fill: true } : {}),
    ...(raw.restart === true ? { restart: true } : {}),
  };
  if (raw.type === 'criteria') return { ...options, type: 'criteria', marks: marksFrom(raw.marks) };
  if (raw.type === 'track') {
    // Without a path: still to be chosen. A path is kept exactly as it is.
    const path = typeof raw.path === 'string' ? raw.path : '';
    const duration = number(raw.duration, MAX_SECONDS);
    const artist = text(raw.artist);
    return { ...options, type: 'track', path, title: text(raw.title), ...(artist ? { artist } : {}), ...(duration ? { duration } : {}) };
  }
  if (raw.type === 'stream') return { ...options, type: 'stream', url: text(raw.url, 2000), title: text(raw.title), duration: number(raw.duration, MAX_SECONDS, 3600) };
  if (raw.type === 'break') return { ...options, type: 'break', blockId: text(raw.blockId, MAX_NAME) };
  return null;
};

const formatFrom = (raw: unknown): HourFormat | null => {
  if (!isObject(raw)) return null;
  const id = text(raw.id, MAX_NAME);
  const name = text(raw.name, MAX_NAME);
  if (!id || !name) return null;
  const seen = new Set<string>();
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).slice(0, MAX_LINES).flatMap((value): FormatLine[] => {
    const line = lineFrom(value);
    if (!line || seen.has(line.id)) return [];
    seen.add(line.id);
    return [line];
  });
  return { id, name, lines, reserve: number(raw.reserve, 3600) };
};

const settingsFrom = (raw: unknown): PlannerSettings => {
  const base = defaultSettings();
  if (!isObject(raw)) return base;
  const known = new Map<RuleId, RuleMode>();
  for (const rule of Array.isArray(raw.rules) ? raw.rules : []) {
    if (isObject(rule) && RULE_IDS.includes(rule.id as RuleId) && RULE_MODES.includes(rule.mode as RuleMode)) known.set(rule.id as RuleId, rule.mode as RuleMode);
  }
  return {
    rules: [...[...known].map(([id, mode]) => ({ id, mode })), ...base.rules.filter(rule => !known.has(rule.id))],
    titleMinutes: number(raw.titleMinutes, MAX_RULE_MINUTES, base.titleMinutes),
    artistMinutes: number(raw.artistMinutes, MAX_RULE_MINUTES, base.artistMinutes),
    yesterdayMinutes: number(raw.yesterdayMinutes, 12 * 60, base.yesterdayMinutes),
  };
};

const dayFrom = (raw: unknown): DayFormat | null => {
  if (!isObject(raw)) return null;
  const id = text(raw.id, MAX_NAME);
  const name = text(raw.name, MAX_NAME);
  if (!id || !name) return null;
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).slice(0, MAX_ENTRIES).flatMap((value): DayEntry[] => {
    if (!isObject(value)) return [];
    const seconds = parseTimeOfDay(text(value.time));
    if (seconds === null) return [];
    const mode = BLOCK_MODES.includes(value.mode as BlockMode) ? value.mode as BlockMode : 'slide';
    return [{ id: text(value.id, MAX_NAME) || newId('block'), time: formatTimeOfDay(seconds), mode, formatId: text(value.formatId, MAX_NAME) }];
  });
  return { id, name, entries };
};

/** The stored planner; anything malformed is left out. */
export const plannerFrom = (raw: unknown): PlannerData => {
  if (!isObject(raw)) return emptyPlanner();
  const seen = new Set<string>();
  const formats = (Array.isArray(raw.formats) ? raw.formats : []).slice(0, MAX_FORMATS).flatMap((value): HourFormat[] => {
    const format = formatFrom(value);
    if (!format || seen.has(format.id)) return [];
    seen.add(format.id);
    return [format];
  });
  const seenDays = new Set<string>();
  const days = (Array.isArray(raw.days) ? raw.days : []).slice(0, MAX_FORMATS).flatMap((value): DayFormat[] => {
    const day = dayFrom(value);
    if (!day || seenDays.has(day.id)) return [];
    seenDays.add(day.id);
    return [day];
  });
  const weekdays = Array.from({ length: 7 }, (_, i): string | null => {
    const id = Array.isArray(raw.weekdays) ? raw.weekdays[i] : null;
    return typeof id === 'string' && seenDays.has(id) ? id : null;
  });
  return { version: 1, formats, days, weekdays, play: raw.play === true, autoPlan: raw.autoPlan === true, settings: settingsFrom(raw.settings) };
};

// ---------- criteria ----------

/**
 * Whether a track fits a line: at least one wanted label in every column that has any, and
 * none that is unwanted. With alternatives, those count as wanted too.
 */
export const matches = (row: Row, marks: Marks, alternatives = false): boolean => {
  for (const column of COLUMN_IDS) {
    const own = marks[column];
    if (!own) continue;
    const labels = labelsOf(row.meta, column);
    if (labels.some(id => own[id] === 'no')) return false;
    const wanted = Object.values(own).includes('yes');
    if (wanted && !labels.some(id => own[id] === 'yes' || (alternatives && own[id] === 'alt'))) return false;
  }
  return true;
};

/** Tracks the planner may use at all, with a known length. */
export const isPlannable = (row: Row) => row.meta?.planner !== false && !!row.entry.duration && row.entry.duration > 0;

/** Tracks for a line, whatever the time. */
export const countMatches = (rows: Row[], marks: Marks, alternatives = false) =>
  rows.reduce((count, row) => count + (isPlannable(row) && matches(row, marks, alternatives) ? 1 : 0), 0);

/** A copy with a label's mark on the next value: none, wanted, alternative, unwanted. */
export const cycleMark = (marks: Marks, column: ColumnId, label: string): Marks => {
  const order: Array<Mark | undefined> = [undefined, 'yes', 'alt', 'no'];
  const next = order[(order.indexOf(marks[column]?.[label]) + 1) % order.length];
  const own = { ...marks[column] };
  if (next) own[label] = next;
  else delete own[label];
  const result = { ...marks, [column]: own };
  if (!Object.keys(own).length) delete result[column];
  return result;
};

/** A line's criteria in words, for the list. */
export const describeMarks = (marks: Marks, columns: LabelColumn[]): string =>
  columns.flatMap(column => {
    const own = marks[column.id];
    if (!own) return [];
    const names = (mark: Mark) => column.labels.filter(label => own[label.id] === mark).map(label => label.name);
    const parts = [names('yes').join(' / '), ...names('alt').map(name => `(${name})`), ...names('no').map(name => `✗ ${name}`)];
    const joined = parts.filter(Boolean).join(' ');
    return joined ? [joined] : [];
  }).join(', ');

// ---------- what was and will be on air ----------

export interface Use {
  /** ms since epoch. */
  at: number;
  path?: string;
  artist?: string;
  title?: string;
}

/** Planning a day compares every name hundreds of times; working out its key is the slow part. */
const keys = new Map<string, string>();
const keyOf = (name: string) => {
  let key = keys.get(name);
  if (key === undefined) {
    if (keys.size > 100_000) keys.clear();
    key = nameKey(name);
    keys.set(name, key);
  }
  return key;
};

const NONE: readonly number[] = [];

/** Looks up when a file, an artist or a title is on air. */
export class UseIndex {
  private paths = new Map<string, number[]>();
  private artists = new Map<string, number[]>();
  private titles = new Map<string, number[]>();

  constructor(uses: Use[] = []) {
    uses.forEach(use => this.add(use));
  }

  add({ at, path, artist, title }: Use) {
    const put = (map: Map<string, number[]>, key: string) => {
      if (!key) return;
      const list = map.get(key);
      if (list) list.push(at);
      else map.set(key, [at]);
    };
    put(this.paths, path ?? '');
    put(this.artists, artist ? keyOf(artist) : '');
    put(this.titles, title ? keyOf(title) : '');
  }

  ofPath = (path: string): readonly number[] => this.paths.get(path) ?? NONE;
  ofArtist = (artist: string): readonly number[] => this.artists.get(keyOf(artist)) ?? NONE;
  ofTitle = (title: string): readonly number[] => this.titles.get(keyOf(title)) ?? NONE;
}

// ---------- rules on a track ----------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const within = (times: readonly number[], at: number, ms: number) => {
  if (ms <= 0) return false;
  for (const time of times) if (time - at < ms && at - time < ms) return true;
  return false;
};

/** The last moment asked for: thousands of tracks are checked for the same one. */
const onceFor = <T>(work: (at: number) => T) => {
  let last: { at: number; value: T } | undefined;
  return (at: number): T => {
    if (last?.at !== at) last = { at, value: work(at) };
    return last.value;
  };
};

/** The same time of day, one and two days earlier (also when the clock changed). */
const daysBefore = onceFor(at => [1, 2].map(days => {
  const date = new Date(at);
  date.setDate(date.getDate() - days);
  return date.getTime();
}));
const weekHour = onceFor(at => {
  const date = new Date(at);
  return { day: (date.getDay() + 6) % 7, hour: date.getHours() };
});
const monthDay = onceFor(at => dateKey(at).slice(5));

export const inWeekHours = (row: Row, at: number) => {
  const week = row.meta?.week;
  if (!week) return true;
  const { day, hour } = weekHour(at);
  return hourOn(week, day, hour);
};

export const inSeason = (row: Row, at: number) => {
  const season = row.meta?.season;
  if (!season) return true;
  const day = monthDay(at);
  return season.from <= season.to ? day >= season.from && day <= season.to : day >= season.from || day <= season.to;
};

/**
 * Whether a track breaks a rule at a time. A track's own separation, when shorter, also counts
 * for its title and artist; a separation of 0 means it may come back at any moment.
 */
export const breaksRule = (rule: RuleId, row: Row, at: number, uses: UseIndex, settings: PlannerSettings): boolean => {
  const { entry, meta } = row;
  const own = meta?.separation === undefined ? Infinity : meta.separation * HOUR;
  switch (rule) {
    case 'separation':
      return meta?.separation !== undefined && within(uses.ofPath(entry.path), at, own);
    case 'title':
      return within(uses.ofTitle(entry.title), at, Math.min(own, settings.titleMinutes * MINUTE));
    case 'artist': {
      const wanted = row.artistSeparation === undefined ? settings.artistMinutes * MINUTE : row.artistSeparation * HOUR;
      return !!entry.artist && within(uses.ofArtist(entry.artist), at, Math.min(own, wanted));
    }
    case 'yesterday':
      return own > 0 && daysBefore(at).some(before => within(uses.ofPath(entry.path), before, settings.yesterdayMinutes * MINUTE));
    case 'week':
      return !inWeekHours(row, at);
    case 'season':
      return !inSeason(row, at);
  }
};

// ---------- choosing ----------

export interface Choice {
  row: Row;
  /** How many tracks could have been chosen. */
  count: number;
  /** Only an alternative was left. */
  alternative: boolean;
  /** Soft rules that gave way for this track. */
  relaxed: RuleId[];
}

const shuffled = <T>(list: T[], random: () => number): T[] => {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

interface Candidate {
  row: Row;
  alternative: boolean;
}

/** The tracks that fit a line's labels do not change while planning. */
const candidates = new WeakMap<Row[], WeakMap<Marks, Candidate[]>>();
const candidatesFor = (rows: Row[], marks: Marks): Candidate[] => {
  let known = candidates.get(rows);
  if (!known) candidates.set(rows, known = new WeakMap());
  let list = known.get(marks);
  if (!list) {
    const alternatives = Object.values(marks).some(own => Object.values(own ?? {}).includes('alt'));
    list = rows
      .filter(row => isPlannable(row) && matches(row, marks, alternatives))
      .map(row => ({ row, alternative: alternatives && !matches(row, marks) }));
    known.set(marks, list);
  }
  return list;
};

/**
 * Chooses a track: first one that keeps to every rule, then an alternative that does, and only
 * then the soft rules give way one by one, the least important first. Among the tracks that
 * fit, one of those that were not on air for the longest time.
 */
export const chooseTrack = (rows: Row[], marks: Marks, at: number, uses: UseIndex, settings: PlannerSettings, random: () => number): Choice | null => {
  const hard = settings.rules.filter(rule => rule.mode === 'hard').map(rule => rule.id);
  const soft = settings.rules.filter(rule => rule.mode === 'soft').map(rule => rule.id);
  const pool = candidatesFor(rows, marks)
    .filter(({ row }) => !hard.some(rule => breaksRule(rule, row, at, uses, settings)))
    .map(({ row, alternative }) => ({
      row,
      alternative,
      broken: soft.filter(rule => breaksRule(rule, row, at, uses, settings)),
    }));

  for (let keep = soft.length; keep >= 0; keep--) {
    const kept = soft.slice(0, keep);
    const fitting = pool.filter(candidate => !candidate.broken.some(rule => kept.includes(rule)));
    for (const alternative of [false, true]) {
      const group = fitting.filter(candidate => candidate.alternative === alternative);
      if (!group.length) continue;
      const lastUse = new Map(group.map(candidate => [candidate, Math.max(-Infinity, ...uses.ofPath(candidate.row.entry.path))]));
      // Shuffled first, so tracks that were never on air come in any order
      const oldest = shuffled(group, random).sort((a, b) => {
        const x = lastUse.get(a)!;
        const y = lastUse.get(b)!;
        return x === y ? 0 : x - y;
      });
      const chosen = oldest[Math.floor(random() * Math.min(10, Math.ceil(oldest.length / 4)))];
      return { row: chosen.row, count: group.length, alternative, relaxed: chosen.broken };
    }
  }
  return null;
};

// ---------- planning an hour ----------

export interface PlannedItem {
  item: PlaylistItem;
  /** Expected start, ms since epoch. */
  at: number;
  /** Seconds until the next one starts. */
  length: number;
  lineId: string;
  /** Number of the line in the format, from 1. */
  lineNumber: number;
  /** For lines with criteria. */
  choice?: Omit<Choice, 'row'>;
}

export interface SkippedLine {
  lineId: string;
  lineNumber: number;
  at: number;
  reason: 'none' | 'missing';
}

/** Which commercial block: the block of the schedule, at an hour of a date. */
export interface BreakRef {
  date: string;
  blockId: string;
  hour: number;
}

/** How a commercial block takes its place (see AdBlockMode in ads.ts). */
export type BreakMode = 'slide' | 'soft' | 'hard' | 'fill';

/** A commercial block for the planner: when it is due, and what is in it now. */
export interface PlanBreak {
  ref: BreakRef;
  name: string;
  mode: BreakMode;
  /** Its time; for a fill block when it ends. */
  at: number;
  /** With their lengths; none when nothing is booked yet. */
  items: PlaylistItem[];
}

/** Where a commercial block went: its items are those from index on, count of them. */
export interface PlannedBreak {
  ref: BreakRef;
  name: string;
  mode: BreakMode;
  at: number;
  index: number;
  count: number;
  /** A fill block at the end: it ends where the next block starts. */
  end?: true;
}

export interface HourPlan {
  items: PlannedItem[];
  skipped: SkippedLine[];
  breaks: PlannedBreak[];
  /** When the last item ends. */
  end: number;
  /** When it has to end. */
  target: number;
}

export interface PlanInput {
  format: HourFormat;
  /** When the hour starts, ms since epoch. */
  start: number;
  /** When the next one starts. */
  until: number;
  rows: Row[];
  uses: Use[];
  settings: PlannerSettings;
  /** How long an item holds the air, seconds (undefined: not known). */
  lengthOf: (item: PlaylistItem) => number | undefined;
  /** Fixes the first item to the start time. */
  fixed?: FixedMode;
  /** Commercial blocks; those due in this hour are planned in. */
  breaks?: PlanBreak[];
  random?: () => number;
}

const MAX_ITEMS = 500;

const breakSeconds = (items: PlaylistItem[]) => items.reduce((sum, item) => sum + (item.duration ?? 0), 0);

/** The items of a commercial block as they go in the plan, from a moment on. */
export const breakPlanItems = (planned: Omit<PlannedBreak, 'index' | 'count'>, items: PlaylistItem[], from: number): PlannedItem[] => {
  let at = from;
  return items.map((source, i) => {
    const item: PlaylistItem = { ...source };
    // On its time: the first one says so
    if (i === 0 && (planned.mode === 'soft' || planned.mode === 'hard')) Object.assign(item, { fixedTime: timeOfDay(planned.at), fixedMode: planned.mode });
    if (planned.end) item.fill = true;
    const length = item.duration ?? 0;
    const result: PlannedItem = { item, at, length, lineId: `break:${planned.ref.blockId}`, lineNumber: 0 };
    at += length * 1000;
    return result;
  });
};

/** Whether a commercial block belongs to the hour from start to until: a fill block on the hour belongs to the one before. */
const breakIn = (b: PlanBreak, start: number, until: number) =>
  (b.mode === 'fill' ? b.at > start && b.at <= until : b.at >= start && b.at < until);

/** Lines of each shuffle group in random order; restart and fill belong to the place. */
export const shuffleLines = (lines: FormatLine[], random: () => number): FormatLine[] => {
  const result = [...lines];
  for (const group of SHUFFLE_GROUPS) {
    const places = lines.flatMap((line, i) => (line.shuffle === group && !line.fill ? [i] : []));
    const order = shuffled(places, random);
    places.forEach((place, i) => {
      const line: FormatLine = { ...lines[order[i]] };
      delete line.restart;
      if (lines[place].restart) line.restart = true;
      result[place] = line;
    });
  }
  return result;
};

const pad = (value: number) => String(value).padStart(2, '0');
const timeOfDay = (at: number) => {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const itemOf = (entry: LibraryEntry): PlaylistItem => ({
  id: newId('trk'),
  title: entry.title,
  ...(entry.artist ? { artist: entry.artist } : {}),
  path: entry.path,
  ...(entry.duration ? { duration: entry.duration } : {}),
  ...(entry.album ? { album: entry.album } : {}),
  ...(entry.year ? { year: entry.year } : {}),
  ...(entry.genre ? { genre: entry.genre } : {}),
  ...(entry.bpm ? { bpm: entry.bpm } : {}),
});

/** Plans an hour, with a pause after every line (so a whole day can be planned while on air). */
export function* planSteps({ format, start, until, rows, uses, settings, lengthOf, fixed, breaks = [], random = Math.random }: PlanInput): Generator<void, HourPlan> {
  const target = until;
  // Commercial blocks: by a line of the format when it has one for the block, else on their time
  const lined = new Set(format.lines.flatMap(line => (line.type === 'break' ? [line.blockId] : [])));
  const own = breaks.filter(b => breakIn(b, start, until)).sort((a, b) => a.at - b.at);
  const atEnd = own.filter(b => !lined.has(b.ref.blockId) && b.mode === 'fill' && b.at >= target);
  const timed = own.filter(b => !lined.has(b.ref.blockId) && !atEnd.includes(b));
  const byLine = own.filter(b => lined.has(b.ref.blockId));
  const plannedBreaks: PlannedBreak[] = [];
  const dueOf = (b: PlanBreak) => (b.mode === 'fill' ? b.at - breakSeconds(b.items) * 1000 : b.at);
  const index = new UseIndex(uses);
  const byPath = new Map(rows.map(row => [row.entry.path, row]));
  const numbers = new Map(format.lines.map((line, i) => [line.id, i + 1]));
  const skipped = new Map<string, SkippedLine>();

  /** One line at a time: an item, or nothing. */
  const plan = (line: FormatLine, at: number): PlannedItem | null => {
    const lineNumber = numbers.get(line.id)!;
    const skip = (reason: SkippedLine['reason']) => {
      if (!skipped.has(line.id)) skipped.set(line.id, { lineId: line.id, lineNumber, at, reason });
      return null;
    };
    let item: PlaylistItem;
    let choice: PlannedItem['choice'];
    let own: number | undefined;
    if (line.type === 'break') return null;
    if (line.type === 'criteria') {
      const found = chooseTrack(rows, line.marks, at, index, settings, random);
      if (!found) return skip('none');
      item = itemOf(found.row.entry);
      choice = { count: found.count, alternative: found.alternative, relaxed: found.relaxed };
    } else if (line.type === 'track') {
      const row = byPath.get(line.path);
      if (!line.path) return skip('missing');
      // Its own hours and season are there to leave it out at times: nothing to report
      if (row && (!inWeekHours(row, at) || !inSeason(row, at))) return null;
      item = row ? itemOf(row.entry) : { id: newId('trk'), title: line.title, ...(line.artist ? { artist: line.artist } : {}), path: line.path };
      own = line.duration;
    } else {
      if (!isStreamUrl(line.url) || !line.duration) return skip('missing');
      item = { id: newId('trk'), title: line.title || line.url, kind: 'stream', streamUrl: line.url.trim(), duration: line.duration };
    }
    const length = own ?? lengthOf(item);
    if (length === undefined || !(length > 0)) return skip('missing');
    if (line.link) item.linkNext = true;
    index.add({ at, path: item.path, artist: item.artist, title: item.title });
    return { item, at, length, lineId: line.id, lineNumber, choice };
  };

  const lines = shuffleLines(format.lines, random);
  // The fill lines at the end: chosen first, as they decide where the rest has to end
  let last = lines.length;
  while (last > 0 && lines[last - 1].fill) last--;
  const body = lines.slice(0, last);
  const fill: PlannedItem[] = [];
  // Fill blocks at the end come last: the fill lines end where they start
  let fillStart = target - atEnd.reduce((sum, b) => sum + breakSeconds(b.items), 0) * 1000;
  for (const line of lines.slice(last).reverse()) {
    const planned = plan(line, fillStart);
    yield;
    if (!planned) continue;
    fillStart -= planned.length * 1000;
    planned.at = fillStart;
    planned.item.fill = true;
    fill.unshift(planned);
  }

  const items: PlannedItem[] = [];
  let at = start + format.reserve * 1000;
  /** Puts a commercial block in at a moment; also an empty one, so what is booked later still finds its place. */
  const putBreak = (b: PlanBreak, from: number, end?: true) => {
    const planned = { ref: b.ref, name: b.name, mode: b.mode, at: b.at, ...(end ? { end } : {}) };
    plannedBreaks.push({ ...planned, index: items.length, count: b.items.length });
    const added = breakPlanItems(planned, b.items, from);
    items.push(...added);
    return from + breakSeconds(b.items) * 1000;
  };
  const restart = Math.max(0, body.findIndex(line => line.restart));
  let i = 0;
  let added = false;
  while (body.length && at < fillStart && items.length < MAX_ITEMS) {
    while (timed.length && at >= dueOf(timed[0])) at = putBreak(timed.shift()!, at);
    if (i >= body.length) {
      // A whole round without a single track: there is nothing left
      if (!added) break;
      added = false;
      i = restart;
    }
    const line = body[i++];
    if (line.type === 'break') {
      const index = byLine.findIndex(b => b.ref.blockId === line.blockId);
      if (index >= 0) at = putBreak(byLine.splice(index, 1)[0], at);
      continue;
    }
    const planned = plan(line, at);
    yield;
    if (!planned) continue;
    // A block due while this item plays: before it, when that is nearer its time
    const next = timed[0];
    if (next) {
      const due = dueOf(next);
      const end = at + planned.length * 1000;
      if (due < end && due - at < end - due) {
        at = putBreak(timed.shift()!, at);
        planned.at = at;
      }
    }
    added = true;
    items.push(planned);
    at += planned.length * 1000;
  }
  // Blocks the hour did not get to
  for (const b of [...timed, ...byLine].sort((a, b) => a.at - b.at)) at = putBreak(b, at);
  // A block plays as a whole, behind what comes before it
  for (const planned of fill) {
    planned.at = Math.max(planned.at, at);
    items.push(planned);
    at = planned.at + planned.length * 1000;
  }
  for (const b of atEnd) at = putBreak(b, Math.max(at, b.at - breakSeconds(b.items) * 1000), true);
  if (fixed && items.length) Object.assign(items[0].item, { fixedTime: timeOfDay(start), fixedMode: fixed });
  return { items, skipped: [...skipped.values()].sort((a, b) => a.lineNumber - b.lineNumber), breaks: plannedBreaks, end: at, target };
}

export const planHour = (input: PlanInput): HourPlan => {
  const steps = planSteps(input);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

// ---------- planning a day ----------

/** "2026-12-03". */
export const dateKey = (at: number | Date) => {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** Midnight of a "2026-12-03", some days later; null when it is not a date. */
export const dayStart = (key: string, days = 0): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (dateKey(date) !== key) return null;
  date.setDate(date.getDate() + days);
  return date.getTime();
};

/** The day format for a date: that of its weekday. */
export const dayFormatOf = (planner: Pick<PlannerData, 'days' | 'weekdays'>, key: string): DayFormat | null => {
  const start = dayStart(key);
  if (start === null) return null;
  const id = planner.weekdays[(new Date(start).getDay() + 6) % 7];
  return planner.days.find(day => day.id === id) ?? null;
};

export interface PlannedBlock {
  /** When it starts and when the next one does, ms since epoch. */
  start: number;
  until: number;
  mode: BlockMode;
  formatId: string;
  formatName: string;
  items: PlannedItem[];
  skipped: SkippedLine[];
  /** Where the commercial blocks are. */
  breaks?: PlannedBreak[];
}

export interface DayPlan {
  version: 1;
  date: string;
  dayName: string;
  plannedAt: number;
  blocks: PlannedBlock[];
}

/** The blocks of a date, in order of time. An entry at the same time as another one replaces it. */
export const blocksOf = (day: DayFormat, key: string): Array<{ start: number; until: number; mode: BlockMode; formatId: string }> => {
  const midnight = dayStart(key);
  const end = dayStart(key, 1);
  if (midnight === null || end === null) return [];
  const byStart = new Map<number, DayEntry>();
  for (const entry of day.entries) {
    const seconds = parseTimeOfDay(entry.time);
    if (seconds === null) continue;
    // By the clock, also on a day the clock changes
    byStart.set(new Date(midnight).setHours(0, 0, seconds, 0), entry);
  }
  const starts = [...byStart.keys()].sort((a, b) => a - b);
  return starts.map((start, i) => ({ start, until: starts[i + 1] ?? end, mode: byStart.get(start)!.mode, formatId: byStart.get(start)!.formatId }));
};

export interface DayInput {
  date: string;
  day: DayFormat;
  formats: HourFormat[];
  rows: Row[];
  uses: Use[];
  settings: PlannerSettings;
  lengthOf: PlanInput['lengthOf'];
  /** Blocks that stay as they were (already in the playlist, or passed). */
  keep?: PlannedBlock[];
  /** Only plans blocks that start after this. */
  after?: number;
  /** The commercial blocks of the date. */
  breaks?: PlanBreak[];
  now: number;
  random?: () => number;
}

/** Plans a day block by block; what is planned counts for the blocks after it. */
export function* planDaySteps({ date, day, formats, rows, uses, settings, lengthOf, keep = [], after = -Infinity, breaks, now, random }: DayInput): Generator<void, DayPlan> {
  const blocks = keep.filter(block => block.start <= after);
  const known = [...uses, ...blocks.flatMap(usesOfBlock)];
  let end = blocks.at(-1)?.items.at(-1) ? endOf(blocks.at(-1)!) : null;
  for (const entry of blocksOf(day, date)) {
    if (entry.start <= after) continue;
    const format = formats.find(f => f.id === entry.formatId);
    if (!format) {
      blocks.push({ ...entry, formatName: '', items: [], skipped: [] });
      continue;
    }
    // A sliding block goes on where the one before ends
    const start = entry.mode === 'slide' && end !== null ? end : entry.start;
    const steps = planSteps({
      format, start, until: entry.until, rows, uses: known, settings, lengthOf, random, fixed: entry.mode === 'slide' ? undefined : entry.mode,
      // Those of the block's own time: a sliding block may start a little late
      breaks: breaks?.filter(b => breakIn(b, entry.start, entry.until)).map(b => (start > entry.start && b.at < start ? { ...b, at: start } : b)),
    });
    let step = steps.next();
    while (!step.done) {
      yield;
      step = steps.next();
    }
    const { items, skipped, breaks: placed } = step.value;
    const block: PlannedBlock = { ...entry, formatName: format.name, items, skipped, ...(placed.length ? { breaks: placed } : {}) };
    blocks.push(block);
    known.push(...usesOfBlock(block));
    end = step.value.end;
  }
  return { version: 1, date, dayName: day.name, plannedAt: now, blocks };
}

const endOf = (block: PlannedBlock) => {
  const last = block.items.at(-1);
  return last ? last.at + last.length * 1000 : block.start;
};

/** What a block plays, for the rules on tracks and artists: commercials do not count. */
export const usesOfBlock = (block: PlannedBlock): Use[] =>
  block.items.filter(({ item }) => !item.ad).map(({ at, item }) => ({ at, path: item.path, artist: item.artist, title: item.title }));

/** Seconds a block ends too early (0: it is full). A block without a format is wholly empty. */
export const shortOf = (block: PlannedBlock) => Math.max(0, Math.round((block.until - endOf(block)) / 1000));

const time = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A stored day plan; null when it is not one. Its items get new ids. */
export const dayPlanFrom = (raw: unknown): DayPlan | null => {
  if (!isObject(raw) || typeof raw.date !== 'string' || dayStart(raw.date) === null || !Array.isArray(raw.blocks)) return null;
  const blocks = raw.blocks.filter(isObject).flatMap((block): PlannedBlock[] => {
    const start = time(block.start);
    const until = time(block.until);
    if (start === null || until === null || until <= start) return [];
    const items = (Array.isArray(block.items) ? block.items : []).filter(isObject).flatMap((planned): PlannedItem[] => {
      const [item] = fromSavedItems([planned.item]);
      const at = time(planned.at);
      const length = time(planned.length);
      if (!item || at === null || length === null || length <= 0) return [];
      const choice = isObject(planned.choice) ? planned.choice : null;
      return [{
        item, at, length,
        lineId: text(planned.lineId, MAX_NAME),
        lineNumber: number(planned.lineNumber, MAX_LINES),
        ...(choice ? { choice: {
          count: number(choice.count, 1e9),
          alternative: choice.alternative === true,
          relaxed: (Array.isArray(choice.relaxed) ? choice.relaxed : []).filter((id): id is RuleId => RULE_IDS.includes(id as RuleId)),
        } } : {}),
      }];
    });
    const skipped = (Array.isArray(block.skipped) ? block.skipped : []).filter(isObject).flatMap((line): SkippedLine[] => {
      const at = time(line.at);
      return at === null ? [] : [{ lineId: text(line.lineId, MAX_NAME), lineNumber: number(line.lineNumber, MAX_LINES), at, reason: line.reason === 'missing' ? 'missing' : 'none' }];
    });
    const breaks = (Array.isArray(block.breaks) ? block.breaks : []).filter(isObject).flatMap((raw): PlannedBreak[] => {
      const ref = isObject(raw.ref) ? raw.ref : {};
      const at = time(raw.at);
      const index = number(raw.index, items.length, -1);
      const count = number(raw.count, items.length, -1);
      if (at === null || index < 0 || count < 0 || index + count > items.length || typeof ref.date !== 'string' || dayStart(ref.date) === null) return [];
      const hour = number(ref.hour, 23, -1);
      const blockId = text(ref.blockId, MAX_NAME);
      if (hour < 0 || !blockId) return [];
      const mode = (['slide', 'soft', 'hard', 'fill'] as const).find(m => m === raw.mode) ?? 'slide';
      return [{ ref: { date: ref.date, blockId, hour }, name: text(raw.name, 120), mode, at, index, count, ...(raw.end === true ? { end: true as const } : {}) }];
    });
    return [{
      start, until, items, skipped,
      ...(breaks.length ? { breaks } : {}),
      mode: BLOCK_MODES.includes(block.mode as BlockMode) ? block.mode as BlockMode : 'slide',
      formatId: text(block.formatId, MAX_NAME),
      formatName: text(block.formatName, MAX_NAME),
    }];
  });
  return { version: 1, date: raw.date, dayName: text(raw.dayName, MAX_NAME), plannedAt: time(raw.plannedAt) ?? 0, blocks: blocks.sort((a, b) => a.start - b.start) };
};

/**
 * A block with its commercial blocks filled with what is booked now (fresh: the items of a
 * commercial block, or undefined to keep what was planned). What comes after moves along.
 */
export const withBreaks = (block: PlannedBlock, fresh: (planned: PlannedBreak) => PlaylistItem[] | undefined): PlannedBlock => {
  if (!block.breaks?.length) return block;
  const items: PlannedItem[] = [];
  const breaks: PlannedBreak[] = [];
  let shift = 0;
  let cursor = 0;
  const copyUntil = (index: number) => {
    for (; cursor < index; cursor++) items.push({ ...block.items[cursor], at: block.items[cursor].at + shift });
  };
  for (const planned of [...block.breaks].sort((a, b) => a.index - b.index)) {
    copyUntil(planned.index);
    const old = block.items.slice(planned.index, planned.index + planned.count);
    const before = items.at(-1);
    const from = old[0]?.at ?? (before ? before.at + before.length * 1000 - shift : block.items[planned.index]?.at ?? block.start);
    const next = fresh(planned);
    const placed = next ? breakPlanItems(planned, next, from + shift) : old.map(p => ({ ...p, at: p.at + shift }));
    breaks.push({ ...planned, index: items.length, count: placed.length });
    items.push(...placed);
    if (next) shift += (breakSeconds(next) - old.reduce((sum, p) => sum + p.length, 0)) * 1000;
    cursor = planned.index + planned.count;
  }
  copyUntil(block.items.length);
  return { ...block, items, breaks };
};

/** What of a block is left to play from a moment on: whole, or from the item due then. */
export const itemsFrom = (block: PlannedBlock, now: number): PlaylistItem[] => {
  if (now < block.start) return block.items.map(planned => planned.item);
  return block.items.filter(planned => planned.at + planned.length * 1000 > now).map(({ item }) => {
    const rest = { ...item };
    // Its time has passed
    delete rest.fixedTime;
    delete rest.fixedMode;
    return rest;
  });
};
