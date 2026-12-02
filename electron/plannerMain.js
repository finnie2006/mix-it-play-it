// Main-process side of the format planner. Formats are stored like the music database (see catalogFiles.js)
import { app, ipcMain } from 'electron';
import { join } from 'path';
import { asRunDir } from './broadcastMain.js';
import { readCatalog, readRecent, writeCatalog } from './catalogFiles.js';
import { deleteDay, listDays, loadDay, saveDay } from './plannerFiles.js';

const plannerPath = () => join(app.getPath('userData'), 'playout-planner.json');
const daysDir = () => join(app.getPath('userData'), 'planned-days');

export function registerPlanner() {
  ipcMain.handle('planner-load', async () => readCatalog(plannerPath()));
  ipcMain.handle('planner-save', async (_event, planner) => {
    await writeCatalog(plannerPath(), planner);
    return true;
  });
  ipcMain.handle('planner-days', async () => listDays(daysDir()));
  ipcMain.handle('planner-day-load', async (_event, date) => loadDay(daysDir(), date));
  ipcMain.handle('planner-day-save', async (_event, date, plan) => {
    await saveDay(daysDir(), date, plan);
    return true;
  });
  ipcMain.handle('planner-day-delete', async (_event, date) => deleteDay(daysDir(), date));
  ipcMain.handle('planner-recent', async (_event, since) => readRecent(asRunDir(), Number(since) || 0));
}
