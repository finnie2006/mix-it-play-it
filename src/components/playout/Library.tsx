import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark, ChevronRight, Filter, FolderPlus, FolderTree, Group, Headphones, Library as LibraryIcon, List, ListEnd, ListPlus, Loader2,
  Maximize2, Minimize2, MoreHorizontal, RefreshCw, Search, SlidersHorizontal, Square, Tags, X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useCatalog } from '@/hooks/useCatalog';
import { PlayoutTrack, displayTitle, newId } from '@/lib/playout/model';
import {
  CatalogFilter, FieldId, GROUP_FIELDS, MAX_GROUPS, Preset, Row, UNKNOWN, buildRows, emptyFilter, filterRows, groupRows, highlight,
  isFieldId, isUnfiltered, labelsFromTags, labelsOf, sortRows, trackColor,
} from '@/lib/playout/catalog';
import { buildFolderTree, isInFolder } from '@/lib/playout/library';
import type { AnalysisProgress, LibraryState, PreviewSnapshot } from '@/services/playout/playoutService';
import { playoutService, trackFromEntry } from '@/services/playout/playoutService';
import { catalogService } from '@/services/playout/catalogService';
import { startTrackDrag } from '@/services/playout/pickAudio';
import { clickSelection, dragKeys, EMPTY_SELECTION, ListSelection } from '@/lib/playout/selection';
import { Artwork } from './Artwork';
import { useT } from '@/i18n/useT';
import { FIELDS, cellText, fieldName } from './databank/fields';
import { FilterPanel } from './databank/FilterPanel';
import { Breadcrumb, FolderTreeView } from './databank/FolderTree';
import { History } from './databank/History';
import { LabelsDialog } from './databank/LabelsDialog';
import { ColumnMenu, Point, PresetMenu, RowMenu, ToolsMenu } from './databank/menus';
import { TrackEditor } from './databank/TrackEditor';

/** Shown under the pointer while several tracks are dragged. */
const setCountDragImage = (event: React.DragEvent, count: number) => {
  const badge = document.createElement('div');
  badge.textContent = `${count} tracks`;
  badge.style.cssText = 'position:fixed;top:-100px;left:0;padding:4px 10px;border-radius:6px;font:600 13px system-ui,sans-serif;'
    + 'background:var(--color-raise,#333);color:var(--color-ink,#fff);border:1px solid var(--color-rule,#555)';
  document.body.appendChild(badge);
  event.dataTransfer.setDragImage(badge, 12, 12);
  // The browser copies the image at drag start, so it can go right away
  setTimeout(() => badge.remove(), 0);
};

const ROW_HEIGHT = 36;
const OVERSCAN = 8;
const VIEW_KEY = 'playout-library-view';
/** Adding more than this many tracks at once asks first. */
const CONFIRM_ADD = 100;
const ACTIONS_WIDTH = 140;
const ART_WIDTH = 28;
const GAP = 8;
const FIELD_DRAG_TYPE = 'application/x-library-field';
/** With the filter panel open, the list keeps at least this width; else the panel lies over it. */
const FILTER_BESIDE_WIDTH = 620;

type ViewMode = 'list' | 'folders' | 'groups';

interface View {
  mode: ViewMode;
  folder: string | null;
  /** Columns chosen by hand; null: as many as fit. */
  columns: FieldId[] | null;
  groups: FieldId[];
  sort: { key: FieldId; asc: boolean };
  filters: boolean;
}

interface LibraryProps {
  library: LibraryState;
  folders: string[];
  preview: PreviewSnapshot;
  analysis: AnalysisProgress;
  onEditMix: (track: PlayoutTrack) => void;
}

const ICON_BUTTON = 'flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:opacity-40';

const readView = (): View => {
  const fields = (value: unknown) => (Array.isArray(value) ? value.filter(isFieldId) : []);
  let stored: Record<string, unknown> | null = null;
  try {
    stored = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
  } catch {
    // Start with the defaults
  }
  const sort = stored?.sort as { key?: unknown; asc?: unknown } | undefined;
  const columns = fields(stored?.columns);
  return {
    mode: stored?.mode === 'folders' || stored?.mode === 'groups' ? stored.mode : 'list',
    folder: typeof stored?.folder === 'string' ? stored.folder : null,
    columns: columns.length ? columns : null,
    groups: fields(stored?.groups).filter(f => GROUP_FIELDS.includes(f)).slice(0, MAX_GROUPS),
    sort: { key: isFieldId(sort?.key) ? sort.key : 'artist', asc: sort?.asc !== false },
    filters: stored?.filters === true,
  };
};

