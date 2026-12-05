import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DayPlan, PlannedBlock } from '@/lib/playout/planner';
import type { PlannerService } from './plannerService';
import type { PlayoutService } from './playoutService';

vi.stubGlobal('window', { addEventListener: () => {}, electronAPI: {} });
const { PlanRunner } = await import('./planRunner');

const at = (h: number, m = 0, day = 2) => new Date(2026, 11, day, h, m).getTime();
const MIN = 60_000;
const block = (start: number): PlannedBlock => ({
  start, until: start + 60 * MIN, mode: 'hard', formatId: 'f', formatName: 'F', skipped: [],
  items: Array.from({ length: 12 }, (_, i) => ({
    at: start + i * 5 * MIN, length: 300, lineId: 'l', lineNumber: 1,
    item: { id: `${start}-${i}`, title: `t${i}`, path: `/t${i}.mp3`, duration: 300, ...(i === 0 ? { fixedTime: '14:00:00', fixedMode: 'hard' as const } : {}) },
  })),
});
const dayPlan = (date: string, ...blocks: PlannedBlock[]): DayPlan => ({ version: 1, date, dayName: 'D', plannedAt: 0, blocks });

const setup = (plans: Record<string, DayPlan>, options: { play?: boolean; automation?: boolean; upcoming?: boolean; autoPlan?: boolean; weekdays?: Array<string | null> } = {}) => {
  const own = { play: true, automation: true, upcoming: false, autoPlan: false, weekdays: Array(7).fill('d'), ...options };
  const day = { id: 'd', name: 'D', entries: [] };
  const planner = {
    getState: () => ({ ready: true, planner: { play: own.play, autoPlan: own.autoPlan, weekdays: own.weekdays, days: [day] } }),
    loadDay: vi.fn(async (date: string) => plans[date] ?? null),
    planDay: vi.fn(async ({ date }: { date: string }) => { plans[date] = dayPlan(date); }),
    noteAuto: vi.fn(),
  };
  const playout = {
    getSettings: () => ({ automation: own.automation }),
    getSnapshot: () => ({ library: { entries: [] }, settings: { playlist: [] }, deckIds: [], decks: {} }),
    getCues: () => ({}),
    hasUpcoming: () => own.upcoming,
    clearPassedPlanTimes: vi.fn(),
    addPlanned: vi.fn(),
  };
  const make = () => new PlanRunner(planner as unknown as PlannerService, playout as unknown as PlayoutService);
  return { planner, playout, own, make, runner: make() };
};

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('feeding automation', () => {
  it('puts an hour in half an hour ahead, once', async () => {
    const { runner, playout } = setup({ '2026-12-02': dayPlan('2026-12-02', block(at(14)), block(at(15))) });
    await runner.tick(at(13, 29));
    expect(playout.addPlanned).not.toHaveBeenCalled();
    await runner.tick(at(13, 30));
    await runner.tick(at(13, 31));
    expect(playout.addPlanned).toHaveBeenCalledTimes(1);
    const [items, start] = playout.addPlanned.mock.lastCall!;
    expect(start).toBe(at(14));
    expect(items).toHaveLength(12);
    expect(items[0]).toMatchObject({ path: '/t0.mp3', fixedTime: '14:00:00' });
    expect(items[0].id).not.toBe(`${at(14)}-0`);
    await runner.tick(at(14, 30));
    expect(playout.addPlanned.mock.lastCall![1]).toBe(at(15));
  });

  it('puts in the commercials as they are booked now', async () => {
    const { planner, playout } = setup({ '2026-12-02': dayPlan('2026-12-02', block(at(14))) });
    const freshen = vi.fn(async (planned: PlannedBlock) => ({ ...planned, items: planned.items.slice(0, 2) }));
    const runner = new PlanRunner(planner as unknown as PlannerService, playout as unknown as PlayoutService, { freshen });
    await runner.tick(at(13, 30));
    expect(freshen).toHaveBeenCalledTimes(1);
    expect(playout.addPlanned.mock.lastCall![0]).toHaveLength(2);
  });

  it('puts the hour in as planned when the commercials cannot be read', async () => {
    const { planner, playout } = setup({ '2026-12-02': dayPlan('2026-12-02', block(at(14))) });
    const runner = new PlanRunner(planner as unknown as PlannerService, playout as unknown as PlayoutService, { freshen: async () => { throw new Error('disk'); } });
    await runner.tick(at(13, 30));
    expect(playout.addPlanned.mock.lastCall![0]).toHaveLength(12);
  });

  it('does not put it in again after a restart', async () => {
    const { runner, make, playout } = setup({ '2026-12-02': dayPlan('2026-12-02', block(at(14))) });
    await runner.tick(at(13, 45));
    await make().tick(at(13, 46));
    expect(playout.addPlanned).toHaveBeenCalledTimes(1);
  });

  it('goes on halfway the hour with what is due, when nothing else is to come', async () => {
    const plans = { '2026-12-02': dayPlan('2026-12-02', block(at(14))) };
    const { runner, playout, own } = setup(plans, { upcoming: true });
    await runner.tick(at(14, 20));
    expect(playout.addPlanned).not.toHaveBeenCalled();
    own.upcoming = false;
    await runner.tick(at(14, 21));
    expect(playout.addPlanned.mock.lastCall![0].map((item: { title: string }) => item.title)).toEqual(['t4', 't5', 't6', 't7', 't8', 't9', 't10', 't11']);
    await runner.tick(at(14, 22));
    expect(playout.addPlanned).toHaveBeenCalledTimes(1);
  });

  it('takes the first hour of tomorrow before midnight', async () => {
    const { runner, playout } = setup({ '2026-12-03': dayPlan('2026-12-03', block(at(0, 0, 3))) });
    await runner.tick(at(23, 40));
    expect(playout.addPlanned.mock.lastCall![1]).toBe(at(0, 0, 3));
  });

  it('does nothing without automation, or when planned hours are off', async () => {
    const plans = { '2026-12-02': dayPlan('2026-12-02', block(at(14))) };
    for (const options of [{ automation: false }, { play: false }]) {
      const { runner, playout } = setup(plans, options);
      await runner.tick(at(13, 50));
      expect(playout.addPlanned).not.toHaveBeenCalled();
    }
  });
});

