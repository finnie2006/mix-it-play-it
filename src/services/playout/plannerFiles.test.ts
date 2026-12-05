import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { deleteDay, listDays, loadDay, saveDay } from '../../../electron/plannerFiles.js';

let dir = '';
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'mipi-days-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
const NOW = new Date('2026-12-02T12:00:00Z').getTime();

describe('planned days', () => {
  it('are saved, listed, read and deleted by date', async () => {
    const days = join(dir, 'days');
    expect(await listDays(days)).toEqual([]);
    expect(await loadDay(days, '2026-12-03')).toBeNull();
    await saveDay(days, '2026-12-03', { date: '2026-12-03', blocks: [] }, NOW);
    await saveDay(days, '2026-12-02', { date: '2026-12-02', blocks: [1] }, NOW);
    expect(await listDays(days)).toEqual(['2026-12-02', '2026-12-03']);
    expect(await loadDay(days, '2026-12-02')).toEqual({ date: '2026-12-02', blocks: [1] });
    await deleteDay(days, '2026-12-02');
    await deleteDay(days, '2026-12-02');
    expect(await listDays(days)).toEqual(['2026-12-03']);
  });
  it('only go by a date, and a plan of that date', async () => {
    for (const date of ['../x', '2026-12-3', '', null]) await expect(saveDay(dir, date, { date })).rejects.toThrow();
    await expect(loadDay(dir, '../../etc/passwd')).rejects.toThrow();
    await expect(deleteDay(dir, '..')).rejects.toThrow();
    await expect(saveDay(dir, '2026-12-03', { date: '2026-12-04' })).rejects.toThrow();
  });
  it('are as good as not planned when damaged, and go after 60 days', async () => {
    await writeFile(join(dir, '2026-12-01.json'), '{"da');
    expect(await loadDay(dir, '2026-12-01')).toBeNull();
    await writeFile(join(dir, '2026-09-01.json'), '{}');
    await writeFile(join(dir, 'other.txt'), '');
    await saveDay(dir, '2026-12-03', { date: '2026-12-03' }, NOW);
    expect(await listDays(dir)).toEqual(['2026-12-01', '2026-12-03']);
  });
  it('can be kept longer', async () => {
    await writeFile(join(dir, '2026-09-01.json'), '{}');
    await writeFile(join(dir, '2025-10-01.json'), '{}');
    await saveDay(dir, '2026-12-03', { date: '2026-12-03' }, NOW, 400);
    expect(await listDays(dir)).toEqual(['2026-09-01', '2026-12-03']);
  });
});
