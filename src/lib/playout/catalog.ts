/**
 * The music database: labels, planning data and corrected names that belong to the tracks
 * in the library. Kept apart from the audio files, which are never changed. Everything here
 * is pure, so it can be tested without the desktop app.
 */

/** Label columns every track can be filed under. The names and labels are free; the columns are fixed. */
export const COLUMN_IDS = ['kind', 'genre', 'audience', 'rotation', 'decade', 'language', 'tempo', 'lineup'] as const;
export type ColumnId = typeof COLUMN_IDS[number];
export const isColumnId = (value: unknown): value is ColumnId => COLUMN_IDS.includes(value as ColumnId);

/** Columns of which a track has one label at most. */
export const SINGLE_COLUMNS: ReadonlySet<ColumnId> = new Set(['language', 'tempo', 'lineup']);

export const LABEL_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type LabelColor = typeof LABEL_COLORS[number];
const HUES: Record<LabelColor, number> = { red: 25, orange: 55, yellow: 95, green: 150, teal: 195, blue: 250, purple: 300, pink: 350 };
/** Text colour of a label; its lightness follows the light or dark scheme (see index.css). */
export const labelColor = (color: LabelColor | undefined) => (color ? `oklch(var(--label-lightness) 0.13 ${HUES[color]})` : undefined);

export interface Label {
  id: string;
  name: string;
  /** Only used in the kind column: the colour of the track in the lists. */
  color?: LabelColor;
}

export interface LabelColumn {
  id: ColumnId;
  name: string;
  labels: Label[];
}

export const MAX_LABELS = 40;
export const MAX_NAME = 60;

/** Which hours of the week: per day (Monday first) 24 bits, bit 0 is 0:00-1:00. */
export type WeekHours = number[];
const ALL_HOURS = 0xffffff;
export const fullWeek = (): WeekHours => Array(7).fill(ALL_HOURS);
export const hourOn = (week: WeekHours, day: number, hour: number) => ((week[day] >> hour) & 1) === 1;
export const setHours = (week: WeekHours, cells: Array<[day: number, hour: number]>, on: boolean): WeekHours => {
  const next = [...week];
  for (const [day, hour] of cells) next[day] = on ? next[day] | (1 << hour) : next[day] & ~(1 << hour);
  return next;
};

/** Names that replace what the file's tags say. */
export interface TrackNames {
  title?: string;
  artist?: string;
  album?: string;
  year?: number;
}

export interface TrackMeta {
  labels?: Partial<Record<ColumnId, string[]>>;
  /** Hours before the planner may use the track again. */
  separation?: number;
  /** False: the planner never uses it. */
  planner?: false;
  week?: WeekHours;
  /** Only in this part of the year ("MM-DD", both included; may run past New Year). */
  season?: { from: string; to: string };
  names?: TrackNames;
  /** The file as it was when last edited, to find it again after it was moved. */
  file?: { size: number; duration: number | null };
}

export interface ArtistMeta {
  /** Hours before the planner may use the artist again. */
  separation?: number;
}

/** The longest separation, in hours. */
export const MAX_HOURS = 24 * 365;

export interface Preset {
  id: string;
  name: string;
  filter: CatalogFilter;
  columns: string[] | null;
  groups: string[];
  sort: { key: string; asc: boolean };
}

export interface Catalog {
  version: 1;
  columns: LabelColumn[];
  /** By file path. */
  tracks: Record<string, TrackMeta>;
  /** By artistKey(). */
  artists: Record<string, ArtistMeta>;
  presets: Preset[];
}

// ---------- names ----------

/** For comparing names: without case, accents, punctuation and a leading article. */
export const nameKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|de|het) (?=.)/, '');

export const artistKey = nameKey;

// ---------- defaults ----------

type LabelSeed = [id: string, nl: string, en: string, color?: LabelColor];

