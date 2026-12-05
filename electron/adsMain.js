// Main-process side of the commercials: advertisers, campaigns and blocks in one file, the
// schedule in one file per date, like the format planner (see plannerMain.js)
import { app, ipcMain } from 'electron';
import { join } from 'path';
import { readAired, readCatalog, writeCatalog } from './catalogFiles.js';
import { asRunDir } from './broadcastMain.js';
import { deleteDay, listDays, loadDay, saveDay } from './plannerFiles.js';

const adsPath = () => join(app.getPath('userData'), 'playout-ads.json');
const daysDir = () => join(app.getPath('userData'), 'ads-days');
/** Longer than the planned days: a campaign runs up to a year, and what was planned counts when it is planned again. */
export const KEEP_AD_DAYS = 400;

export function registerAds() {
  ipcMain.handle('ads-load', async () => readCatalog(adsPath()));
  ipcMain.handle('ads-save', async (_event, ads) => {
    await writeCatalog(adsPath(), ads);
    return true;
  });
  ipcMain.handle('ads-days', async () => listDays(daysDir()));
  ipcMain.handle('ads-day-load', async (_event, date) => loadDay(daysDir(), date));
  ipcMain.handle('ads-day-save', async (_event, date, day) => {
    await saveDay(daysDir(), date, day, Date.now(), KEEP_AD_DAYS);
    return true;
  });
  ipcMain.handle('ads-day-delete', async (_event, date) => deleteDay(daysDir(), date));
  ipcMain.handle('ads-aired', async (_event, from, to) => readAired(asRunDir(), from, to));
}