describe('the safety net of 23:45', () => {
  it('plans tomorrow from 23:45 on when it is not there', async () => {
    const { runner, planner } = setup({}, { autoPlan: true });
    await runner.tick(at(23, 44));
    expect(planner.planDay).not.toHaveBeenCalled();
    await runner.tick(at(23, 45));
    expect(planner.planDay).toHaveBeenCalledTimes(1);
    expect(planner.planDay.mock.lastCall![0]).toMatchObject({ date: '2026-12-03', day: { id: 'd' } });
    expect(planner.noteAuto).toHaveBeenLastCalledWith({ at: at(23, 45), date: '2026-12-03' });
    await runner.tick(at(23, 50));
    expect(planner.planDay).toHaveBeenCalledTimes(1);
  });

  it('leaves a planned day alone, and does nothing when off', async () => {
    const planned = setup({ '2026-12-03': dayPlan('2026-12-03') }, { autoPlan: true });
    await planned.runner.tick(at(23, 50));
    expect(planned.planner.planDay).not.toHaveBeenCalled();
    const off = setup({});
    await off.runner.tick(at(23, 50));
    expect(off.planner.planDay).not.toHaveBeenCalled();
  });

  it('tries again when it failed, not more than once a minute, and says why', async () => {
    const { runner, planner } = setup({}, { autoPlan: true });
    planner.planDay.mockRejectedValueOnce(new Error('empty'));
    await runner.tick(at(23, 45));
    expect(planner.noteAuto).toHaveBeenLastCalledWith({ at: at(23, 45), date: '2026-12-03', problem: 'empty' });
    await runner.tick(at(23, 45) + 10_000);
    expect(planner.planDay).toHaveBeenCalledTimes(1);
    await runner.tick(at(23, 46));
    expect(planner.planDay).toHaveBeenCalledTimes(2);
  });

  it('says when there is no day format', async () => {
    const { runner, planner } = setup({}, { autoPlan: true, weekdays: Array(7).fill(null) });
    await runner.tick(at(23, 45));
    expect(planner.noteAuto).toHaveBeenLastCalledWith(expect.objectContaining({ problem: 'no-format' }));
  });
});