const SEEDS: Record<ColumnId, { nl: string; en: string; labels: LabelSeed[] }> = {
  kind: {
    nl: 'Soort', en: 'Kind',
    labels: [
      ['tip', 'Tip', 'Tip', 'blue'], ['hit', 'Hit', 'Hit', 'blue'], ['current', 'Current', 'Current', 'blue'], ['recurrent', 'Recurrent', 'Recurrent', 'blue'],
      ['golden', 'Golden Oldie', 'Golden oldie', 'teal'], ['oldie', 'Oldie', 'Oldie', 'teal'], ['antique', 'Antiek', 'Vintage', 'teal'],
      ['ad', 'Reclame', 'Commercial', 'yellow'], ['promo', 'Promo', 'Promo', 'green'], ['jingle', 'Jingle', 'Jingle', 'green'],
      ['leader', 'Pingel / Leader', 'Sweeper / Leader', 'pink'], ['bed', 'FX / Bedje', 'FX / Bed', 'green'], ['newstune', 'Nieuwstune', 'News theme', 'red'],
      ['time', 'Tijdsein', 'Time signal', 'red'], ['info', 'Info', 'Info', 'orange'], ['effect', 'Effect', 'Effect', 'red'], ['news', 'Nieuws', 'News', 'orange'],
    ],
  },
  genre: {
    nl: 'Genre', en: 'Genre',
    labels: [
      ['pop', 'Pop', 'Pop'], ['dance', 'Dance', 'Dance'], ['rock', 'Rock', 'Rock'], ['hardrock', 'Hard Rock', 'Hard Rock'], ['house', 'House', 'House'],
      ['classical', 'Klassiek', 'Classical'], ['danceclassic', 'Dance Classic', 'Dance Classic'], ['rnb', 'Rhythm & Blues', 'Rhythm & Blues'], ['reggae', 'Reggae', 'Reggae'],
      ['lovesong', 'Love Song', 'Love Song'], ['softclassic', 'Soft Classic', 'Soft Classic'], ['dutchsong', 'Levenslied', 'Dutch folk song'], ['country', 'Country', 'Country'],
      ['christmas', 'Kerst', 'Christmas'], ['carnival', 'Carnaval', 'Carnival'], ['easy', 'Soft / Easy', 'Soft / Easy'], ['rocknroll', "Rock 'n Roll", "Rock 'n Roll"],
      ['latin', 'Zuid-Amerikaans', 'Latin'], ['soul', 'Soul', 'Soul'], ['football', 'Voetbal', 'Football'], ['softpop', 'Soft pop', 'Soft pop'], ['funk', 'Funk', 'Funk'],
      ['jazzfunk', 'Jazz Funk', 'Jazz Funk'], ['hiphop', 'Hip Hop / Rap', 'Hip Hop / Rap'], ['trance', 'Trance', 'Trance'],
    ],
  },
  audience: {
    nl: 'Doelgroep', en: 'Audience',
    labels: [['a15', '15-25', '15-25'], ['a25', '25-30', '25-30'], ['a31', '31-40', '31-40'], ['a41', '41-55', '41-55'], ['a56', '56-99', '56-99']],
  },
  rotation: {
    nl: 'Rotatie', en: 'Rotation',
    labels: [['opener', 'Uuropener', 'Hour opener'], ['ra', 'A-rotatie', 'A rotation'], ['rb', 'B-rotatie', 'B rotation'], ['rc', 'C-rotatie', 'C rotation'], ['rd', 'D-rotatie', 'D rotation']],
  },
  decade: {
    nl: 'Decennium', en: 'Decade',
    labels: [
      ['pre1950', 'tot 1950', 'before 1950'],
      ...[1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((year): LabelSeed => {
        const name = `${String(year % 100).padStart(2, '0')}'s`;
        return [`y${year}`, name, name];
      }),
    ],
  },
  language: {
    nl: 'Taal', en: 'Language',
    labels: [['nl', 'Nederlands', 'Dutch'], ['en', 'Engels', 'English'], ['de', 'Duits', 'German'], ['fr', 'Frans', 'French'], ['romance', 'Romaans', 'Romance'], ['instrumental', 'Instrumentaal', 'Instrumental']],
  },
  tempo: {
    nl: 'Tempo', en: 'Tempo',
    labels: [['t1', 'Zeer slow', 'Very slow'], ['t2', 'Slow', 'Slow'], ['t3', 'Medium', 'Medium'], ['t4', 'Uptempo', 'Uptempo'], ['t5', 'Fast', 'Fast']],
  },
  lineup: {
    nl: 'Samenstelling', en: 'Line-up',
    labels: [['man', 'Man solo', 'Male solo'], ['woman', 'Vrouw solo', 'Female solo'], ['duo', 'Duo', 'Duo'], ['men', 'Mannengroep', 'Male group'], ['women', 'Vrouwengroep', 'Female group'], ['mixed', 'Gemengde groep', 'Mixed group']],
  },
};

export const defaultColumns = (language: 'nl' | 'en'): LabelColumn[] =>
  COLUMN_IDS.map(id => ({
    id,
    name: SEEDS[id][language],
    labels: SEEDS[id].labels.map(([labelId, nl, en, color]) => ({ id: labelId, name: language === 'nl' ? nl : en, ...(color ? { color } : {}) })),
  }));

export const emptyCatalog = (language: 'nl' | 'en'): Catalog => ({ version: 1, columns: defaultColumns(language), tracks: {}, artists: {}, presets: [] });

// ---------- reading stored data ----------

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const cleanText = (value: unknown, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const hours = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(MAX_HOURS, Math.round(value)) : undefined;
const year = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 10_000 ? value : undefined);

/** "MM-DD" of an existing day (29 February included). */
export const isMonthDay = (value: unknown): value is string => {
  const match = typeof value === 'string' ? /^(\d{2})-(\d{2})$/.exec(value) : null;
  if (!match) return false;
  const [month, day] = [Number(match[1]), Number(match[2])];
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(2024, month, 0).getDate();
};

const weekFrom = (value: unknown): WeekHours | undefined => {
  if (!Array.isArray(value) || value.length !== 7 || !value.every(v => Number.isInteger(v))) return undefined;
  const week = value.map(v => (v as number) & ALL_HOURS);
  return week.every(v => v === ALL_HOURS) ? undefined : week;
};

/** A track's data with everything that says nothing left out; null when nothing is left. */
export const cleanMeta = (raw: unknown): TrackMeta | null => {
  if (!isObject(raw)) return null;
  const meta: TrackMeta = {};
  if (isObject(raw.labels)) {
    const labels: TrackMeta['labels'] = {};
    for (const id of COLUMN_IDS) {
      const value = raw.labels[id];
      if (!Array.isArray(value)) continue;
      const list = [...new Set(value.filter((v): v is string => typeof v === 'string' && !!v))].slice(0, SINGLE_COLUMNS.has(id) ? 1 : MAX_LABELS);
      if (list.length) labels[id] = list;
    }
    if (Object.keys(labels).length) meta.labels = labels;
  }
  const separation = hours(raw.separation);
  if (separation !== undefined) meta.separation = separation;
  if (raw.planner === false) meta.planner = false;
  const week = weekFrom(raw.week);
  if (week) meta.week = week;
  if (isObject(raw.season) && isMonthDay(raw.season.from) && isMonthDay(raw.season.to)) meta.season = { from: raw.season.from, to: raw.season.to };
  if (isObject(raw.names)) {
    const names: TrackNames = {};
    for (const key of ['title', 'artist', 'album'] as const) {
      const value = cleanText(raw.names[key]);
      if (value) names[key] = value;
    }
    const y = year(raw.names.year);
    if (y) names.year = y;
    if (Object.keys(names).length) meta.names = names;
  }
  if (!Object.keys(meta).length) return null;
  if (isObject(raw.file) && typeof raw.file.size === 'number') {
    meta.file = { size: raw.file.size, duration: typeof raw.file.duration === 'number' ? raw.file.duration : null };
  }
  return meta;
};

const columnsFrom = (raw: unknown, language: 'nl' | 'en'): LabelColumn[] => {
  const stored = new Map((Array.isArray(raw) ? raw : []).filter(isObject).map(column => [column.id, column]));
  return defaultColumns(language).map(fallback => {
    const column = stored.get(fallback.id);
    if (!column) return fallback;
    const seen = new Set<string>();
    const labels = (Array.isArray(column.labels) ? column.labels : []).filter(isObject).flatMap((label): Label[] => {
      const id = cleanText(label.id, MAX_NAME);
      const name = cleanText(label.name, MAX_NAME);
      if (!id || !name || seen.has(id)) return [];
      seen.add(id);
      return [{ id, name, ...(LABEL_COLORS.includes(label.color as LabelColor) ? { color: label.color as LabelColor } : {}) }];
    });
    return { id: fallback.id, name: cleanText(column.name, MAX_NAME) || fallback.name, labels: labels.slice(0, MAX_LABELS) };
  });
};

const presetsFrom = (raw: unknown): Preset[] =>
  (Array.isArray(raw) ? raw : []).filter(isObject).flatMap((preset): Preset[] => {
    const name = cleanText(preset.name, MAX_NAME);
    const id = cleanText(preset.id, MAX_NAME);
    if (!name || !id) return [];
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
    const sort = isObject(preset.sort) ? preset.sort : {};
    return [{
      id,
      name,
      filter: filterFrom(preset.filter),
      columns: Array.isArray(preset.columns) ? strings(preset.columns) : null,
      groups: strings(preset.groups).slice(0, MAX_GROUPS),
      sort: { key: typeof sort.key === 'string' ? sort.key : 'artist', asc: sort.asc !== false },
    }];
  });

/** The stored catalog; anything malformed is left out. */
export const catalogFrom = (raw: unknown, language: 'nl' | 'en'): Catalog => {
  const stored = isObject(raw) ? raw : {};
  const tracks: Catalog['tracks'] = {};
  for (const [path, value] of Object.entries(isObject(stored.tracks) ? stored.tracks : {})) {
    const meta = cleanMeta(value);
    if (meta) tracks[path] = meta;
  }
  const artists: Catalog['artists'] = {};
  for (const [key, value] of Object.entries(isObject(stored.artists) ? stored.artists : {})) {
    const separation = isObject(value) ? hours(value.separation) : undefined;
    if (separation !== undefined) artists[key] = { separation };
  }
  return { version: 1, columns: columnsFrom(stored.columns, language), tracks, artists, presets: presetsFrom(stored.presets) };
};

// ---------- tracks with their data ----------

export interface PlayStats {
  /** Last time on air, ms since epoch. */
  last: number;
  count: number;
}

/** A library entry as the database shows it. */
export interface Row {
  /** With corrected names. */
  entry: LibraryEntry;
  meta: TrackMeta | undefined;
  artistSeparation: number | undefined;
  played: PlayStats | undefined;
}

/** The entry with the corrected names from the database. */
export const applyNames = (entry: LibraryEntry, meta: TrackMeta | undefined): LibraryEntry => (meta?.names ? { ...entry, ...meta.names } : entry);

export const buildRows = (entries: LibraryEntry[], catalog: Pick<Catalog, 'tracks' | 'artists'>, stats: Record<string, PlayStats>): Row[] =>
  entries.map(raw => {
    const meta = catalog.tracks[raw.path];
    const entry = applyNames(raw, meta);
    return { entry, meta, artistSeparation: entry.artist ? catalog.artists[artistKey(entry.artist)]?.separation : undefined, played: stats[raw.path] };
  });

export const labelsOf = (meta: TrackMeta | undefined, column: ColumnId): string[] => meta?.labels?.[column] ?? [];

/** A track's labels that (still) exist, in column order. */
export const namedLabels = (meta: TrackMeta | undefined, column: LabelColumn): Label[] => {
  const ids = labelsOf(meta, column.id);
  return ids.length ? column.labels.filter(label => ids.includes(label.id)) : [];
};

/** The colour of a track in the lists: that of its first coloured kind. */
export const trackColor = (meta: TrackMeta | undefined, columns: LabelColumn[]) => {
  const kind = columns.find(column => column.id === 'kind');
  return kind ? labelColor(namedLabels(meta, kind).find(label => label.color)?.color) : undefined;
};

// ---------- filter ----------

/** In a label filter: tracks without a label in that column. */
export const UNKNOWN = '?';

export interface CatalogFilter {
  query: string;
  title: string;
  artist: string;
  /** Per column the labels (or UNKNOWN) of which a track must have one. */
  labels: Partial<Record<ColumnId, string[]>>;
  planner: 'any' | 'yes' | 'no';
  separation: { op: 'any' | 'none' | 'gte' | 'lte' | 'between'; a: number; b: number };
  /** On air: never, not in the last / within the last `days`, or between two days ("YYYY-MM-DD"). */
  played: { mode: 'any' | 'never' | 'notSince' | 'since' | 'between'; days: number; from: string; to: string };
  year: { from: number | null; to: number | null };
  show: 'all' | 'duplicates' | 'separation' | 'unlabelled';
}

export const emptyFilter = (): CatalogFilter => ({
  query: '',
  title: '',
  artist: '',
  labels: {},
  planner: 'any',
  separation: { op: 'any', a: 0, b: 0 },
  played: { mode: 'any', days: 30, from: '', to: '' },
  year: { from: null, to: null },
  show: 'all',
});

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);

