// Main-process side of streams and news files (the work itself is in streamRelay.js):
//  - mipi-media://stream/<url> relays an internet stream; its title goes to every window
//  - news files: their state on disk, and downloads
import { app, BrowserWindow, ipcMain } from 'electron';
import { isAbsolute, join } from 'path';
import { downloadNews, newsPath, serveStream as relayStream, statFiles } from './streamRelay.js';

/** Tells every window the stream's current title (for now playing and the players). */
function sendTitle(streamUrl, title) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('playout-stream-title', streamUrl, title);
  }
}

/** Serves a live stream to the audio element, telling the windows its title. */
export const serveStream = streamUrl => relayStream(streamUrl, title => sendTitle(streamUrl, title));

export function registerStreams() {
  ipcMain.handle('news-stat', async (_event, paths) =>
    Array.isArray(paths) ? statFiles(paths.filter(p => typeof p === 'string' && isAbsolute(p))) : []);

  ipcMain.handle('news-path', async (_event, id, url) => newsPath(join(app.getPath('userData'), 'news'), id, url));

  ipcMain.handle('news-download', async (_event, url, path, auth) => {
    try {
      return { ok: true, ...(await downloadNews(url, path, auth)) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}
