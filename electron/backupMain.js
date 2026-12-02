// Main-process side of the daily backup (the page makes it, see backupService.ts)
import { app, ipcMain, shell } from 'electron';
import { promises as fsp } from 'fs';
import { join } from 'path';
import { hasBackupOf, saveBackupOf } from './backupFiles.js';

const backupDir = () => join(app.getPath('userData'), 'backups');
const MAX_BYTES = 50 * 1024 * 1024;

export function registerBackup() {
  ipcMain.handle('backup-has-today', async () => hasBackupOf(backupDir(), new Date()));
  ipcMain.handle('backup-save-today', async (_event, json) => {
    if (typeof json !== 'string' || !json || json.length > MAX_BYTES) throw new Error('Backup is empty or too large');
    await saveBackupOf(backupDir(), new Date(), json);
  });
  ipcMain.handle('backup-open-folder', async () => {
    await fsp.mkdir(backupDir(), { recursive: true });
    return shell.openPath(backupDir());
  });
}