export const filterFrom = (raw: unknown): CatalogFilter => {
  const d = emptyFilter();
  if (!isObject(raw)) return d;
  const part = (key: string) => (isObject(raw[key]) ? (raw[key] as Record<string, unknown>) : {});
  const number = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
  const day = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '');
  const labels: CatalogFilter['labels'] = {};
  for (const id of COLUMN_IDS) {
    const list = part('labels')[id];
    const ids = Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : [];
    if (ids.length) labels[id] = ids;
  }
  return {
    query: cleanText(raw.query),
    title: cleanText(raw.title),
    artist: cleanText(raw.artist),
    labels,
    planner: oneOf(raw.planner, ['any', 'yes', 'no'], d.planner),
    separation: {
      op: oneOf(part('separation').op, ['any', 'none', 'gte', 'lte', 'between'], d.separation.op),
      a: number(part('separation').a, 0),
      b: number(part('separation').b, 0),
    },
    played: {
      mode: oneOf(part('played').mode, ['any', 'never', 'notSince', 'since', 'between'], d.played.mode),
      days: number(part('played').days, d.played.days),
      from: day(part('played').from),
      to: day(part('played').to),
    },
    year: { from: year(part('year').from) ?? null, to: year(part('year').to) ?? null },
    show: oneOf(raw.show, ['all', 'duplicates', 'separation', 'unlabelled'], d.show),
  };
};

