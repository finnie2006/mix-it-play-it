import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Headphones, Square } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  ColumnId, LabelColumn, MAX_HOURS, MetaChange, Row, SINGLE_COLUMNS, artistKey, fullWeek, labelColor, labelCounts,
} from '@/lib/playout/catalog';
import { displayTitle, formatTime } from '@/lib/playout/model';
import type { PreviewSnapshot } from '@/services/playout/playoutService';
import { playoutService, trackFromEntry } from '@/services/playout/playoutService';
import { catalogService } from '@/services/playout/catalogService';
import { useT } from '@/i18n/useT';
import { locale } from '@/i18n/i18n';
import { formatDateTime, formatHours } from './fields';
import { History } from './History';
import { WeekMatrix } from './WeekMatrix';

interface TrackEditorProps {
  /** The tracks being edited; empty: closed. */
  rows: Row[];
  columns: LabelColumn[];
  /** The library entry as read from the file (without corrected names). */
  rawEntry: (path: string) => LibraryEntry | undefined;
  preview: PreviewSnapshot;
  /** The track before or after this one in the list, when there is one. */
  previous: (() => Row) | null;
  next: (() => Row) | null;
  onMove: (row: Row) => void;
  onClose: () => void;
}

/** Edits one track, or several at once: names, labels and planning. */
export const TrackEditor: React.FC<TrackEditorProps> = props => {
  const { rows, onClose } = props;
  // Kept while moving from track to track
  const [tab, setTab] = useState('labels');
  const [follow, setFollow] = useState(false);
  return (
    <Dialog open={rows.length > 0} onOpenChange={open => !open && onClose()}>
      <DialogContent className="flex h-[46rem] max-h-[92vh] max-w-5xl flex-col border-rule bg-paper-2 text-ink">
        {rows.length > 0 && <EditorBody key={rows.map(row => row.entry.path).join('\n')} {...props} tab={tab} onTab={setTab} follow={follow} onFollow={setFollow} />}
      </DialogContent>
    </Dialog>
  );
};

type BodyProps = TrackEditorProps & { tab: string; onTab: (tab: string) => void; follow: boolean; onFollow: (follow: boolean) => void };

/** The value all tracks share; undefined when they differ. */
const shared = <T,>(rows: Row[], read: (row: Row) => T): { value: T; same: true } | { same: false } => {
  const value = read(rows[0]);
  const key = JSON.stringify(value);
  return rows.every(row => JSON.stringify(read(row)) === key) ? { value, same: true } : { same: false };
};

