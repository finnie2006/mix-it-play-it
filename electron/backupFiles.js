// The daily backups on disk: one file per day, the oldest removed.
// No Electron specifics: tested on its own.
import { promises as fsp } from 'fs';
import { join } from 'path';

export const KEEP_BACKUPS = 14;
const NAME = /^backup-\d{4}-\d{2}-\d{2}\.json$/;

const pad = n => String(n).padStart(2, '0');
const dayName = date => `backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;

const backupNames = async dir => {
  try {
    return (await fsp.readdir(dir)).filter(name => NAME.test(name)).sort();
  } catch {
    return [];
  }
};

export async function hasBackupOf(dir, date) {
  return (await backupNames(dir)).includes(dayName(date));
}

/** Saves the day's backup in one go (never half a file) and removes the oldest ones. */
export async function saveBackupOf(dir, date, json) {
  await fsp.mkdir(dir, { recursive: true });
  const path = join(dir, dayName(date));
  const tmp = `${path}.tmp`;
  // Holds passwords (encoder, radio software): only for this user
  await fsp.writeFile(tmp, json, { encoding: 'utf8', mode: 0o600 });
  await fsp.rename(tmp, path);
  const names = await backupNames(dir);
  for (const name of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) await fsp.unlink(join(dir, name)).catch(() => {});
}
