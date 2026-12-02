import React, { useState } from 'react';
import { ChevronRight, Folder, FolderOpen, Library as LibraryIcon, Tags } from 'lucide-react';
import { FolderNode, folderTrail } from '@/lib/playout/library';
import { useT } from '@/i18n/useT';
import type { Point } from './menus';

const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;

export const Breadcrumb: React.FC<{ folder: string | null; roots: string[]; onChoose: (path: string | null) => void }> = ({ folder, roots, onChoose }) => {
  const t = useT();
  const trail = folder ? folderTrail(folder, roots) : [];
  return (
    <nav aria-label={t('lib.folderNav')} className="flex min-w-0 items-center gap-0.5 overflow-hidden">
      <button type="button" onClick={() => onChoose(null)} className={`shrink-0 rounded px-1.5 py-0.5 hover:bg-raise-2 ${folder ? 'text-muted' : 'text-ink'}`}>
        {t('lib.allFolders')}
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

export const FolderTreeView: React.FC<{
  tree: FolderNode[];
  selected: string | null;
  roots: string[];
  total: number;
  onChoose: (path: string | null) => void;
  /** Edits every track in a folder; null: not possible yet. */
  onEdit: ((path: string) => void) | null;
  onMenu: (path: string, at: Point) => void;
}> = ({ tree, selected, roots, total, onChoose, onEdit, onMenu }) => {
  // Library roots start open, other folders closed; `toggled` holds the ones the user flipped.
  // The folder remembered from last time starts with its parents open.
  const t = useT();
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
          onContextMenu={event => {
            event.preventDefault();
            onMenu(node.path, { x: event.clientX, y: event.clientY });
          }}
          className={`group flex h-7 items-center gap-1 rounded pr-2 text-sm ${active ? 'bg-raise text-ink' : 'text-ink-2 hover:bg-raise/60 hover:text-ink'}`}
          style={{ paddingLeft: depth * 14 + 4 }}
        >
          <button
            type="button"
            onClick={() => toggle(node.path)}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted hover:text-ink ${node.children.length ? '' : 'invisible'}`}
            aria-label={expanded ? t('lib.collapse', { name: node.name }) : t('lib.expand', { name: node.name })}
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
          <button
            type="button"
            onClick={() => onEdit?.(node.path)}
            disabled={!onEdit}
            className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-muted hover:text-ink focus-visible:flex group-focus-within:flex group-hover:flex"
            title={t('lib.editFolder', { name: lastPart(node.name) })}
            aria-label={t('lib.editFolder', { name: lastPart(node.name) })}
          >
            <Tags size={13} />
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
        <span>{t('lib.allFolders')}</span>
        <span className="ml-auto font-mono text-xs tabular-nums text-muted">{total}</span>
      </button>
      <ul>{tree.map(node => row(node, 0))}</ul>
    </div>
  );
};
