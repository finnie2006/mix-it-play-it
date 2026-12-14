import { DayPlan, PlannedBlock, dateKey, dayFormatOf, dayStart, itemsFrom } from '@/lib/playout/planner';
import { fromSavedItems, toSavedItems } from '@/lib/playout/savedPlaylist';
import { PlanContext, PlannerService, plannerService } from './plannerService';
import { AdsService, adsService } from './adsService';
import { PlayoutService, playoutService } from './playoutService';
import { eventLog } from '../eventLogService';

const TICK_MS = 10_000;
/** A block goes into the playlist this long before it starts. */
const AHEAD_MS = 30 * 60 * 1000;
const LOADED_KEY = 'planner-loaded';
/** The safety net: from this time on, tomorrow is planned when it has not been. */
const NIGHT_MINUTES = 23 * 60 + 45;
const RETRY_MS = 60_000;

const numberFrom = (key: string) => {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};

/** Plays the planned days: puts each hour in the playlist in time, and plans tomorrow when nobody did. */
export class PlanRunner {
  private timer: ReturnType<typeof setInterval> | undefined;
  private busy = false;
  /** Start of the newest block that was put in the playlist. */
  private loadedUntil = numberFrom(LOADED_KEY);
  private lastTry = 0;

  constructor(private planner: PlannerService, private playout: PlayoutService, private ads?: Pick<AdsService, 'freshen'>) {}

  start() {
    if (this.timer || typeof window === 'undefined' || !window.electronAPI?.planner) return;
    void this.planner.load();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  /** Blocks up to this moment stay as they are when today is planned again. */
  keepUntil(now = Date.now()) {
    return Math.max(now, this.loadedUntil);
  }

  /** The library, the playlist and the players, for planning. */
  context(now = Date.now()): PlanContext {
    const snapshot = this.playout.getSnapshot();
    return {
      now,
      entries: snapshot.library.entries,
      playlist: snapshot.settings.playlist,
      decks: snapshot.deckIds.map(id => ({ itemId: snapshot.decks[id].item?.id ?? null, playing: snapshot.decks[id].status === 'playing', position: snapshot.decks[id].position })),
      cuesOf: item => this.playout.getCues(item),
    };
  }

  async tick(now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      const { planner, ready } = this.planner.getState();
      if (!ready) return;
      this.playout.clearPassedPlanTimes(now);
      if (planner.play && this.playout.getSettings().automation) await this.feed(now);
      if (planner.autoPlan) await this.planTonight(now);
    } catch (error) {
      console.warn('Planner:', error);
    } finally {
      this.busy = false;
    }
  }

  /** Puts the blocks that are due in the playlist. */
  private async feed(now: number) {
    // The clock was set back: start over
    if (this.loadedUntil > now + 2 * AHEAD_MS) this.loadedUntil = 0;
    for (const date of [dateKey(now), dateKey(now + AHEAD_MS)].filter((d, i, all) => all.indexOf(d) === i)) {
      const plan = await this.planner.loadDay(date);
      for (const block of plan?.blocks ?? []) {
        if (block.start <= this.loadedUntil || block.start > now + AHEAD_MS || block.until <= now) continue;
        const current = block.start <= now;
        // Halfway an hour: only when there is nothing else to play
        if (current && this.playout.hasUpcoming()) continue;
        await this.put(block, now);
      }
    }
  }

  private async put(planned: PlannedBlock, now: number) {
    // The commercials as they are booked now, also those booked after the day was planned
    const block = this.ads ? await this.ads.freshen(planned).catch(error => {
      console.warn('Planner: commercials not refreshed', error);
      return planned;
    }) : planned;
    this.loadedUntil = block.start;
    try {
      localStorage.setItem(LOADED_KEY, String(block.start));
    } catch {
      // Only means it may be put in again after a restart
    }
    // Copies with ids of their own
    const items = fromSavedItems(toSavedItems(itemsFrom(block, now)));
    if (!items.length) return;
    this.playout.addPlanned(items, block.start);
    const start = new Date(block.start);
    eventLog.add({
      kind: 'auto',
      level: 'info',
      key: 'log.planned',
      params: { time: `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`, count: items.length },
    });
  }

  /** From 23:45 on: plans tomorrow when that has not been done. */
  private async planTonight(now: number) {
    const date = new Date(now);
    if (date.getHours() * 60 + date.getMinutes() < NIGHT_MINUTES || now - this.lastTry < RETRY_MS) return;
    const tomorrow = dateKey(dayStart(dateKey(now), 1)!);
    const existing: DayPlan | null = await this.planner.loadDay(tomorrow);
    if (existing) return;
    this.lastTry = now;
    const day = dayFormatOf(this.planner.getState().planner, tomorrow);
    if (!day) {
      this.planner.noteAuto({ at: now, date: tomorrow, problem: 'no-format' });
      return;
    }
    try {
      await this.planner.planDay({ ...this.context(now), date: tomorrow, day });
      this.planner.noteAuto({ at: now, date: tomorrow });
    } catch (error) {
      this.planner.noteAuto({ at: now, date: tomorrow, problem: error instanceof Error ? error.message : String(error) });
    }
  }
}

export const planRunner = new PlanRunner(plannerService, playoutService, adsService);
