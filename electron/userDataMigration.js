import { existsSync, renameSync } from 'fs';
import { join } from 'path';

/**
 * The app was called "X-Air Radio Control" until 3.0.0. Its data folder (settings,
 * localStorage, planner, ads, voice tracks, as-run, backups, logs) is named after the
 * app, so the new name would start with an empty folder. Old name per new name: the
 * packaged app uses productName, a dev run uses the package name.
 */
export const PREVIOUS_NAMES = {
  'Mix It Play It': 'X-Air Radio Control',
  'mix-it-play-it': 'xair-radio-control',
};

/**
 * The data folder to use: the new one, after moving the old folder there when only the
 * old one exists. If the move fails (the old app still running, a locked file on
 * Windows), the old folder stays in use as it is, so nothing is ever lost.
 *
 * @param {string} appData  the system's folder for app data (app.getPath('appData'))
 * @param {string} name     the app's current name (app.getName())
 * @param {{ exists?: (path: string) => boolean, rename?: (from: string, to: string) => void, log?: (message: string) => void }} [fs]
 * @returns {{ path: string, moved: boolean }}
 */
export const migrateUserData = (appData, name, fs = {}) => {
  const exists = fs.exists ?? existsSync;
  const rename = fs.rename ?? renameSync;
  const log = fs.log ?? console.log;
  const current = join(appData, name);
  const previousName = PREVIOUS_NAMES[name];
  if (!previousName) return { path: current, moved: false };
  const previous = join(appData, previousName);
  if (exists(current) || !exists(previous)) return { path: current, moved: false };
  try {
    rename(previous, current);
    log(`📁 Moved the data folder "${previousName}" to "${name}"`);
    return { path: current, moved: true };
  } catch (error) {
    log(`⚠️ Could not move the data folder "${previousName}", keeps using it: ${error instanceof Error ? error.message : error}`);
    return { path: previous, moved: false };
  }
};
