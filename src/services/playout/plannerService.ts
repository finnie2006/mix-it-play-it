import { buildRows } from '@/lib/playout/catalog';
import { FixedMode, PlaylistItem, TrackCues, playWindow } from '@/lib/playout/model';
import {
  DayFormat, DayPlan, HourFormat, HourPlan, PlanBreak, PlannerData, PlannerSettings, Use, dateKey, dayPlanFrom, dayStart, emptyPlanner, planDaySteps, planHour, plannerFrom,
  usesOfBlock,
} from '@/lib/playout/planner';
import { planPlaylist, segueLength } from '@/lib/playout/schedule';
import { CatalogService, catalogService } from './catalogService';
import { adsService } from './adsService';

const SAVE_DELAY_MS = 300;
/** Planning a day stops this often to let the players and the screen go on. */
const STEP_MS = 8;
/** What was on air in this time is looked up in the as-run log, for the rules on titles, artists and the day before. */
const RECENT_MS = 8 * 24 * 3600 * 1000;

const plannerApi = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.planner);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface PlannerState {
  planner: PlannerData;
  /** False until the stored formats have been read: nothing can be edited before that. */
  ready: boolean;
  /** The dates that were planned (null: not read yet). */
  dates: string[] | null;
  /** The last time a day was planned by itself, and what went wrong ('no-format': no day format for it). */
  auto?: { at: number; date: string; problem?: string };
  /** Why the formats could not be read or saved. */
  error?: string;
}

/** The library, the playlist and the players as they are now. */
export interface PlanContext {
  entries: LibraryEntry[];
  playlist: PlaylistItem[];
  /** The players, for when the playlist's items are expected. */
  decks: Parameters<typeof planPlaylist>[1];
  cuesOf: (item: PlaylistItem) => TrackCues;
  now?: number;
}

export interface PlanRequest extends PlanContext {
  format: HourFormat;
  start: number;
  until: number;
  fixed?: FixedMode;
}

export interface DayRequest extends PlanContext {
  date: string;
  day: DayFormat;
  /** Blocks of today that start later than this are planned again; the rest stays. */
  after?: number;
}

/** The format planner's formats and settings, and planning with them. */
export class PlannerService {
  private state: PlannerState = { planner: emptyPlanner(), ready: false, dates: null };
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** What each planned day plays: read once, with six months planned that is a lot to read for every day. */
  private dayUses = new Map<string, Use[]>();
  /** A backup was put back: nothing may overwrite it until the window reloads. */
  private frozen = false;

