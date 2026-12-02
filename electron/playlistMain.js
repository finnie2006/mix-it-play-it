// Main-process side of saved playlists and M3U files (see playlistFiles.js)
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { promises as fsp } from 'fs';
import { basename, extname, join } from 'path';
import { isAudioFile } from './playoutMain.js';
import { deletePlaylist, formatM3u, listPlaylists, loadPlaylist, readM3u, readPlaylists, savePlaylist } from './playlistFiles.js';

const playlistDir = () => join(app.getPath('userData'), 'playlists');

export function registerPlaylists() {
  ipcMain.handle('playlists-list', async () => listPlaylists(playlistDir()));
  ipcMain.handle('playlists-all', async () => readPlaylists(playlistDir()));
  ipcMain.handle('playlists-load', async (_event, name) => loadPlaylist(playlistDir(), name));
  ipcMain.handle('playlists-save', async (_event, name, items) => savePlaylist(playlistDir(), name, items));
  ipcMain.handle('playlists-delete', async (_event, name) => deletePlaylist(playlistDir(), name));
  ipcMain.handle('playlists-import-m3u', async event => {
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      properties: ['openFile'],
      filters: [{ name: 'M3U', extensions: ['m3u', 'm3u8'] }],
    });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    return { name: basename(path, extname(path)), items: await readM3u(path, isAudioFile) };
  });
  ipcMain.handle('playlists-export-m3u', async (event, name, items) => {
    if (!Array.isArray(items)) return false;
    const safe = String(name ?? '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'playlist';
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      defaultPath: `${safe}.m3u8`,
      filters: [{ name: 'M3U', extensions: ['m3u8', 'm3u'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await fsp.writeFile(result.filePath, formatM3u(items), 'utf8');
    return true;
  });
}
