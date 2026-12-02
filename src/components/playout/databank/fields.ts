import type { MessageKey } from '@/i18n/i18n';
import { locale } from '@/i18n/i18n';
import { FieldId, LabelColumn, Row, fileName, isColumnId, namedLabels } from '@/lib/playout/catalog';
import { formatTime } from '@/lib/playout/model';

export interface FieldInfo {
  /** Its name; label columns carry their own. */
  label: MessageKey | null;
  width: string;
  /** Least width, px. */
  min: number;
  right?: boolean;
  /** While the columns are not chosen by hand: shown from this list width (px). */
  auto?: number;
}

const text = (label: MessageKey, min = 130, auto?: number): FieldInfo => ({ label, width: '1fr', min, auto });
const numeric = (label: MessageKey, min: number, auto?: number): FieldInfo => ({ label, width: `${min}px`, min, right: true, auto });
const labels: FieldInfo = { label: null, width: '0.8fr', min: 100 };

export const FIELDS: Record<FieldId, FieldInfo> = {
  artist: text('lib.col.artist', 110, 0),
  title: { label: 'lib.col.title', width: '1.3fr', min: 120, auto: 0 },
  album: text('lib.col.album', 130, 980),
  genreTag: text('db.field.genreTag', 100),
  year: numeric('lib.col.year', 52, 0),
  bpm: numeric('lib.col.bpm', 48, 1100),
  duration: numeric('lib.col.duration', 56, 0),
  kind: { ...labels, auto: 620 },
  genre: { ...labels, auto: 800 },
  audience: labels,
  rotation: labels,
  decade: { ...labels, min: 80 },
  language: labels,
  tempo: labels,
  lineup: labels,
  separation: numeric('db.field.separation', 84),
  artistSeparation: numeric('db.field.artistSeparation', 96),
  planner: { label: 'db.field.planner', width: '72px', min: 72 },
  played: { label: 'db.field.played', width: '128px', min: 128 },
  playCount: numeric('db.field.playCount', 64),
  modified: { label: 'db.field.modified', width: '92px', min: 92 },
  file: text('db.field.file', 180),
};

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export const fieldName = (field: FieldId, columns: LabelColumn[], t: Translate): string => {
  const { label } = FIELDS[field];
  return label ? t(label) : columns.find(column => column.id === field)?.name ?? field;
};

/** "1w 2d 5h" */
export const formatHours = (hours: number, t: Translate): string => {
  const parts: string[] = [];
  const weeks = Math.floor(hours / 168);
  const days = Math.floor((hours % 168) / 24);
  if (weeks) parts.push(t('db.unit.weeks', { count: weeks }));
  if (days) parts.push(t('db.unit.days', { count: days }));
  if (hours % 24 || !parts.length) parts.push(t('db.unit.hours', { count: hours % 24 }));
  return parts.join(' ');
};

export const formatDateTime = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

export const formatDate = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });

export const cellText = (row: Row, field: FieldId, columns: LabelColumn[], t: Translate): string => {
  const { entry, meta, played } = row;
  if (isColumnId(field)) {
    const column = columns.find(c => c.id === field);
    return column ? namedLabels(meta, column).map(label => label.name).join(', ') : '';
  }
  switch (field) {
    case 'genreTag': return entry.genre;
    case 'year': case 'bpm': return entry[field] ? String(entry[field]) : '';
    case 'duration': return formatTime(entry.duration ?? undefined);
    case 'separation': return meta?.separation === undefined ? '' : formatHours(meta.separation, t);
    case 'artistSeparation': return row.artistSeparation === undefined ? '' : formatHours(row.artistSeparation, t);
    case 'planner': return meta?.planner === false ? t('db.no') : t('db.yes');
    case 'played': return played ? formatDateTime(played.last) : '';
    case 'playCount': return played ? String(played.count) : '';
    case 'modified': return formatDate(entry.mtimeMs);
    case 'file': return fileName(entry.path);
    default: return entry[field];
  }
};