/** True when the filter leaves nothing out (the search text not counted). */
export const isUnfiltered = (f: CatalogFilter) =>
  !f.title.trim() && !f.artist.trim() && !Object.values(f.labels).some(list => list?.length) && f.planner === 'any'
  && f.separation.op === 'any' && f.played.mode === 'any' && f.year.from === null && f.year.to === null && f.show === 'all';

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Tracks whose artist and title are in the library more than once. */
const duplicateKeys = (rows: Row[]) => {
  const counts = new Map<string, number>();
  for (const { entry } of rows) {
    if (!entry.title) continue;
    const key = duplicateKey(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};
const duplicateKey = (entry: LibraryEntry) => `${nameKey(entry.artist)}\n${nameKey(entry.title) || entry.title}`;

const DAY_MS = 24 * 3600 * 1000;
const dayStart = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
/** The start of the day after. Not plus 24 hours: the clock may change that day. */
const dayEnd = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + 1).getTime();
};

const playedMatches = ({ mode, days, from, to }: CatalogFilter['played'], stats: PlayStats | undefined, now: number) => {
  switch (mode) {
    case 'never': return !stats;
    case 'notSince': return !stats || stats.last < now - days * DAY_MS;
    case 'since': return !!stats && stats.last >= now - days * DAY_MS;
    case 'between': return !!stats && (!from || stats.last >= dayStart(from)) && (!to || stats.last < dayEnd(to));
    default: return true;
  }
};

