// Main-process side of the music database (see catalogFiles.js)
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { promises as fsp } from 'fs';
import { join } from 'path';
import { asRunDir, csvRow } from './broadcastMain.js';
import { readCatalog, readHistory, readPlayStats, writeCatalog } from './catalogFiles.js';

const catalogPath = () => join(app.getPath('userData'), 'playout-catalog.json');

export function registerCatalog() {
  ipcMain.handle('catalog-load', async () => readCatalog(catalogPath()));
  ipcMain.handle('catalog-save', async (_event, catalog) => {
    await writeCatalog(catalogPath(), catalog);
    return true;
  });
  ipcMain.handle('catalog-play-stats', async () => readPlayStats(asRunDir()));
  ipcMain.handle('catalog-history', async (_event, query) => {
    const text = value => (typeof value === 'string' && value ? value : undefined);
    return readHistory(asRunDir(), { path: text(query?.path), artist: text(query?.artist) });
  });
  ipcMain.handle('catalog-export-csv', async (event, name, rows) => {
    if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error('Nothing to export');
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      defaultPath: `${String(name).replace(/[^\p{L}\p{N} _-]+/gu, '_').slice(0, 80) || 'export'}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await fsp.writeFile(result.filePath, `﻿${rows.map(csvRow).join('\r\n')}\r\n`, 'utf8');
    return true;
  });
}