type Menu = { kind: 'row' | 'tools' | 'presets'; at: Point } | { kind: 'columns'; at: Point; field: FieldId | null };

export const Library: React.FC<LibraryProps> = ({ library, folders, preview, analysis, onEditMix }) => {
  const t = useT();
  const { toast } = useToast();
  const { catalog, stats, ready, error: catalogError } = useCatalog();
  const { columns: labelColumns } = catalog;
  const desktop = !!window.electronAPI?.playout;
  const [filter, setFilter] = useState<CatalogFilter>(emptyFilter);
  const [view, setView] = useState(readView);
  const [scrollTop, setScrollTop] = useState(0);
  const [size, setSize] = useState({ width: 600, height: 480 });
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const [selection, setSelection] = useState<ListSelection>(EMPTY_SELECTION);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editing, setEditing] = useState<string[]>([]);
  const [history, setHistory] = useState<Row | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [bodyWidth, setBodyWidth] = useState(800);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    } catch {
      // Not remembered: fine
    }
  }, [view]);

  const hasList = desktop && folders.length > 0;
  useEffect(() => {
    const observer = new ResizeObserver(items => {
      for (const { target, contentRect } of items) {
        if (target === scroller.current) setSize({ width: contentRect.width, height: contentRect.height });
        else setBodyWidth(contentRect.width);
      }
    });
    if (scroller.current) observer.observe(scroller.current);
    if (body.current) observer.observe(body.current);
    return () => observer.disconnect();
  }, [hasList, view.mode]);

  useEffect(() => {
    if (!expanded) return;
    const key = (event: KeyboardEvent) => {
      // Dialogs and menus over the library close first
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) setExpanded(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [expanded]);

  const tree = useMemo(() => buildFolderTree(library.entries, folders), [library.entries, folders]);
  // A remembered folder that is no longer in the library falls back to everything
  const folder = view.mode === 'folders' && view.folder && folders.some(f => view.folder === f.replace(/[\\/]+$/, '') || isInFolder(view.folder!, f))
    ? view.folder
    : null;

  const { tracks, artists } = catalog;
  const allRows = useMemo(() => buildRows(library.entries, { tracks, artists }, stats), [library.entries, tracks, artists, stats]);
  const rowByPath = useMemo(() => new Map(allRows.map(row => [row.entry.path, row])), [allRows]);
  const rawByPath = useMemo(() => new Map(library.entries.map(entry => [entry.path, entry])), [library.entries]);
  const filtered = useMemo(
    () => filterRows(folder ? allRows.filter(row => isInFolder(row.entry.path, folder)) : allRows, filter, labelColumns),
    [allRows, folder, filter, labelColumns],
  );
  const rows = useMemo(() => sortRows(filtered.rows, view.sort, labelColumns), [filtered, view.sort, labelColumns]);
  const groups = useMemo(() => (view.mode === 'groups' ? view.groups : []), [view.mode, view.groups]);
  const items = useMemo(() => groupRows(rows, groups, openGroups, labelColumns), [rows, groups, openGroups, labelColumns]);

  const shown = view.columns ?? (Object.keys(FIELDS) as FieldId[]).filter(id => {
    const { auto } = FIELDS[id];
    return auto !== undefined && size.width >= auto;
  });
  const template = `${ART_WIDTH}px ${shown.map(id => (FIELDS[id].width.endsWith('px') ? FIELDS[id].width : `minmax(${FIELDS[id].min}px,${FIELDS[id].width})`)).join(' ')} ${ACTIONS_WIDTH}px`;
  const minWidth = ART_WIDTH + ACTIONS_WIDTH + shown.reduce((sum, id) => sum + FIELDS[id].min, 0) + (shown.length + 1) * GAP + 24;

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(items.length, Math.ceil((scrollTop + size.height) / ROW_HEIGHT) + OVERSCAN);

  // As drawn: a track can be in more than one group, and tracks in closed groups are not there
  const order = useMemo(() => [...new Set(items.flatMap(item => (item.type === 'row' ? [item.row.entry.path] : [])))], [items]);
  // Only the selected tracks that are in the list now (search, filter and folder narrow it)
  const selectedRows = useMemo(
    () => (selection.keys.size ? order.flatMap(path => (selection.keys.has(path) ? rowByPath.get(path) ?? [] : [])) : []),
    [selection.keys, order, rowByPath],
  );
  const editRows = useMemo(() => editing.flatMap(path => rowByPath.get(path) ?? []), [editing, rowByPath]);

  const toTop = () => scroller.current?.scrollTo({ top: 0 });
  const changeFilter = (change: Partial<CatalogFilter>) => {
    setFilter(current => ({ ...current, ...change }));
    toTop();
  };

  const select = (row: Row, event: React.MouseEvent) =>
    setSelection(current => clickSelection(current, row.entry.path, order, {
      toggle: event.ctrlKey || event.metaKey,
      range: event.shiftKey,
    }));

  const startDrag = (row: Row, event: React.DragEvent) => {
    const paths = dragKeys(selection, row.entry.path, order);
    // Dragging a row outside the selection drags (and selects) just that row
    if (paths.length === 1 && !selection.keys.has(row.entry.path)) setSelection({ keys: new Set([row.entry.path]), anchor: row.entry.path });
    startTrackDrag(event, paths.flatMap(path => (rowByPath.has(path) ? [trackFromEntry(rowByPath.get(path)!.entry)] : [])));
    if (paths.length > 1) setCountDragImage(event, paths.length);
  };

  const addRows = (list: Row[], next = false) =>
    playoutService.addToPlaylist(list.map(row => trackFromEntry(row.entry)), next ? playoutService.nextInsertIndex() : undefined);

  const addAll = () => {
    if (rows.length > CONFIRM_ADD && !window.confirm(t('lib.confirmAddAll', { count: rows.length }))) return;
    addRows(rows);
  };

  const edit = (list: Row[]) => {
    if (ready && list.length) setEditing(list.map(row => row.entry.path));
  };

  const copy = (list: Row[]) => {
    void navigator.clipboard.writeText(list.map(row => displayTitle(row.entry)).join('\n')).catch(() => {});
  };

  const onKey = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey)) return;
    if (key === 'm') edit(selectedRows);
    else if (key === 'a') setSelection({ keys: new Set(order), anchor: order[0] ?? null });
    else if (key === 'c' && selectedRows.length && !window.getSelection()?.toString()) copy(selectedRows);
    else if (key === 'f') search.current?.focus();
    else return;
    event.preventDefault();
  };

  const chooseFolder = (path: string | null) => {
    setView(v => ({ ...v, folder: path }));
    toTop();
  };

  const addGroup = (field: FieldId) =>
    setView(v => ({ ...v, mode: 'groups', groups: GROUP_FIELDS.includes(field) && !v.groups.includes(field) ? [...v.groups, field].slice(-MAX_GROUPS) : v.groups }));
  const toggleGroup = (key: string) =>
    setOpenGroups(current => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const fillFromTags = () => {
    const changes = labelsFromTags(selectedRows.length > 1 ? selectedRows : allRows, labelColumns);
    if (!changes.size) toast({ title: t('db.fillNothing') });
    else if (window.confirm(t('db.fillConfirm', { count: changes.size }))) {
      catalogService.changeTracks(library.entries, changes);
      toast({ title: t('db.fillDone', { count: changes.size }) });
    }
  };

  const exportCsv = async () => {
    const list = selectedRows.length > 1 ? selectedRows : rows;
    try {
      const saved = await window.electronAPI?.catalog?.exportCsv(t('lib.title'), [
        shown.map(id => fieldName(id, labelColumns, t)),
        ...list.map(row => shown.map(id => cellText(row, id, labelColumns, t))),
      ]);
      if (saved) toast({ title: t('db.exported', { count: list.length }) });
    } catch (error) {
      toast({ title: t('db.exportFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };

  const applyPreset = (preset: Preset) => {
    const presetGroups = preset.groups.filter(isFieldId).filter(f => GROUP_FIELDS.includes(f));
    const presetColumns = preset.columns?.filter(isFieldId) ?? [];
    setFilter(preset.filter);
    setView(v => ({
      ...v,
      columns: presetColumns.length ? presetColumns : null,
      groups: presetGroups,
      mode: presetGroups.length ? 'groups' : v.mode === 'groups' ? 'list' : v.mode,
      sort: { key: isFieldId(preset.sort.key) ? preset.sort.key : 'artist', asc: preset.sort.asc },
    }));
    toTop();
  };

  const savePreset = (name: string) =>
    catalogService.savePreset({ id: newId('preset'), name, filter, columns: view.columns, groups, sort: view.sort });

  /** Filters on the kind, genre, tempo and language of a track. */
  const similarTo = (row: Row) => {
    const labels: CatalogFilter['labels'] = {};
    for (const id of ['kind', 'genre', 'tempo', 'language'] as const) {
      const own = labelsOf(row.meta, id).filter(label => labelColumns.find(c => c.id === id)?.labels.some(l => l.id === label));
      if (own.length) labels[id] = own;
    }
    return Object.keys(labels).length ? labels : null;
  };

  const openMenuFor = (event: React.MouseEvent, kind: 'tools' | 'presets') => {
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ kind, at: { x: box.left, y: box.bottom + 4 } });
  };

  const chips = useFilterChips(filter, catalog.columns, changeFilter);
  const unfiltered = isUnfiltered(filter);

  const header = (field: FieldId) => {
    const name = fieldName(field, labelColumns, t);
    const { sort } = view;
    return (
      <button
        key={field}
        type="button"
        draggable={GROUP_FIELDS.includes(field)}
        onDragStart={event => {
          event.dataTransfer.setData(FIELD_DRAG_TYPE, field);
          event.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => setView(v => ({ ...v, sort: { key: field, asc: v.sort.key === field ? !v.sort.asc : field !== 'year' && field !== 'played' && field !== 'playCount' } }))}
        className={`truncate hover:text-ink ${FIELDS[field].right ? 'text-right' : 'text-left'} ${sort.key === field ? 'text-ink' : ''}`}
        title={`${t('lib.sortOn', { column: name.toLowerCase() })}${sort.key === field ? (sort.asc ? t('lib.sortAsc') : t('lib.sortDesc')) : ''}`}
      >
        {name}{sort.key === field ? (sort.asc ? ' ↑' : ' ↓') : ''}
      </button>
    );
  };

  const count = library.scanning
    ? library.progress
      ? t('lib.scanningProgress', { done: library.progress.done, total: library.progress.total })
      : t('lib.scanning')
    : rows.length === library.entries.length
      ? t('lib.tracks', { count: library.entries.length })
      : t('lib.tracksOf', { count: rows.length, total: library.entries.length });

  const list = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {view.mode === 'folders' && (
        <div className="flex min-h-10 items-center gap-2 border-b border-rule px-3 py-1.5 text-sm">
          <Breadcrumb folder={folder} roots={folders} onChoose={chooseFolder} />
          <button
            type="button"
            onClick={addAll}
            disabled={rows.length === 0}
            className="ml-auto flex shrink-0 items-center gap-1 rounded px-2 py-1 text-ink-2 hover:bg-raise-2 hover:text-ink disabled:opacity-40"
            title={t('lib.addAllTitle')}
          >
            <ListEnd size={14} /> {t('lib.addCount', { count: rows.length })}
          </button>
        </div>
      )}

      {view.mode === 'groups' && (
        <div
          className="flex min-h-10 flex-wrap items-center gap-1.5 border-b border-rule px-3 py-1.5 text-sm"
          onDragOver={event => {
            if (event.dataTransfer.types.includes(FIELD_DRAG_TYPE)) event.preventDefault();
          }}
          onDrop={event => {
            const field = event.dataTransfer.getData(FIELD_DRAG_TYPE);
            if (isFieldId(field)) addGroup(field);
          }}
        >
          {view.groups.map((field, i) => (
            <React.Fragment key={field}>
              {i > 0 && <ChevronRight size={12} className="text-muted" />}
              <span className="flex items-center gap-1 rounded border border-rule bg-raise px-1.5 py-0.5 text-ink">
                {fieldName(field, labelColumns, t)}
                <button
                  type="button"
                  className="text-muted hover:text-ink"
                  onClick={() => setView(v => ({ ...v, groups: v.groups.filter(f => f !== field) }))}
                  aria-label={t('db.group.remove', { field: fieldName(field, labelColumns, t) })}
                >
                  <X size={12} />
                </button>
              </span>
            </React.Fragment>
          ))}
          {view.groups.length < MAX_GROUPS && (
            <select
              value=""
              onChange={event => addGroup(event.target.value as FieldId)}
              className="h-7 rounded border border-rule bg-raise px-1 text-ink-2"
              aria-label={t('db.group.add')}
            >
              <option value="">{t('db.group.add')}</option>
              {GROUP_FIELDS.filter(f => !view.groups.includes(f)).map(f => <option key={f} value={f}>{fieldName(f, labelColumns, t)}</option>)}
            </select>
          )}
          {view.groups.length === 0 && <span className="text-xs text-muted">{t('db.group.hint')}</span>}
        </div>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-rule px-3 py-1.5 text-xs">
          {chips.map(chip => (
            <button key={chip.key} type="button" onClick={chip.remove} className="flex max-w-full items-center gap-1 rounded bg-info-soft px-1.5 py-0.5 text-info hover:text-ink" title={t('db.filter.remove', { name: chip.text })}>
              <span className="truncate">{chip.text}</span> <X size={11} className="shrink-0" />
            </button>
          ))}
          <button type="button" className="rounded px-1.5 py-0.5 text-muted hover:bg-raise-2 hover:text-ink" onClick={() => changeFilter({ ...emptyFilter(), query: filter.query })}>
            {t('db.filter.reset')}
          </button>
        </div>
      )}

      {selectedRows.length > 1 && (
        <div className="flex min-h-9 flex-wrap items-center gap-2 border-b border-rule bg-raise/50 px-3 py-1 text-sm">
          <span className="text-ink">{t('lib.selected', { count: selectedRows.length })}</span>
          <button type="button" onClick={() => edit(selectedRows)} disabled={!ready} className="flex items-center gap-1 rounded px-2 py-0.5 text-ink-2 hover:bg-raise-2 hover:text-ink disabled:opacity-40" title={t('db.menu.editMany', { count: selectedRows.length })}>
            <Tags size={14} /> {t('db.tab.labels')}
          </button>
          <button type="button" onClick={() => addRows(selectedRows, true)} className="flex items-center gap-1 rounded px-2 py-0.5 text-ink-2 hover:bg-raise-2 hover:text-ink" title={t('lib.playNextSelectedTitle')}>
            <ListPlus size={14} /> {t('lib.playNext')}
          </button>
          <button type="button" onClick={() => addRows(selectedRows)} className="flex items-center gap-1 rounded px-2 py-0.5 text-ink-2 hover:bg-raise-2 hover:text-ink" title={t('lib.addEndSelectedTitle')}>
            <ListEnd size={14} /> {t('lib.addEnd')}
          </button>
          <button type="button" onClick={() => setSelection(EMPTY_SELECTION)} className="ml-auto rounded px-2 py-0.5 text-xs text-muted hover:bg-raise-2 hover:text-ink">
            {t('lib.clear')}
          </button>
        </div>
      )}

      <div ref={scroller} tabIndex={0} className="relative min-h-0 flex-1 overflow-auto focus:outline-none" onScroll={e => setScrollTop(e.currentTarget.scrollTop)}>
        <div style={{ minWidth }}>
          <div
            className="sticky top-0 z-10 grid border-b border-rule bg-paper-2 px-3 py-1.5 text-xs uppercase tracking-wide text-muted"
            style={{ gridTemplateColumns: template, columnGap: GAP }}
            onContextMenu={event => {
              event.preventDefault();
              // The cell under the pointer: the first is the artwork, the last the buttons
              const cell = [...event.currentTarget.children].indexOf(event.target as Element) - 1;
              setMenu({ kind: 'columns', at: { x: event.clientX, y: event.clientY }, field: shown[cell] ?? null });
            }}
          >
            <span />
            {shown.map(header)}
            <span />
          </div>
          {library.error && <div className="px-4 py-2 text-sm text-warn">{library.error}</div>}
          {catalogError && <div role="alert" className="px-4 py-2 text-sm text-warn">{t('db.error', { message: catalogError })}</div>}
          {rows.length === 0 && !library.scanning && (
            <Empty>{filter.query || !unfiltered ? t('lib.noMatch') : folder ? t('lib.noAudioFolder') : t('lib.noAudio')}</Empty>
          )}
          <div style={{ height: items.length * ROW_HEIGHT, position: 'relative' }}>
            {items.slice(first, last).map((item, i) => {
              const top = (first + i) * ROW_HEIGHT;
              if (item.type === 'group') {
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleGroup(item.key)}
                    aria-expanded={item.open}
                    className="absolute inset-x-0 flex items-center gap-2 border-b border-rule/50 bg-raise/40 pr-3 text-left text-sm hover:bg-raise"
                    style={{ top, height: ROW_HEIGHT, paddingLeft: 12 + item.depth * 18 }}
                  >
                    <ChevronRight size={14} className={`shrink-0 text-muted ${item.open ? 'rotate-90' : ''}`} />
                    <span className="text-xs text-muted">{fieldName(item.field, labelColumns, t)}</span>
                    <span className={`truncate ${item.label ? 'text-ink' : 'pr-0.5 italic text-muted'}`}>
                      {item.field === 'planner' ? t(item.label === '1' ? 'db.no' : 'db.yes') : item.label || t('db.unknown')}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-muted">{item.count}</span>
                  </button>
                );
              }
              const { row } = item;
              const { entry } = row;
              const pre = preview.track?.path === entry.path && preview.playing;
              const selected = selection.keys.has(entry.path);
              const color = trackColor(row.meta, labelColumns);
              return (
                <div
                  key={item.key}
                  draggable
                  onDragStart={event => startDrag(row, event)}
                  onClick={event => select(row, event)}
                  onDoubleClick={() => addRows([row])}
                  onContextMenu={event => {
                    event.preventDefault();
                    if (!selected) setSelection({ keys: new Set([entry.path]), anchor: entry.path });
                    setMenu({ kind: 'row', at: { x: event.clientX, y: event.clientY } });
                  }}
                  aria-selected={selected}
                  title={`${entry.path}${entry.album ? `\n${entry.album}` : ''}${entry.genre ? ` · ${entry.genre}` : ''}${entry.year ? ` · ${entry.year}` : ''}${entry.bpm ? ` · ${entry.bpm} BPM` : ''}\n${t('lib.rowHint')}`}
                  className={`group absolute inset-x-0 grid cursor-grab select-none items-center border-b border-rule/50 px-3 text-sm ${
                    selected ? 'bg-raise' : 'hover:bg-raise/60'
                  } ${pre ? 'bg-info-soft' : ''}`}
                  style={{ top, height: ROW_HEIGHT, gridTemplateColumns: template, columnGap: GAP }}
                >
                  <Artwork path={entry.path} className="h-7 w-7 rounded" iconSize={12} />
                  {shown.map(field => {
                    const value = cellText(row, field, labelColumns, t);
                    return (
                      <span
                        key={field}
                        className={`truncate ${field === 'title' ? 'text-ink' : 'text-ink-2'} ${FIELDS[field].right ? 'text-right font-mono tabular-nums' : ''}`}
                        style={{ color: field === 'title' || field === 'artist' || field === 'kind' ? color : undefined }}
                      >
                        {field === 'title' || field === 'artist' || field === 'album' ? <Highlighted text={value} query={filter.query} /> : value}
                      </span>
                    );
                  })}
                  <span className={`sticky right-0 flex justify-end rounded bg-raise ${pre ? '' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100'}`}>
                    <button
                      type="button"
                      className={ICON_BUTTON}
                      onClick={() => (pre ? void playoutService.previewStop() : void playoutService.previewPlay(trackFromEntry(entry), 0))}
                      title={pre ? t('lib.stopPrelisten') : t('lib.prelisten')}
                    >
                      {pre ? <Square size={14} /> : <Headphones size={14} />}
                    </button>
                    <button type="button" className={ICON_BUTTON} disabled={!ready} onClick={() => edit([row])} title={t('db.menu.edit')}>
                      <Tags size={14} />
                    </button>
                    <button type="button" className={ICON_BUTTON} onClick={() => onEditMix(trackFromEntry(entry))} title={t('deck.mixEditor')}>
                      <SlidersHorizontal size={14} />
                    </button>
                    <button type="button" className={ICON_BUTTON} onClick={() => addRows([row], true)} title={t('lib.playNextTitle')}>
                      <ListPlus size={14} />
                    </button>
                    <button type="button" className={ICON_BUTTON} onClick={() => addRows([row])} title={t('lib.addEndTitle')}>
                      <ListEnd size={14} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  const menuRow = selectedRows.length === 1 ? selectedRows[0] : null;
  const editIndex = editing.length === 1 ? order.indexOf(editing[0]) : -1;
  const neighbour = (step: number) => {
    const row = editIndex >= 0 ? rowByPath.get(order[editIndex + step]) : undefined;
    return row ? () => row : null;
  };
  const filterBeside = bodyWidth >= FILTER_BESIDE_WIDTH;

  return (
    <section
      aria-label={t('lib.title')}
      onKeyDown={onKey}
      className={`flex flex-col rounded-lg border border-rule bg-paper-2 ${expanded ? 'fixed inset-3 z-40' : 'h-full min-h-[20rem]'}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-center gap-2">
          <LibraryIcon size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">{t('lib.title')}</h3>
          <span className="text-sm text-muted">{count}{unfiltered ? '' : ` · ${t('db.filter.active')}`}</span>
          {analysis.running && analysis.total > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted" title={t('lib.analysingTitle')}>
              <Loader2 size={12} className="animate-spin" /> {t('lib.analysing', { done: analysis.done, total: analysis.total })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <div className="mr-1 flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('lib.view')}>
            {([['list', List, t('lib.allTracks')], ['folders', FolderTree, t('lib.browseFolders')], ['groups', Group, t('db.group.view')]] as const).map(([mode, Icon, label]) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={view.mode === mode}
                onClick={() => setView(v => ({ ...v, mode }))}
                className={`flex h-6 w-7 items-center justify-center rounded ${view.mode === mode ? 'bg-paper-3 text-ink' : 'text-muted hover:text-ink'}`}
                title={label}
                aria-label={label}
              >
                <Icon size={14} />
              </button>
            ))}
          </div>
          <button type="button" className={ICON_BUTTON} onClick={event => openMenuFor(event, 'presets')} disabled={!ready} title={t('db.presets')} aria-label={t('db.presets')}>
            <Bookmark size={15} />
          </button>
          <button type="button" className={ICON_BUTTON} onClick={() => void playoutService.rescanLibrary()} disabled={!desktop || library.scanning} title={t('lib.rescan')}>
            {library.scanning ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </button>
          <button
            type="button"
            onClick={() => setFoldersOpen(true)}
            disabled={!desktop}
            className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink disabled:opacity-40"
          >
            <FolderPlus size={14} /> {t('lib.folders')}
          </button>
          <button type="button" className={ICON_BUTTON} onClick={event => openMenuFor(event, 'tools')} disabled={!ready} title={t('db.tools')} aria-label={t('db.tools')}>
            <MoreHorizontal size={15} />
          </button>
          <button type="button" className={ICON_BUTTON} onClick={() => setExpanded(v => !v)} title={expanded ? t('db.collapse') : t('db.expand')} aria-label={expanded ? t('db.collapse') : t('db.expand')}>
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </header>

      <div className="flex gap-2 border-b border-rule px-3 py-2">
        <button
          type="button"
          onClick={() => setView(v => ({ ...v, filters: !v.filters }))}
          aria-pressed={view.filters}
          disabled={!hasList}
          className={`flex h-9 shrink-0 items-center gap-1 rounded-md border px-2 text-sm disabled:opacity-40 ${view.filters || !unfiltered ? 'border-info text-info' : 'border-rule text-ink-2 hover:text-ink'}`}
        >
          <Filter size={14} /> {t('db.filter.button')}
        </button>
        <div className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            ref={search}
            type="search"
            value={filter.query}
            onChange={e => changeFilter({ query: e.target.value })}
            placeholder={folder ? t('lib.searchFolder') : t('lib.searchAll')}
            className="h-9 w-full rounded-md border border-rule bg-raise pl-8 pr-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-focus"
            aria-label={t('lib.searchAria')}
          />
        </div>
      </div>

      {!desktop ? (
        <Empty>{t('lib.needsDesktop')}</Empty>
      ) : folders.length === 0 ? (
        <Empty>
          <span className="text-ink-2">{t('lib.noFoldersYet')}</span>
          <Button variant="outline" className="mt-2 border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void playoutService.addLibraryFolder()}>
            <FolderPlus size={16} /> {t('lib.addAFolder')}
          </Button>
        </Empty>
      ) : (
        <div ref={body} className="relative flex min-h-0 flex-1">
          {view.filters && (
            <div className={filterBeside ? 'min-h-0 shrink-0' : 'absolute inset-y-0 left-0 z-20 bg-paper-2'}>
              <FilterPanel filter={filter} columns={labelColumns} counts={filtered.counts} onChange={changeFilter} />
            </div>
          )}
          {view.mode === 'folders' && <FolderTreeView tree={tree} selected={folder} roots={folders} total={library.entries.length} onChoose={chooseFolder} />}
          {list}
        </div>
      )}

      {menu?.kind === 'row' && selectedRows.length > 0 && (
        <RowMenu
          at={menu.at}
          count={selectedRows.length}
          onClose={() => setMenu(null)}
          actions={{
            edit: () => edit(selectedRows),
            prelisten: () => menuRow && void playoutService.previewPlay(trackFromEntry(menuRow.entry), 0),
            editMix: () => menuRow && onEditMix(trackFromEntry(menuRow.entry)),
            playNext: () => addRows(selectedRows, true),
            addEnd: () => addRows(selectedRows),
            history: () => setHistory(menuRow),
            showArtist: menuRow?.entry.artist ? () => changeFilter({ ...emptyFilter(), artist: menuRow.entry.artist }) : null,
            showSimilar: menuRow && similarTo(menuRow) ? () => changeFilter({ ...emptyFilter(), labels: similarTo(menuRow) ?? {} }) : null,
            copy: () => copy(selectedRows),
          }}
        />
      )}
      {menu?.kind === 'columns' && (
        <ColumnMenu
          at={menu.at}
          columns={labelColumns}
          shown={shown}
          automatic={view.columns === null}
          field={menu.field}
          onChange={columns => setView(v => ({ ...v, columns }))}
          onGroup={addGroup}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'presets' && (
        <PresetMenu
          at={menu.at}
          presets={catalog.presets}
          onUse={applyPreset}
          onSave={savePreset}
          onRemove={preset => catalogService.removePreset(preset.id)}
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.kind === 'tools' && (
        <ToolsMenu
          at={menu.at}
          onLabels={() => setLabelsOpen(true)}
          onFill={fillFromTags}
          onExport={() => void exportCsv()}
          onColumns={() => setMenu({ kind: 'columns', at: menu.at, field: null })}
          onClose={() => setMenu(null)}
        />
      )}

      <TrackEditor
        rows={editRows}
        columns={labelColumns}
        rawEntry={path => rawByPath.get(path)}
        preview={preview}
        previous={neighbour(-1)}
        next={neighbour(1)}
        onMove={row => {
          setEditing([row.entry.path]);
          setSelection({ keys: new Set([row.entry.path]), anchor: row.entry.path });
        }}
        onClose={() => setEditing([])}
      />
      <LabelsDialog open={labelsOpen} catalog={catalog} onClose={() => setLabelsOpen(false)} />
      <Dialog open={history !== null} onOpenChange={open => !open && setHistory(null)}>
        <DialogContent className="border-rule bg-paper-2 text-ink">
          <DialogHeader>
            <DialogTitle className="truncate pr-8">{history && displayTitle(history.entry)}</DialogTitle>
            <DialogDescription className="text-ink-2">{t('db.history.track')}</DialogDescription>
          </DialogHeader>
          {history && <History query={{ path: history.entry.path }} />}
        </DialogContent>
      </Dialog>

      <Dialog open={foldersOpen} onOpenChange={setFoldersOpen}>
        <DialogContent className="border-rule bg-paper-2 text-ink">
          <DialogHeader>
            <DialogTitle>{t('lib.foldersTitle')}</DialogTitle>
            <DialogDescription className="text-ink-2">
              {t('lib.foldersDescription')}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1">
            {folders.length === 0 && <li className="text-sm text-muted">{t('lib.noFolders')}</li>}
            {folders.map(f => (
              <li key={f} className="flex items-center gap-2 rounded-md border border-rule bg-raise px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono" title={f}>{f}</span>
                <button type="button" className={ICON_BUTTON} onClick={() => void playoutService.removeLibraryFolder(f)} title={t('lib.removeFolder')}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void playoutService.addLibraryFolder()}>
            <FolderPlus size={16} /> {t('lib.addFolder')}
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 py-12 text-center text-sm text-muted">{children}</div>
);

const Highlighted: React.FC<{ text: string; query: string }> = ({ text, query }) => (
  <>
    {highlight(text, query).map((part, i) => (part.hit ? <mark key={i} className="rounded-sm bg-warn-soft text-ink">{part.text}</mark> : <React.Fragment key={i}>{part.text}</React.Fragment>))}
  </>
);

/** The parts of the filter that are on, each with a way to take it off. */
const useFilterChips = (filter: CatalogFilter, columns: ReturnType<typeof useCatalog>['catalog']['columns'], change: (change: Partial<CatalogFilter>) => void) => {
  const t = useT();
  const none = emptyFilter();
  const chips: Array<{ key: string; text: string; remove: () => void }> = [];
  if (filter.title.trim()) chips.push({ key: 'title', text: `${t('lib.col.title')}: ${filter.title}`, remove: () => change({ title: '' }) });
  if (filter.artist.trim()) chips.push({ key: 'artist', text: `${t('lib.col.artist')}: ${filter.artist}`, remove: () => change({ artist: '' }) });
  for (const column of columns) {
    const ids = filter.labels[column.id] ?? [];
    if (!ids.length) continue;
    const names = ids.map(id => (id === UNKNOWN ? t('db.unknown') : column.labels.find(label => label.id === id)?.name ?? t('db.labels.gone')));
    chips.push({ key: column.id, text: `${column.name}: ${names.join(', ')}`, remove: () => change({ labels: { ...filter.labels, [column.id]: [] } }) });
  }
  if (filter.show !== 'all') {
    const key = ({ duplicates: 'db.filter.duplicates', unlabelled: 'db.filter.unlabelled', separation: 'db.filter.separationBelow' } as const)[filter.show];
    chips.push({ key: 'show', text: t(key), remove: () => change({ show: 'all' }) });
  }
  if (filter.year.from !== null || filter.year.to !== null) {
    chips.push({ key: 'year', text: `${t('lib.col.year')}: ${filter.year.from ?? ''}–${filter.year.to ?? ''}`, remove: () => change({ year: none.year }) });
  }
  if (filter.planner !== 'any') chips.push({ key: 'planner', text: t(filter.planner === 'yes' ? 'db.filter.plannerYes' : 'db.filter.plannerNo'), remove: () => change({ planner: 'any' }) });
  if (filter.separation.op !== 'any') chips.push({ key: 'separation', text: t('db.field.separation'), remove: () => change({ separation: none.separation }) });
  if (filter.played.mode !== 'any') chips.push({ key: 'played', text: t('db.filter.played'), remove: () => change({ played: none.played }) });
  return chips;
};