const separationMatches = ({ op, a, b }: CatalogFilter['separation'], value: number | undefined) => {
  switch (op) {
    case 'none': return value === undefined;
    case 'gte': return value !== undefined && value >= a;
    case 'lte': return value !== undefined && value <= a;
    case 'between': return value !== undefined && value >= Math.min(a, b) && value <= Math.max(a, b);
    default: return true;
  }
};

export interface FilterResult {
  rows: Row[];
  /** Per column, how many tracks each label (or UNKNOWN) would give with the rest of the filter. */
  counts: Record<ColumnId, Map<string, number>>;
}

/**
 * The rows that match. Labels within a column are alternatives, columns must all match.
 * A label's count follows the other columns, so it tells what ticking it would show.
 */
export const filterRows = (rows: Row[], filter: CatalogFilter, columns: LabelColumn[], now = Date.now()): FilterResult => {
  const words = wordsOf(filter.query);
  const title = filter.title.trim().toLowerCase();
  const artist = filter.artist.trim().toLowerCase();
  const duplicates = filter.show === 'duplicates' ? duplicateKeys(rows) : null;
  const counts = Object.fromEntries(COLUMN_IDS.map(id => [id, new Map<string, number>()])) as FilterResult['counts'];
  const known = columns.map(column => ({ column, ids: new Map(column.labels.map(label => [label.id, label.name])) }));

  const base = ({ entry, meta, artistSeparation, played }: Row) => {
    if (title && !entry.title.toLowerCase().includes(title)) return false;
    if (artist && !entry.artist.toLowerCase().includes(artist)) return false;
    if (filter.planner !== 'any' && (meta?.planner !== false) !== (filter.planner === 'yes')) return false;
    if (!separationMatches(filter.separation, meta?.separation)) return false;
    if (!playedMatches(filter.played, played, now)) return false;
    if (filter.year.from !== null && !(entry.year && entry.year >= filter.year.from)) return false;
    if (filter.year.to !== null && !(entry.year && entry.year <= filter.year.to)) return false;
    if (duplicates && (duplicates.get(duplicateKey(entry)) ?? 0) < 2) return false;
    if (filter.show === 'separation' && !(meta?.separation !== undefined && artistSeparation !== undefined && meta.separation < artistSeparation)) return false;
    if (filter.show === 'unlabelled' && meta?.labels) return false;
    if (words.length) {
      const names = known.flatMap(({ column, ids }) => labelsOf(meta, column.id).map(id => ids.get(id) ?? ''));
      const hay = `${entry.artist} ${entry.title} ${entry.album} ${entry.genre} ${entry.year ?? ''} ${names.join(' ')}`.toLowerCase();
      if (!words.every(word => hay.includes(word))) return false;
    }
    return true;
  };

  const result: Row[] = [];
  for (const row of rows) {
    if (!base(row)) continue;
    const own = known.map(({ column, ids }) => {
      const labels = labelsOf(row.meta, column.id).filter(id => ids.has(id));
      return { id: column.id, labels: labels.length ? labels : [UNKNOWN] };
    });
    const failing = own.filter(({ id, labels }) => filter.labels[id]?.length && !labels.some(label => filter.labels[id]!.includes(label)));
    if (!failing.length) result.push(row);
    if (failing.length > 1) continue;
    for (const { id, labels } of own) {
      if (failing.length && failing[0].id !== id) continue;
      for (const label of labels) counts[id].set(label, (counts[id].get(label) ?? 0) + 1);
    }
  }
  return { rows: result, counts };
};