  constructor(private catalog: CatalogService) {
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

  private set(change: Partial<PlannerState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }

  load(): Promise<void> {
    const api = plannerApi();
    if (!api) return Promise.resolve();
    this.loading ??= api.load().then(
      raw => {
        this.set({ planner: plannerFrom(raw), ready: true, error: undefined });
        return this.refreshDates();
      },
      error => {
        this.loading = null;
        this.set({ error: messageOf(error) });
      },
    );
    return this.loading;
  }

  private commit(change: Partial<PlannerData>) {
    if (!this.state.ready || this.frozen) return;
    this.set({ planner: { ...this.state.planner, ...change } });
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  private flush() {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.frozen) return;
    void plannerApi()?.save(this.state.planner).then(
      () => this.state.error && this.set({ error: undefined }),
      error => this.set({ error: messageOf(error) }),
    );
  }

  /** Adds a format, or replaces the one with the same id. */
  saveFormat(format: HourFormat) {
    const { formats } = this.state.planner;
    this.commit({ formats: formats.some(f => f.id === format.id) ? formats.map(f => (f.id === format.id ? format : f)) : [...formats, format] });
  }

  removeFormat(id: string) {
    this.commit({ formats: this.state.planner.formats.filter(format => format.id !== id) });
  }

  setSettings(settings: PlannerSettings) {
    this.commit({ settings });
  }

  /** Adds a day format, or replaces the one with the same id. */
  saveDayFormat(day: DayFormat) {
    const { days } = this.state.planner;
    this.commit({ days: days.some(d => d.id === day.id) ? days.map(d => (d.id === day.id ? day : d)) : [...days, day] });
  }

  removeDayFormat(id: string) {
    const { days, weekdays } = this.state.planner;
    this.commit({ days: days.filter(day => day.id !== id), weekdays: weekdays.map(day => (day === id ? null : day)) });
  }

  /** The day format of a weekday (Monday: 0). */
  setWeekday(weekday: number, dayId: string | null) {
    this.commit({ weekdays: this.state.planner.weekdays.map((day, i) => (i === weekday ? dayId : day)) });
  }

  setOptions(options: Partial<Pick<PlannerData, 'play' | 'autoPlan'>>) {
    this.commit(options);
  }

  // ---------- planned days ----------

  private async refreshDates() {
    try {
      const dates = await plannerApi()?.days();
      if (dates) this.set({ dates });
    } catch (error) {
      console.warn('Could not list the planned days:', error);
    }
  }

  async loadDay(date: string): Promise<DayPlan | null> {
    const raw = await plannerApi()?.loadDay(date);
    const plan = dayPlanFrom(raw);
    return plan?.date === date ? plan : null;
  }

  noteAuto(auto: NonNullable<PlannerState['auto']>) {
    this.set({ auto });
  }

  async deleteDay(date: string) {
    this.dayUses.delete(date);
    await plannerApi()?.deleteDay(date);
    await this.refreshDates();
  }

  // ---------- planning ----------

  /** Everything known to have been or to come on air, apart from what is planned now. */
  private async uses({ entries, playlist, decks, cuesOf, now = Date.now() }: PlanContext, except?: string): Promise<Use[]> {
    const uses: Use[] = [];
    // Longer ago than the log that is read: only the last time of each file
    const { stats } = this.catalog.getState();
    for (const entry of entries) {
      const played = stats[entry.path];
      if (played) uses.push({ at: played.last, path: entry.path, artist: entry.artist, title: entry.title });
    }
    uses.push(...await plannerApi()!.recent(now - RECENT_MS));
    const plan = planPlaylist(playlist, decks, cuesOf, now);
    const playing = new Set(decks.filter(deck => deck.playing).map(deck => deck.itemId));
    for (const item of playlist) {
      if (item.played) continue;
      // Behind an item of unknown length: some time after that
      const at = playing.has(item.id) ? now : plan.starts.get(item.id) ?? plan.end ?? now;
      uses.push({ at, path: item.path, artist: item.artist, title: item.title });
    }
    // Other days that were planned; what was planned and did not play does not count
    for (const date of await plannerApi()!.days()) {
      if (date === except || (dayStart(date, 1) ?? 0) <= now) continue;
      let own = this.dayUses.get(date);
      if (!own) {
        own = ((await this.loadDay(date))?.blocks ?? []).flatMap(usesOfBlock);
        this.dayUses.set(date, own);
      }
      for (const use of own) if (use.at > now) uses.push(use);
    }
    return uses;
  }

  /** What every kind of planning needs. */
  private async prepare(context: PlanContext, except?: string) {
    await Promise.all([this.load(), this.catalog.load()]);
    // Without the labels and hours of the tracks the choice would be wrong
    const { catalog, ready, error } = this.catalog.getState();
    if (!plannerApi() || !ready) throw new Error(error ?? 'The music database is not available');
    const named = context.entries.map(entry => this.catalog.named(entry));
    return {
      rows: buildRows(context.entries, catalog, this.catalog.getState().stats),
      uses: await this.uses({ ...context, entries: named }, except),
      settings: this.state.planner.settings,
      lengthOf: (item: PlaylistItem) => {
        const cues = context.cuesOf(item);
        return playWindow(cues, item.duration).end === undefined ? undefined : segueLength(cues, item.duration);
      },
    };
  }

  /** The commercial blocks from one moment to another; none when they cannot be read. */
  private async breaks(start: number, until: number): Promise<PlanBreak[]> {
    const dates = [...new Set([dateKey(start), dateKey(until)])];
    try {
      return (await Promise.all(dates.map(date => adsService.breaksFor(date)))).flat();
    } catch (error) {
      console.warn('Planner: no commercials', error);
      return [];
    }
  }

  /** Chooses the tracks for an hour, around the commercial blocks. Nothing is put in the playlist. */
  async plan(request: PlanRequest): Promise<HourPlan> {
    const { format, start, until, fixed } = request;
    return planHour({ format, start, until, fixed, breaks: await this.breaks(start, until), ...await this.prepare(request) });
  }

  /** Plans a date and saves it. */
  async planDay(request: DayRequest): Promise<DayPlan> {
    const { date, day, after, now = Date.now() } = request;
    const known = await this.prepare(request, date);
    const keep = after === undefined ? [] : (await this.loadDay(date))?.blocks;
    const start = dayStart(date) ?? now;
    const breaks = await this.breaks(start, start);
    const steps = planDaySteps({ date, day, after, keep, now, breaks, formats: this.state.planner.formats, ...known });
    let step = steps.next();
    let since = performance.now();
    while (!step.done) {
      if (performance.now() - since > STEP_MS) {
        await new Promise(resolve => setTimeout(resolve));
        since = performance.now();
      }
      step = steps.next();
    }
    if (!step.value.blocks.some(block => block.items.length)) throw new Error('Nothing could be planned');
    await plannerApi()!.saveDay(date, step.value);
    this.dayUses.delete(date);
    await this.refreshDates();
    return step.value;
  }

  // ---------- backup ----------

  async backup(): Promise<PlannerData | null> {
    await this.load();
    return this.state.ready ? this.state.planner : null;
  }

  /** Puts a backup's formats back. The window has to reload after this. */
  async restore(raw: object) {
    const api = plannerApi();
    if (!api) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    await api.save(plannerFrom(raw));
    this.frozen = true;
  }
}

export const plannerService = new PlannerService(catalogService);
