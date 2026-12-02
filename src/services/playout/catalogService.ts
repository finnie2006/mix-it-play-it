import { getLanguage } from '@/i18n/i18n';
import {
  Catalog, LabelColumn, MetaChange, PlayStats, Preset, applyChange, applyNames, artistKey, catalogFrom, emptyCatalog, findMoved,
} from '@/lib/playout/catalog';

const SAVE_DELAY_MS = 300;

const catalogApi = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.catalog);

export interface CatalogState {
  catalog: Catalog;
  stats: Record<string, PlayStats>;
  /** False until the stored catalog has been read: nothing can be edited before that. */
  ready: boolean;
  /** Why the catalog could not be read or saved. */
  error?: string;
}

/** The music database: what is stored with the tracks in the library, and when they were on air. */
export class CatalogService {
  private state: CatalogState = { catalog: emptyCatalog(getLanguage()), stats: {}, ready: false };
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** A backup was put back: nothing may overwrite it until the window reloads. */
  private frozen = false;

  constructor() {
    // Edits made just before closing
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => this.flush());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  private set(change: Partial<CatalogState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }

  /** Reads the catalog and the play history (once). */
  load(): Promise<void> {
    const api = catalogApi();
    if (!api) return Promise.resolve();
    this.loading ??= api.load().then(
      raw => {
        this.set({ catalog: raw ? catalogFrom(raw, getLanguage()) : emptyCatalog(getLanguage()), ready: true });
        void api.playStats().then(
          stored => {
            // What went on air while this was read
            const stats = { ...stored };
            for (const [path, played] of Object.entries(this.state.stats)) {
              const before = stats[path];
              stats[path] = before && before.last >= played.last ? before : { last: played.last, count: (before?.count ?? 0) + played.count };
            }
            this.set({ stats });
          },
          error => console.warn('Could not read the play history:', error),
        );
      },
      error => {
        this.loading = null;
        this.set({ error: error instanceof Error ? error.message : String(error) });
      },
    );
    return this.loading;
  }

  private commit(change: Partial<Catalog>) {
    if (!this.state.ready || this.frozen) return;
    this.set({ catalog: { ...this.state.catalog, ...change } });
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  private flush() {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.frozen) return;
    void catalogApi()?.save(this.state.catalog).then(
      () => this.state.error && this.set({ error: undefined }),
      error => this.set({ error: error instanceof Error ? error.message : String(error) }),
    );
  }

  // ---------- tracks ----------

  /** Changes tracks: the same change for each, or one per path. */
  changeTracks(entries: LibraryEntry[], change: MetaChange | Map<string, MetaChange>) {
    const tracks = { ...this.state.catalog.tracks };
    for (const entry of entries) {
      const own = change instanceof Map ? change.get(entry.path) : change;
      if (!own) continue;
      const meta = applyChange(tracks[entry.path], own);
      if (meta) tracks[entry.path] = { ...meta, file: { size: entry.size, duration: entry.duration } };
      else delete tracks[entry.path];
    }
    this.commit({ tracks });
  }

  /** null: no separation. */
  setArtistSeparation(artist: string, separation: number | null) {
    const key = artistKey(artist);
    if (!key) return;
    const artists = { ...this.state.catalog.artists };
    if (separation === null) delete artists[key];
    else artists[key] = { separation };
    this.commit({ artists });
  }

  /** The entry with the corrected names from the database. */
  named(entry: LibraryEntry): LibraryEntry {
    return applyNames(entry, this.state.catalog.tracks[entry.path]);
  }

  // ---------- labels & presets ----------

  setColumns(columns: LabelColumn[]) {
    this.commit({ columns });
  }

  /** Replaces a preset with the same name. */
  savePreset(preset: Preset) {
    const others = this.state.catalog.presets.filter(p => p.id !== preset.id && p.name.toLowerCase() !== preset.name.toLowerCase());
    this.commit({ presets: [...others, preset].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })) });
  }

  removePreset(id: string) {
    this.commit({ presets: this.state.catalog.presets.filter(preset => preset.id !== id) });
  }

  // ---------- library & air ----------

  /** After a scan: data of files that were moved or whose folder was renamed goes along. */
  async followMovedFiles(entries: LibraryEntry[]) {
    const checkFiles = typeof window === 'undefined' ? undefined : window.electronAPI?.playout?.checkFiles;
    await this.load();
    if (!checkFiles || !this.state.ready) return;
    const here = new Set(entries.map(entry => entry.path));
    const absent = Object.keys(this.state.catalog.tracks).filter(path => !here.has(path));
    if (!absent.length) return;
    // Not merely outside the library folders: really gone (the check takes 5000 files at a time)
    const lost: string[] = [];
    for (let i = 0; i < absent.length; i += 5000) lost.push(...await checkFiles(absent.slice(i, i + 5000)));
    const moved = findMoved(this.state.catalog.tracks, lost, entries);
    if (!moved.size) return;
    const tracks = { ...this.state.catalog.tracks };
    for (const [from, to] of moved) {
      if (tracks[to] || !tracks[from]) continue;
      tracks[to] = tracks[from];
      delete tracks[from];
    }
    this.commit({ tracks });
  }

  /** A file went on air. */
  notePlayed(path: string, at: number) {
    const before = this.state.stats[path];
    this.set({ stats: { ...this.state.stats, [path]: { last: Math.max(before?.last ?? 0, at), count: (before?.count ?? 0) + 1 } } });
  }

  // ---------- backup ----------

  async backup(): Promise<Catalog | null> {
    await this.load();
    return this.state.ready ? this.state.catalog : null;
  }

  /** Puts a backup's catalog back. The window has to reload after this. */
  async restore(raw: object) {
    const api = catalogApi();
    if (!api) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    await api.save(catalogFrom(raw, getLanguage()));
    this.frozen = true;
  }
}

export const catalogService = new CatalogService();