const EditorBody: React.FC<BodyProps> = ({ rows, columns, rawEntry, preview, previous, next, onMove, onClose, tab, onTab, follow, onFollow }) => {
  const t = useT();
  const single = rows.length === 1 ? rows[0] : null;
  const [change, setChange] = useState<MetaChange>({});
  const [artistSeparation, setArtistSeparation] = useState<number | null | undefined>(undefined);
  const dirty = Object.keys(change).length > 0 || artistSeparation !== undefined;
  const patch = (part: MetaChange) => setChange(current => ({ ...current, ...part }));

  // One artist: then its separation can be set here too
  const artist = shared(rows, row => artistKey(row.entry.artist));
  const oneArtist = artist.same && artist.value ? rows[0].entry.artist : null;

  const save = () => {
    if (Object.keys(change).length) {
      catalogService.changeTracks(rows.flatMap(row => rawEntry(row.entry.path) ?? []), change);
    }
    if (artistSeparation !== undefined && oneArtist) catalogService.setArtistSeparation(oneArtist, artistSeparation);
  };

  const play = (row: Row) => void playoutService.previewPlay(trackFromEntry(row.entry), 0);
  const listening = !!single && preview.playing && preview.track?.path === single.entry.path;
  const move = (target: () => Row) => {
    const row = target();
    save();
    if (follow) play(row);
    onMove(row);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="truncate pr-8">{single ? displayTitle(single.entry) : t('db.edit.many', { count: rows.length })}</DialogTitle>
        <DialogDescription className="truncate text-ink-2">{single ? single.entry.path : t('db.edit.manyHelp')}</DialogDescription>
      </DialogHeader>

      <Tabs value={single || tab !== 'stats' ? tab : 'labels'} onValueChange={onTab} className="flex min-h-0 flex-1 flex-col">
        <TabsList className="shrink-0 justify-start bg-raise">
          <TabsTrigger value="labels">{t('db.tab.labels')}</TabsTrigger>
          <TabsTrigger value="track">{t('db.tab.track')}</TabsTrigger>
          <TabsTrigger value="planning">{t('db.tab.planning')}</TabsTrigger>
          {single && <TabsTrigger value="stats">{t('db.tab.stats')}</TabsTrigger>}
        </TabsList>

        <div className="min-h-0 flex-1 overflow-y-auto pt-3">
          <TabsContent value="labels" className="mt-0">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
              {columns.map(column => (
                <LabelList key={column.id} column={column} rows={rows} changes={change.labels?.[column.id]} onChange={labels => patch({ labels: { ...change.labels, [column.id]: labels } })} />
              ))}
            </div>
          </TabsContent>
          <TabsContent value="track" className="mt-0">
            <NamesTab rows={rows} names={change.names ?? {}} rawEntry={rawEntry} onChange={names => patch({ names })} />
          </TabsContent>
          <TabsContent value="planning" className="mt-0">
            <PlanningTab rows={rows} change={change} patch={patch} artist={oneArtist} artistSeparation={artistSeparation} onArtistSeparation={setArtistSeparation} />
          </TabsContent>
          {single && (
            <TabsContent value="stats" className="mt-0 space-y-3">
              <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm">
                {[
                  [t('db.field.played'), single.played ? formatDateTime(single.played.last) : t('db.never')],
                  [t('db.field.playCount'), String(single.played?.count ?? 0)],
                  [t('lib.col.duration'), formatTime(single.entry.duration ?? undefined)],
                  [t('db.field.modified'), formatDateTime(single.entry.mtimeMs)],
                  [t('db.field.genreTag'), single.entry.genre || '–'],
                  [t('lib.col.bpm'), single.entry.bpm ? String(single.entry.bpm) : '–'],
                ].map(([name, value]) => (
                  <React.Fragment key={name}>
                    <dt className="text-muted">{name}</dt>
                    <dd>{value}</dd>
                  </React.Fragment>
                ))}
              </dl>
              <h4 className="font-medium">{t('db.history.track')}</h4>
              <History query={{ path: single.entry.path }} />
              {single.entry.artist && (
                <>
                  <h4 className="font-medium">{t('db.history.artist', { artist: single.entry.artist })}</h4>
                  <History query={{ artist: single.entry.artist }} />
                </>
              )}
            </TabsContent>
          )}
        </div>
      </Tabs>

      <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
        {single && (
          <>
            <Button type="button" variant="outline" className="h-9 border-rule bg-raise px-2 text-ink hover:bg-raise-2" disabled={!previous} onClick={() => previous && move(previous)} title={t('db.edit.previous')} aria-label={t('db.edit.previous')}>
              <ChevronLeft size={16} />
            </Button>
            <Button type="button" variant="outline" className="h-9 border-rule bg-raise px-2 text-ink hover:bg-raise-2" disabled={!next} onClick={() => next && move(next)} title={t('db.edit.next')} aria-label={t('db.edit.next')}>
              <ChevronRight size={16} />
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 border-rule bg-raise px-2 text-ink hover:bg-raise-2"
              onClick={() => (listening ? void playoutService.previewStop() : play(single))}
              title={listening ? t('lib.stopPrelisten') : t('lib.prelisten')}
              aria-label={listening ? t('lib.stopPrelisten') : t('lib.prelisten')}
            >
              {listening ? <Square size={16} /> : <Headphones size={16} />}
            </Button>
            <label className="flex items-center gap-2 text-sm text-ink-2" title={t('db.edit.followTitle')}>
              <Switch checked={follow} onCheckedChange={onFollow} /> {t('db.edit.follow')}
            </label>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" className="h-9 border-rule bg-raise text-ink hover:bg-raise-2" onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            type="button"
            className="h-9"
            disabled={!dirty}
            onClick={() => {
              save();
              onClose();
            }}
          >
            {t('db.save')}
          </Button>
        </div>
      </div>
    </>
  );
};

const LabelList: React.FC<{
  column: LabelColumn;
  rows: Row[];
  changes: Record<string, boolean> | undefined;
  onChange: (changes: Record<string, boolean>) => void;
}> = ({ column, rows, changes, onChange }) => {
  const counts = labelCounts(rows.map(row => row.meta), column.id);
  const one = SINGLE_COLUMNS.has(column.id);
  const chosen = one ? Object.keys(changes ?? {}).find(id => changes![id]) : undefined;
  const stateOf = (id: string): boolean | 'mixed' => {
    if (changes?.[id] !== undefined) return changes[id];
    if (chosen) return false;
    const count = counts.get(id) ?? 0;
    return count === rows.length ? true : count > 0 ? 'mixed' : false;
  };
  const toggle = (id: string) => {
    const on = stateOf(id) !== true;
    onChange(one ? { [id]: on } : { ...changes, [id]: on });
  };
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-medium text-ink">{column.name}</legend>
      <div className="max-h-64 overflow-y-auto rounded-md border border-rule bg-raise p-1 text-sm">
        {column.labels.map(label => {
          const state = stateOf(label.id);
          return (
            <label key={label.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-raise-2">
              <input
                type="checkbox"
                checked={state === true}
                ref={el => {
                  if (el) el.indeterminate = state === 'mixed';
                }}
                onChange={() => toggle(label.id)}
              />
              <span className="min-w-0 flex-1 truncate" style={{ color: column.id === ('kind' satisfies ColumnId) ? labelColor(label.color) : undefined }}>{label.name}</span>
              {state === 'mixed' && <span className="font-mono text-xs text-muted">{counts.get(label.id)}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};

const NamesTab: React.FC<{
  rows: Row[];
  names: NonNullable<MetaChange['names']>;
  rawEntry: (path: string) => LibraryEntry | undefined;
  onChange: (names: NonNullable<MetaChange['names']>) => void;
}> = ({ rows, names, rawEntry, onChange }) => {
  const t = useT();
  const raw = rows.length === 1 ? rawEntry(rows[0].entry.path) : undefined;
  const field = (key: 'title' | 'artist' | 'album' | 'year', label: string) => {
    const own = shared(rows, row => row.meta?.names?.[key] ?? '');
    const value = names[key] !== undefined ? names[key] ?? '' : own.same ? own.value : '';
    const placeholder = own.same ? String(raw?.[key] ?? '') : t('db.edit.mixed');
    return (
      <label key={key} className="grid grid-cols-[7rem_1fr] items-center gap-2">
        <span className="text-sm text-ink-2">{label}</span>
        <Input
          value={value}
          placeholder={placeholder}
          type={key === 'year' ? 'number' : 'text'}
          maxLength={300}
          className="border-rule bg-raise text-ink"
          onChange={event => onChange({ ...names, [key]: key === 'year' ? Number(event.target.value) || null : event.target.value })}
        />
      </label>
    );
  };
  return (
    <div className="max-w-2xl space-y-2">
      {rows.length === 1 && field('title', t('lib.col.title'))}
      {field('artist', t('lib.col.artist'))}
      {field('album', t('lib.col.album'))}
      {field('year', t('lib.col.year'))}
      <p className="pt-1 text-sm text-muted">{t('db.edit.namesHelp')}</p>
    </div>
  );
};

/** Hours; empty is none. */
const HoursField: React.FC<{ label: string; help: string; value: number | null; mixed?: boolean; onChange: (value: number | null) => void }> = ({ label, help, value, mixed, onChange }) => {
  const t = useT();
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium text-ink">{label}</span>
      <span className="flex items-center gap-2">
        <Input
          type="number"
          min={0}
          max={MAX_HOURS}
          value={value ?? ''}
          placeholder={mixed ? t('db.edit.mixed') : t('db.none')}
          className="w-28 border-rule bg-raise text-ink"
          onChange={event => onChange(event.target.value === '' ? null : Math.min(MAX_HOURS, Math.max(0, Math.round(Number(event.target.value)))))}
        />
        <span className="text-muted">{t('db.hours')}{value !== null && value >= 24 ? ` = ${formatHours(value, t)}` : ''}</span>
      </span>
      <span className="block text-xs text-muted">{help}</span>
    </label>
  );
};

const PlanningTab: React.FC<{
  rows: Row[];
  change: MetaChange;
  patch: (part: MetaChange) => void;
  artist: string | null;
  artistSeparation: number | null | undefined;
  onArtistSeparation: (value: number | null) => void;
}> = ({ rows, change, patch, artist, artistSeparation, onArtistSeparation }) => {
  const t = useT();
  const separation = shared(rows, row => row.meta?.separation ?? null);
  const planner = shared(rows, row => row.meta?.planner !== false);
  const season = shared(rows, row => row.meta?.season ?? null);
  const week = shared(rows, row => row.meta?.week ?? null);
  const currentSeason = change.season !== undefined ? change.season : season.same ? season.value : null;
  const plannerOn = change.planner ?? (planner.same ? planner.value : false);

  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
      <HoursField
        label={t('db.field.separation')}
        help={t('db.edit.separationHelp')}
        value={change.separation !== undefined ? change.separation : separation.same ? separation.value : null}
        mixed={!separation.same && change.separation === undefined}
        onChange={value => patch({ separation: value })}
      />
      {artist && (
        <HoursField
          label={t('db.edit.artistSeparation', { artist })}
          help={t('db.edit.artistSeparationHelp')}
          value={artistSeparation !== undefined ? artistSeparation : rows[0].artistSeparation ?? null}
          onChange={onArtistSeparation}
        />
      )}
      <label className="flex items-start gap-2 text-sm md:col-span-2">
        <Switch checked={plannerOn} onCheckedChange={on => patch({ planner: on })} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-medium text-ink">{t('db.edit.planner')}</span>
          {!planner.same && change.planner === undefined && <span className="ml-2 text-xs text-warn">{t('db.edit.mixed')}</span>}
          <span className="block text-xs text-muted">{t('db.edit.plannerHelp')}</span>
        </span>
      </label>

      <div className="space-y-2 text-sm md:col-span-2">
        <label className="flex items-center gap-2 font-medium text-ink">
          <Switch checked={!!currentSeason} onCheckedChange={on => patch({ season: on ? { from: '12-01', to: '12-31' } : null })} />
          {t('db.edit.season')}
          {!season.same && change.season === undefined && <span className="text-xs font-normal text-warn">{t('db.edit.mixed')}</span>}
        </label>
        {currentSeason && (
          <div className="flex flex-wrap items-center gap-2">
            <MonthDay value={currentSeason.from} label={t('db.filter.from')} onChange={from => patch({ season: { ...currentSeason, from } })} />
            <span className="text-muted">{t('db.until')}</span>
            <MonthDay value={currentSeason.to} label={t('db.filter.to')} onChange={to => patch({ season: { ...currentSeason, to } })} />
          </div>
        )}
      </div>

      <div className="space-y-2 text-sm md:col-span-2">
        <div className="font-medium text-ink">
          {t('db.edit.week')}
          {!week.same && change.week === undefined && <span className="ml-2 text-xs font-normal text-warn">{t('db.edit.weekMixed')}</span>}
        </div>
        <WeekMatrix week={(change.week !== undefined ? change.week : week.same ? week.value : null) ?? fullWeek()} onChange={value => patch({ week: value })} />
      </div>
      <p className="text-xs text-muted md:col-span-2">{t('db.edit.planningNote')}</p>
    </div>
  );
};

const SELECT = 'h-9 rounded border border-rule bg-raise px-2 text-sm text-ink';
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const pad = (n: number) => String(n).padStart(2, '0');

/** A day of the year, "MM-DD". */
const MonthDay: React.FC<{ value: string; label: string; onChange: (value: string) => void }> = ({ value, label, onChange }) => {
  const t = useT();
  const [month, day] = value.split('-').map(Number);
  const days = new Date(2024, month, 0).getDate();
  return (
    <span className="flex gap-1" role="group" aria-label={label}>
      <select className={SELECT} value={day} aria-label={t('db.day')} onChange={e => onChange(`${pad(month)}-${pad(Number(e.target.value))}`)}>
        {Array.from({ length: days }, (_, i) => i + 1).map(d => <option key={d} value={d}>{d}</option>)}
      </select>
      <select
        className={SELECT}
        value={month}
        aria-label={t('db.month')}
        onChange={e => {
          const next = Number(e.target.value);
          onChange(`${pad(next)}-${pad(Math.min(day, new Date(2024, next, 0).getDate()))}`);
        }}
      >
        {MONTHS.map(m => <option key={m} value={m}>{new Date(2024, m - 1, 1).toLocaleDateString(locale(), { month: 'long' })}</option>)}
      </select>
    </span>
  );
};
