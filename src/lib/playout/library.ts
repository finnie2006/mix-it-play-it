/**
 * The library's folder tree. Pure, so it can be tested without the desktop app.
 * Searching, sorting and filtering: see catalog.ts.
 */

const textCompare = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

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