/** Splits a text into parts that do and do not match the search words. */
export const highlight = (text: string, query: string): Array<{ text: string; hit: boolean }> => {
  const words = wordsOf(query);
  if (!words.length || !text) return [{ text, hit: false }];
  const pattern = new RegExp(`(${words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(pattern).flatMap((part, i) => (part ? [{ text: part, hit: i % 2 === 1 }] : []));
};

// ---------- fields, sorting, grouping ----------

/** Everything a column of the list can show. */
export const FIELD_IDS = [
  'artist', 'title', 'album', 'genreTag', 'year', 'bpm', 'duration', ...COLUMN_IDS,
  'separation', 'artistSeparation', 'planner', 'played', 'playCount', 'modified', 'file',
] as const;
export type FieldId = typeof FIELD_IDS[number];
export const isFieldId = (value: unknown): value is FieldId => FIELD_IDS.includes(value as FieldId);

export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** The value a row sorts on; null when it has none. */
export const fieldValue = (row: Row, field: FieldId, columns: LabelColumn[]): string | number | null => {
  const { entry, meta } = row;
  switch (field) {
    case 'artist': case 'title': case 'album': return entry[field] || null;
    case 'genreTag': return entry.genre || null;
    case 'year': case 'bpm': case 'duration': return entry[field] || null;
    case 'separation': return meta?.separation ?? null;
    case 'artistSeparation': return row.artistSeparation ?? null;
    case 'planner': return meta?.planner === false ? 1 : 0;
    case 'played': return row.played?.last ?? null;
    case 'playCount': return row.played?.count ?? null;
    case 'modified': return entry.mtimeMs || null;
    case 'file': return fileName(entry.path);
    default: {
      const column = columns.find(c => c.id === field);
      const labels = column ? namedLabels(meta, column) : [];
      // In the order the labels have in their column (Very slow … Fast), not by name
      return labels.length ? column!.labels.indexOf(labels[0]) : null;
    }
  }
};

const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
const compareValues = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b)));

/** Sorted on a field; rows without a value go last both ways, ties on artist and title. */
export const sortRows = (rows: Row[], sort: { key: FieldId; asc: boolean }, columns: LabelColumn[]): Row[] => {
  const dir = sort.asc ? 1 : -1;
  return rows
    .map(row => ({ row, value: fieldValue(row, sort.key, columns) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        if (a.value !== b.value) return a.value === null ? 1 : -1;
      } else {
        const c = compareValues(a.value, b.value);
        if (c) return c * dir;
      }
      return compareText(a.row.entry.artist, b.row.entry.artist) || compareText(a.row.entry.title, b.row.entry.title);
    })
    .map(({ row }) => row);
};

export const GROUP_FIELDS: readonly FieldId[] = ['artist', 'album', 'year', 'genreTag', ...COLUMN_IDS, 'planner'];
export const MAX_GROUPS = 3;

export type ListItem =
  | { type: 'row'; key: string; row: Row; depth: number }
  | { type: 'group'; key: string; field: FieldId; label: string; count: number; depth: number; open: boolean };

/** Group values of a row: one per label, or a single one; '' when it has none. */
const groupValues = (row: Row, field: FieldId, columns: LabelColumn[]): string[] => {
  if (isColumnId(field)) {
    const column = columns.find(c => c.id === field);
    const names = column ? namedLabels(row.meta, column).map(label => label.name) : [];
    return names.length ? names : [''];
  }
  return [String(fieldValue(row, field, columns) ?? '')];
};

/**
 * The list as it is drawn: the rows, or group headers with the rows of the open groups.
 * A track with several labels is in each of their groups.
 */
export const groupRows = (rows: Row[], groups: FieldId[], open: ReadonlySet<string>, columns: LabelColumn[], prefix = '', depth = 0): ListItem[] => {
  if (!groups.length) return rows.map(row => ({ type: 'row', key: `${prefix}|${row.entry.path}`, row, depth }));
  const [field, ...rest] = groups;
  const byValue = new Map<string, Row[]>();
  for (const row of rows) {
    for (const value of groupValues(row, field, columns)) {
      const list = byValue.get(value);
      if (list) list.push(row);
      else byValue.set(value, [row]);
    }
  }
  const order = isColumnId(field) ? columns.find(c => c.id === field)?.labels.map(label => label.name) ?? [] : null;
  const values = [...byValue.keys()].sort((a, b) => {
    if (!a || !b) return a === b ? 0 : a ? -1 : 1;
    return order ? order.indexOf(a) - order.indexOf(b) : compareText(a, b);
  });
  return values.flatMap((value): ListItem[] => {
    const key = `${prefix}/${field}=${value}`;
    const isOpen = open.has(key);
    const list = byValue.get(value)!;
    const header: ListItem = { type: 'group', key, field, label: value, count: list.length, depth, open: isOpen };
    return isOpen ? [header, ...groupRows(list, rest, open, columns, key, depth + 1)] : [header];
  });
};

// ---------- editing ----------

/** A change to one or more tracks; what is not in it stays as it is. */
export interface MetaChange {
  /** Labels to put on or take off, per column. */
  labels?: Partial<Record<ColumnId, Record<string, boolean>>>;
  /** null: no separation. */
  separation?: number | null;
  planner?: boolean;
  week?: WeekHours | null;
  season?: TrackMeta['season'] | null;
  /** Empty text or null: back to the file's tag. */
  names?: { title?: string; artist?: string; album?: string; year?: number | null };
}

export const applyChange = (meta: TrackMeta | undefined, change: MetaChange): TrackMeta | null => {
  const next: Record<string, unknown> = { ...meta };
  if (change.labels) {
    const labels: Record<string, string[]> = { ...meta?.labels };
    for (const [id, changes] of Object.entries(change.labels)) {
      const on = Object.keys(changes).filter(label => changes[label]);
      const kept = (labels[id] ?? []).filter(label => changes[label] === undefined);
      // One label per track there: a new one replaces the old one
      labels[id] = SINGLE_COLUMNS.has(id as ColumnId) && on.length ? on.slice(-1) : [...kept, ...on];
    }
    next.labels = labels;
  }
  if (change.separation !== undefined) next.separation = change.separation ?? undefined;
  if (change.planner !== undefined) next.planner = change.planner ? undefined : false;
  if (change.week !== undefined) next.week = change.week ?? undefined;
  if (change.season !== undefined) next.season = change.season ?? undefined;
  if (change.names) next.names = { ...meta?.names, ...change.names };
  return cleanMeta(next);
};

/** How many of the tracks have each label of a column. */
export const labelCounts = (metas: Array<TrackMeta | undefined>, column: ColumnId) => {
  const counts = new Map<string, number>();
  for (const meta of metas) for (const id of labelsOf(meta, column)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
};

// ---------- filling in from tags ----------

const compact = (text: string) => nameKey(text).replace(/ /g, '');

export const decadeOf = (value: number | null | undefined): string | null => {
  if (!value) return null;
  return value < 1950 ? 'pre1950' : `y${Math.floor(value / 10) * 10}`;
};

/**
 * Genre and decade labels from the file's tags, for tracks that have none in that column.
 * A genre only counts when a label has that name ("Pop/Rock" gives Pop and Rock).
 */
export const labelsFromTags = (rows: Row[], columns: LabelColumn[]): Map<string, MetaChange> => {
  const genres = new Map((columns.find(c => c.id === 'genre')?.labels ?? []).map(label => [compact(label.name), label.id]));
  const decades = new Set((columns.find(c => c.id === 'decade')?.labels ?? []).map(label => label.id));
  const changes = new Map<string, MetaChange>();
  for (const { entry, meta } of rows) {
    const labels: NonNullable<MetaChange['labels']> = {};
    if (!labelsOf(meta, 'genre').length && entry.genre) {
      const whole = genres.get(compact(entry.genre));
      const ids = whole ? [whole] : entry.genre.split(/[/;,|]/).flatMap(part => genres.get(compact(part)) ?? []);
      if (ids.length) labels.genre = Object.fromEntries(ids.map(id => [id, true]));
    }
    const decade = decadeOf(entry.year);
    if (!labelsOf(meta, 'decade').length && decade && decades.has(decade)) labels.decade = { [decade]: true };
    if (Object.keys(labels).length) changes.set(entry.path, { labels });
  }
  return changes;
};

// ---------- moved files ----------

const lengthMatches = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.5;

/**
 * Where the files went whose data is in the catalog but that are gone from disk: a track
 * without data, with the same file name and the same size or length. Only when there is
 * exactly one such track, and only one lost file that fits it.
 */
export const findMoved = (tracks: Catalog['tracks'], lost: string[], entries: LibraryEntry[]): Map<string, string> => {
  const free = new Map<string, LibraryEntry[]>();
  for (const entry of entries) {
    if (tracks[entry.path]) continue;
    const name = fileName(entry.path).toLowerCase();
    free.set(name, [...(free.get(name) ?? []), entry]);
  }
  const found = new Map<string, string>();
  const claimed = new Map<string, number>();
  for (const path of lost) {
    const file = tracks[path]?.file;
    if (!file) continue;
    const fits = (free.get(fileName(path).toLowerCase()) ?? []).filter(e => e.size === file.size || lengthMatches(e.duration, file.duration));
    if (fits.length !== 1) continue;
    found.set(path, fits[0].path);
    claimed.set(fits[0].path, (claimed.get(fits[0].path) ?? 0) + 1);
  }
  for (const [from, to] of found) if (claimed.get(to)! > 1) found.delete(from);
  return found;
};
