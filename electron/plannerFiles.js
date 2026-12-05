// The planned days on disk: one JSON file per date. No Electron specifics: tested on its own.
import { promises as fsp } from 'fs';
import { join } from 'path';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;
/** Days this many days old are removed. */
export const KEEP_DAYS = 60;

const fileOf = (dir, date) => {
  if (typeof date !== 'string' || !DATE.test(date)) throw new Error('Not a date');
  return join(dir, `${date}.json`);
};

/** The dates that were planned, oldest first. */
export async function listDays(dir) {
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names.flatMap(name => FILE.exec(name)?.[1] ?? []).sort();
}

/** A planned day; null when that date was not planned. */
export async function loadDay(dir, date) {
  let text;
  try {
    text = await fsp.readFile(fileOf(dir, date), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    // Damaged: as if it was not planned, so it can be planned again
    return null;
  }
}

/** Saves a day in one go, and removes those older than keepDays. */
export async function saveDay(dir, date, plan, now = Date.now(), keepDays = KEEP_DAYS) {
  const path = fileOf(dir, date);
  if (!plan || typeof plan !== 'object' || plan.date !== date) throw new Error('Not a day plan');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(`${path}.tmp`, JSON.stringify(plan));
  await fsp.rename(`${path}.tmp`, path);
  const oldest = new Date(now - keepDays * 24 * 3600 * 1000).toISOString().slice(0, 10);
  for (const old of await listDays(dir)) if (old < oldest) await fsp.unlink(fileOf(dir, old)).catch(() => {});
}

export async function deleteDay(dir, date) {
  await fsp.rm(fileOf(dir, date), { force: true });
}
