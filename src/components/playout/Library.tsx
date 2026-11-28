import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight, Folder, FolderOpen, FolderPlus, FolderTree, Headphones, Library as LibraryIcon, List, ListEnd, ListPlus, Loader2,
  RefreshCw, Search, SlidersHorizontal, Square, X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatTime, PlayoutTrack } from '@/lib/playout/model';
import { FolderNode, LibrarySort, LibrarySortKey, buildFolderTree, folderTrail, isInFolder, searchEntries, sortEntries } from '@/lib/playout/library';
import type { AnalysisProgress, LibraryState, PreviewSnapshot } from '@/services/playout/playoutService';
import { playoutService, trackFromEntry } from '@/services/playout/playoutService';
import { startTrackDrag } from '@/services/playout/pickAudio';
import { clickSelection, dragKeys, EMPTY_SELECTION, ListSelection } from '@/lib/playout/selection';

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
import { Artwork } from './Artwork';

const ROW_HEIGHT = 36;
const OVERSCAN = 8;
const VIEW_KEY = 'playout-library-view';
/** Adding more than this many tracks at once asks first. */
const CONFIRM_ADD = 100;

type ViewMode = 'list' | 'folders';

interface Column {
  key: LibrarySortKey;
  label: string;
  width: string;
  /** List width (px) from which the column shows. */
  minWidth: number;
  align?: 'right';
}

const COLUMNS: Column[] = [
  { key: 'artist', label: 'Artist', width: 'minmax(0,1fr)', minWidth: 0 },
  { key: 'title', label: 'Title', width: 'minmax(0,1.3fr)', minWidth: 0 },
  { key: 'album', label: 'Album', width: 'minmax(0,1fr)', minWidth: 720 },
  { key: 'genre', label: 'Genre', width: '6.5rem', minWidth: 880 },
  { key: 'year', label: 'Year', width: '3.25rem', minWidth: 0, align: 'right' },
  { key: 'bpm', label: 'BPM', width: '2.75rem', minWidth: 1000, align: 'right' },
  { key: 'duration', label: 'Time', width: '3.25rem', minWidth: 0, align: 'right' },
];

const ACTIONS_WIDTH = '7.25rem';

interface LibraryProps {
  library: LibraryState;
  folders: string[];
  preview: PreviewSnapshot;
  analysis: AnalysisProgress;
  onEditMix: (track: PlayoutTrack) => void;
}

const ICON_BUTTON = 'flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:opacity-40';

const readView = (): { mode: ViewMode; folder: string | null } => {
  try {
    const stored = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    return { mode: stored?.mode === 'folders' ? 'folders' : 'list', folder: typeof stored?.folder === 'string' ? stored.folder : null };
  } catch {
    return { mode: 'list', folder: null };
  }
};

const cellText = (entry: LibraryEntry, key: LibrarySortKey) => {
  switch (key) {
    case 'duration': return formatTime(entry.duration ?? undefined);
    case 'year': return entry.year ? String(entry.year) : '';
    case 'bpm': return entry.bpm ? String(entry.bpm) : '';
    default: return entry[key];
  }
};

