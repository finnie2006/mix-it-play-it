/**
 * Library helpers: sorting, searching and the folder tree. Pure, so they can be
 * tested without the desktop app.
 */

export type LibrarySortKey = 'artist' | 'title' | 'album' | 'genre' | 'year' | 'bpm' | 'duration';

export interface LibrarySort {
  key: LibrarySortKey;
  asc: boolean;
}

type Entry = Pick<LibraryEntry, 'path' | 'title' | 'artist' | 'album' | 'genre' | 'year' | 'duration'> & { bpm?: number | null };

const textCompare = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/**
 * Sorts entries on a column. Entries without a value (no year, no tag) always go
 * last, in both directions: sorting on year descending shows the newest first,
 * not a page of unknown years. Ties are broken on artist, then title.
 */
export const sortEntries = <T extends Entry>(entries: T[], sort: LibrarySort): T[] => {
  const dir = sort.asc ? 1 : -1;
  const value = (e: T): string | number | null => {
    const v = e[sort.key];
    if (v === null || v === undefined || v === '' || v === 0) return null;
    return v;
  };
  return [...entries].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) {
      if (va !== vb) return va === null ? 1 : -1;
    } else {
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : textCompare(String(va), String(vb));
      if (c) return c * dir;
    }
    return textCompare(a.artist, b.artist) || textCompare(a.title, b.title);
  });
};

/** Entries matching every word of the query in artist, title, album, genre or year. */
export const searchEntries = <T extends Entry>(entries: T[], query: string): T[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter(e => {
    const hay = `${e.artist} ${e.title} ${e.album} ${e.genre} ${e.year ?? ''}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
};

/** The separator a path uses ("\" on Windows, "/" elsewhere). */
export const separatorOf = (path: string) => (path.includes('\\') && !path.includes('/') ? '\\' : '/');

const trimEnd = (path: string) => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path);

/** True when `path` is inside `folder` (at any depth). */
export const isInFolder = (path: string, folder: string) => {
  const base = trimEnd(folder);
  return path.startsWith(base) && (path[base.length] === '/' || path[base.length] === '\\');
};

export interface FolderNode {
  /** Folder name (the full path for a library root). */
  name: string;
  path: string;
  /** Tracks in this folder and all its subfolders. */
  count: number;
  children: FolderNode[];
}

/**
 * The library's folders as a tree, one root per library folder. Only folders
 * that hold audio (directly or further down) appear.
 */
export const buildFolderTree = (entries: Pick<LibraryEntry, 'path'>[], roots: string[]): FolderNode[] => {
  const nodes = roots.map(root => ({ name: trimEnd(root), path: trimEnd(root), count: 0, map: new Map<string, MutableNode>() }));
  // Longest root first, so a library folder inside another one gets its own files
  const byLength = [...nodes].sort((a, b) => b.path.length - a.path.length);
  for (const entry of entries) {
    const root = byLength.find(r => isInFolder(entry.path, r.path));
    if (!root) continue;
    const sep = separatorOf(root.path);
    const parts = entry.path.slice(root.path.length + 1).split(/[\\/]/);
    parts.pop(); // the file itself
    root.count++;
    let level = root.map;
    let path = root.path;
    for (const part of parts) {
      path = `${path}${sep}${part}`;
      let node = level.get(part);
      if (!node) {
        node = { name: part, path, count: 0, map: new Map() };
        level.set(part, node);
      }
      node.count++;
      level = node.map;
    }
  }
  return nodes.map(freeze);
};

interface MutableNode {
  name: string;
  path: string;
  count: number;
  map: Map<string, MutableNode>;
}

const freeze = (node: MutableNode): FolderNode => ({
  name: node.name,
  path: node.path,
  count: node.count,
  children: [...node.map.values()].sort((a, b) => textCompare(a.name, b.name)).map(freeze),
});

/** Folder path → the path of each folder above it, down to it (for a breadcrumb or to expand the tree). */
export const folderTrail = (path: string, roots: string[]): string[] => {
  const root = roots
    .map(trimEnd)
    .filter(r => r === path || isInFolder(path, r))
    .sort((a, b) => b.length - a.length)[0];
  if (!root) return [path];
  const sep = separatorOf(root);
  const trail = [root];
  let current = root;
  for (const part of path.slice(root.length + 1).split(/[\\/]/).filter(Boolean)) {
    current = `${current}${sep}${part}`;
    trail.push(current);
  }
  return trail;
};