export const Library: React.FC<LibraryProps> = ({ library, folders, preview, analysis, onEditMix }) => {
  const desktop = !!window.electronAPI?.playout;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<LibrarySort>({ key: 'artist', asc: true });
  const [view, setView] = useState(readView);
  const [scrollTop, setScrollTop] = useState(0);
  const [size, setSize] = useState({ width: 600, height: 480 });
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [selection, setSelection] = useState<ListSelection>(EMPTY_SELECTION);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    } catch {
      // Not remembered: fine
    }
  }, [view]);

  const hasList = desktop && folders.length > 0;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasList, view.mode]);

  const tree = useMemo(() => buildFolderTree(library.entries, folders), [library.entries, folders]);
  // A remembered folder that is no longer in the library falls back to everything
  const folder = view.mode === 'folders' && view.folder && folders.some(f => view.folder === f.replace(/[\\/]+$/, '') || isInFolder(view.folder!, f))
    ? view.folder
    : null;

  const rows = useMemo(() => {
    const inFolder = folder ? library.entries.filter(e => isInFolder(e.path, folder)) : library.entries;
    return sortEntries(searchEntries(inFolder, query), sort);
  }, [library.entries, folder, query, sort]);

  const columns = COLUMNS.filter(c => size.width >= c.minWidth);
  const template = `1.75rem ${columns.map(c => c.width).join(' ')} ${ACTIONS_WIDTH}`;

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + size.height) / ROW_HEIGHT) + OVERSCAN);

  const order = useMemo(() => rows.map(entry => entry.path), [rows]);
  // Only the selected tracks that are in the list now (search and folder narrow it)
  const selectedRows = selection.keys.size ? rows.filter(entry => selection.keys.has(entry.path)) : [];

  const select = (entry: LibraryEntry, event: React.MouseEvent) =>
    setSelection(current => clickSelection(current, entry.path, order, {
      toggle: event.ctrlKey || event.metaKey,
      range: event.shiftKey,
    }));

  const startDrag = (entry: LibraryEntry, event: React.DragEvent) => {
    const paths = dragKeys(selection, entry.path, order);
    // Dragging a row outside the selection drags (and selects) just that row
    if (paths.length === 1 && !selection.keys.has(entry.path)) setSelection({ keys: new Set([entry.path]), anchor: entry.path });
    const byPath = new Map(rows.map(row => [row.path, row]));
    startTrackDrag(event, paths.flatMap(path => (byPath.has(path) ? [trackFromEntry(byPath.get(path)!)] : [])));
    if (paths.length > 1) setCountDragImage(event, paths.length);
  };

  const addSelected = (next = false) =>
    playoutService.addToPlaylist(selectedRows.map(trackFromEntry), next ? playoutService.nextInsertIndex() : undefined);

  const add = (entry: LibraryEntry, next = false) =>
    playoutService.addToPlaylist([trackFromEntry(entry)], next ? playoutService.nextInsertIndex() : undefined);

  const addAll = () => {
    if (rows.length > CONFIRM_ADD && !window.confirm(`Add ${rows.length} tracks to the playlist?`)) return;
    playoutService.addToPlaylist(rows.map(trackFromEntry));
  };

  const chooseFolder = (path: string | null) => {
    setView(v => ({ ...v, folder: path }));
    scroller.current?.scrollTo({ top: 0 });
  };

  const header = (column: Column) => (
    <button
      key={column.key}
      type="button"
      onClick={() => setSort(s => ({ key: column.key, asc: s.key === column.key ? !s.asc : column.key !== 'year' }))}
      className={`truncate hover:text-ink ${column.align === 'right' ? 'text-right' : 'text-left'} ${sort.key === column.key ? 'text-ink' : ''}`}
      title={`Sort on ${column.label.toLowerCase()}${sort.key === column.key ? (sort.asc ? ', now ascending' : ', now descending') : ''}`}
    >
      {column.label}{sort.key === column.key ? (sort.asc ? ' ↑' : ' ↓') : ''}
    </button>
  );

  const count = library.scanning
    ? library.progress
      ? `Scanning ${library.progress.done} / ${library.progress.total}…`
      : 'Scanning…'
    : `${rows.length === library.entries.length ? library.entries.length : `${rows.length} of ${library.entries.length}`} tracks`;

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
            title="Add these tracks to the end of the playlist, in this order"
          >
            <ListEnd size={14} /> Add {rows.length}
          </button>
        </div>
      )}

      {selectedRows.length > 1 && (
        <div className="flex min-h-9 items-center gap-2 border-b border-rule bg-raise/50 px-3 py-1 text-sm">
          <span className="text-ink">{selectedRows.length} selected</span>
          <span className="text-xs text-muted">Drag them together, or</span>
          <button type="button" onClick={() => addSelected(true)} className="flex items-center gap-1 rounded px-2 py-0.5 text-ink-2 hover:bg-raise-2 hover:text-ink" title="Add the selected tracks after the loaded items, in this order">
            <ListPlus size={14} /> Play next
          </button>
          <button type="button" onClick={() => addSelected()} className="flex items-center gap-1 rounded px-2 py-0.5 text-ink-2 hover:bg-raise-2 hover:text-ink" title="Add the selected tracks to the end of the playlist, in this order">
            <ListEnd size={14} /> Add to end
          </button>
          <button type="button" onClick={() => setSelection(EMPTY_SELECTION)} className="ml-auto rounded px-2 py-0.5 text-xs text-muted hover:bg-raise-2 hover:text-ink">
            Clear
          </button>
        </div>
      )}

      <div
        className="grid gap-2 border-b border-rule px-3 py-1.5 text-xs uppercase tracking-wide text-muted"
        style={{ gridTemplateColumns: template }}
      >
        <span />
        {columns.map(header)}
        <span />
      </div>

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto" onScroll={e => setScrollTop(e.currentTarget.scrollTop)}>
        {library.error && <div className="px-4 py-2 text-sm text-warn">{library.error}</div>}
        {rows.length === 0 && !library.scanning && (
          <Empty>{query ? 'Nothing matches your search' : folder ? 'No audio in this folder' : 'No audio files found in these folders'}</Empty>
        )}
        <div style={{ height: rows.length * ROW_HEIGHT, position: 'relative' }}>
          {rows.slice(first, last).map((entry, i) => {
            const index = first + i;
            const pre = preview.track?.path === entry.path && preview.playing;
            return (
              <div
                key={entry.path}
                draggable
                onDragStart={event => startDrag(entry, event)}
                onClick={event => select(entry, event)}
                onDoubleClick={() => add(entry)}
                aria-selected={selection.keys.has(entry.path)}
                title={`${entry.path}${entry.album ? `\n${entry.album}` : ''}${entry.genre ? ` · ${entry.genre}` : ''}${entry.year ? ` · ${entry.year}` : ''}${entry.bpm ? ` · ${entry.bpm} BPM` : ''}\nDouble-click to add to the playlist, or drag to a player, the playlist or a cart.\nCtrl+click or Shift+click selects several tracks to drag together.`}
                className={`group absolute inset-x-0 grid cursor-grab select-none items-center gap-2 border-b border-rule/50 px-3 text-sm ${
                  selection.keys.has(entry.path) ? 'bg-raise' : 'hover:bg-raise/60'
                } ${pre ? 'bg-info-soft' : ''}`}
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT, gridTemplateColumns: template }}
              >
                <Artwork path={entry.path} className="h-7 w-7 rounded" iconSize={12} />
                {columns.map(column => (
                  <span
                    key={column.key}
                    className={`truncate ${column.key === 'title' ? 'text-ink' : 'text-ink-2'} ${
                      column.align === 'right' ? 'text-right font-mono tabular-nums' : ''
                    }`}
                  >
                    {cellText(entry, column.key)}
                  </span>
                ))}
                <span className={`flex justify-end ${pre ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    onClick={() => (pre ? void playoutService.previewStop() : void playoutService.previewPlay(trackFromEntry(entry), 0))}
                    title={pre ? 'Stop pre-listen' : 'Pre-listen on the preview output'}
                  >
                    {pre ? <Square size={14} /> : <Headphones size={14} />}
                  </button>
                  <button type="button" className={ICON_BUTTON} onClick={() => onEditMix(trackFromEntry(entry))} title="Mix editor">
                    <SlidersHorizontal size={14} />
                  </button>
                  <button type="button" className={ICON_BUTTON} onClick={() => add(entry, true)} title="Play next (after the loaded items)">
                    <ListPlus size={14} />
                  </button>
                  <button type="button" className={ICON_BUTTON} onClick={() => add(entry)} title="Add to the end of the playlist">
                    <ListEnd size={14} />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <section aria-label="Library" className="flex h-full min-h-[20rem] flex-col rounded-lg border border-rule bg-paper-2">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-center gap-2">
          <LibraryIcon size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">Library</h3>
          <span className="text-sm text-muted">{count}</span>
          {analysis.running && analysis.total > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted" title="Measuring loudness and finding mix points in the background">
              <Loader2 size={12} className="animate-spin" /> Analysing {analysis.done}/{analysis.total}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <div className="mr-1 flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label="Library view">
            {([['list', List, 'All tracks'], ['folders', FolderTree, 'Browse folders']] as const).map(([mode, Icon, label]) => (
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
          <button type="button" className={ICON_BUTTON} onClick={() => void playoutService.rescanLibrary()} disabled={!desktop || library.scanning} title="Rescan folders">
            {library.scanning ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </button>
          <button
            type="button"
            onClick={() => setFoldersOpen(true)}
            disabled={!desktop}
            className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink disabled:opacity-40"
          >
            <FolderPlus size={14} /> Folders
          </button>
        </div>
      </header>

      <div className="relative border-b border-rule px-3 py-2">
        <Search size={14} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            scroller.current?.scrollTo({ top: 0 });
          }}
          placeholder={folder ? 'Search in this folder' : 'Search artist, title, album, genre, year'}
          className="h-9 w-full rounded-md border border-rule bg-raise pl-8 pr-3 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-focus"
          aria-label="Search the library"
        />
      </div>

      {!desktop ? (
        <Empty>The library needs the desktop app: it reads your music folders from disk.</Empty>
      ) : folders.length === 0 ? (
        <Empty>
          <span className="text-ink-2">No music folders yet</span>
          <Button variant="outline" className="mt-2 border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void playoutService.addLibraryFolder()}>
            <FolderPlus size={16} /> Add a folder
          </Button>
        </Empty>
      ) : view.mode === 'folders' ? (
        <div className="flex min-h-0 flex-1">
          <FolderTreeView tree={tree} selected={folder} roots={folders} total={library.entries.length} onChoose={chooseFolder} />
          {list}
        </div>
      ) : (
        list
      )}

      <Dialog open={foldersOpen} onOpenChange={setFoldersOpen}>
        <DialogContent className="border-rule bg-paper-2 text-ink">
          <DialogHeader>
            <DialogTitle>Library folders</DialogTitle>
            <DialogDescription className="text-ink-2">
              Folders are scanned with all their subfolders. Tags (artist, title, album, year, genre, BPM) and length are read
              from the files and cached, so a rescan only reads files that changed.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1">
            {folders.length === 0 && <li className="text-sm text-muted">No folders yet.</li>}
            {folders.map(f => (
              <li key={f} className="flex items-center gap-2 rounded-md border border-rule bg-raise px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono" title={f}>{f}</span>
                <button type="button" className={ICON_BUTTON} onClick={() => void playoutService.removeLibraryFolder(f)} title="Remove folder">
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void playoutService.addLibraryFolder()}>
            <FolderPlus size={16} /> Add folder
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
};

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 py-12 text-center text-sm text-muted">{children}</div>
);

const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

const Breadcrumb: React.FC<{ folder: string | null; roots: string[]; onChoose: (path: string | null) => void }> = ({ folder, roots, onChoose }) => {
  const trail = folder ? folderTrail(folder, roots) : [];
  return (
    <nav aria-label="Folder" className="flex min-w-0 items-center gap-0.5 overflow-hidden">
      <button type="button" onClick={() => onChoose(null)} className={`shrink-0 rounded px-1.5 py-0.5 hover:bg-raise-2 ${folder ? 'text-muted' : 'text-ink'}`}>
        All folders
      </button>
      {trail.map((path, i) => (
        <React.Fragment key={path}>
          <ChevronRight size={12} className="shrink-0 text-muted" />
          <button
            type="button"
            onClick={() => onChoose(path)}
            title={path}
            className={`truncate rounded px-1.5 py-0.5 hover:bg-raise-2 ${i === trail.length - 1 ? 'text-ink' : 'text-muted'} ${i < trail.length - 2 ? 'max-w-24' : ''}`}
          >
            {lastPart(path)}
          </button>
        </React.Fragment>
      ))}
    </nav>
  );
};

const FolderTreeView: React.FC<{
  tree: FolderNode[];
  selected: string | null;
  roots: string[];
  total: number;
  onChoose: (path: string | null) => void;
}> = ({ tree, selected, roots, total, onChoose }) => {
  // Library roots start open, other folders closed; `toggled` holds the ones the user flipped.
  // The folder remembered from last time starts with its parents open.
  const [toggled, setToggled] = useState<Set<string>>(() => new Set(selected ? folderTrail(selected, roots).slice(1, -1) : []));
  const isOpen = (path: string, depth: number) => (depth === 0) !== toggled.has(path);

  const toggle = (path: string) =>
    setToggled(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const row = (node: FolderNode, depth: number): React.ReactNode => {
    const expanded = isOpen(node.path, depth);
    const active = selected === node.path;
    return (
      <li key={node.path}>
        <div
          className={`flex h-7 items-center gap-1 rounded pr-2 text-sm ${active ? 'bg-raise text-ink' : 'text-ink-2 hover:bg-raise/60 hover:text-ink'}`}
          style={{ paddingLeft: depth * 14 + 4 }}
        >
          <button
            type="button"
            onClick={() => toggle(node.path)}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted hover:text-ink ${node.children.length ? '' : 'invisible'}`}
            aria-label={expanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            aria-expanded={expanded}
          >
            <ChevronRight size={13} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onChoose(node.path)}
            onDoubleClick={() => node.children.length && toggle(node.path)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            title={node.path}
          >
            {active ? <FolderOpen size={14} className="shrink-0 text-muted" /> : <Folder size={14} className="shrink-0 text-muted" />}
            <span className="truncate">{depth === 0 ? lastPart(node.name) : node.name}</span>
            <span className="ml-auto shrink-0 pl-1 font-mono text-xs tabular-nums text-muted">{node.count}</span>
          </button>
        </div>
        {expanded && node.children.length > 0 && <ul>{node.children.map(child => row(child, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="w-[38%] min-w-40 max-w-72 shrink-0 overflow-y-auto border-r border-rule p-1.5">
      <button
        type="button"
        onClick={() => onChoose(null)}
        className={`mb-0.5 flex h-7 w-full items-center gap-1.5 rounded px-2 text-sm ${selected === null ? 'bg-raise text-ink' : 'text-ink-2 hover:bg-raise/60 hover:text-ink'}`}
      >
        <LibraryIcon size={14} className="shrink-0 text-muted" />
        <span>All folders</span>
        <span className="ml-auto font-mono text-xs tabular-nums text-muted">{total}</span>
      </button>
      <ul>{tree.map(node => row(node, 0))}</ul>
    </div>
  );
};
