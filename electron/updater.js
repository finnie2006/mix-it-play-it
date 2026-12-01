// Updates through GitHub releases (electron-updater). Nothing happens behind the
// presenter's back: the app checks and reports, downloading and installing wait for
// a click, and an update downloaded but not installed goes in when the app quits.
import { app, BrowserWindow, ipcMain } from 'electron';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Packaged installs only: the portable .exe and a dev run cannot update themselves. */
const unsupportedReason = () => {
  if (!app.isPackaged) return 'Updates work in the installed app, not in development.';
  if (process.env.PORTABLE_EXECUTABLE_DIR) return 'The portable version cannot update itself. Download the new version from GitHub.';
  if (process.platform === 'linux' && !process.env.APPIMAGE) return 'Only the AppImage can update itself.';
  // macOS only installs updates of a signed app; the builds are not signed (yet)
  if (process.platform === 'darwin') return 'On macOS, download the new version from GitHub.';
  return null;
};

let state = { status: 'idle', version: null, current: app.getVersion(), progress: null, message: null, notes: null };

function setState(next) {
  state = { ...state, ...next };
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('updater-state', state);
  }
}

const releaseNotes = notes => {
  if (!notes) return null;
  const text = Array.isArray(notes) ? notes.map(n => n.note ?? '').join('\n\n') : String(notes);
  // GitHub gives HTML: keep the text
  return text.replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000) || null;
};

async function check() {
  const reason = unsupportedReason();
  if (reason) {
    setState({ status: 'unsupported', message: reason });
    return state;
  }
  if (state.status === 'downloading' || state.status === 'downloaded') return state;
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    setState({ status: 'error', message: error?.message ?? String(error) });
  }
  return state;
}

export function registerUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = console;

  autoUpdater.on('checking-for-update', () => setState({ status: 'checking', message: null }));
  autoUpdater.on('update-not-available', () => setState({ status: 'none', version: null, message: null }));
  autoUpdater.on('update-available', info =>
    setState({ status: 'available', version: info.version, notes: releaseNotes(info.releaseNotes), message: null }));
  autoUpdater.on('download-progress', progress =>
    setState({ status: 'downloading', progress: Math.round(progress.percent ?? 0) }));
  autoUpdater.on('update-downloaded', info =>
    setState({ status: 'downloaded', version: info.version, progress: 100, message: null }));
  autoUpdater.on('error', error => {
    // A failed download can be tried again; keep what is known about the version
    setState({ status: 'error', message: error?.message ?? String(error) });
  });

  ipcMain.handle('updater-get-state', () => state);
  ipcMain.handle('updater-check', () => check());
  ipcMain.handle('updater-download', async () => {
    if (state.status !== 'available' && !(state.status === 'error' && state.version)) return state;
    setState({ status: 'downloading', progress: 0, message: null });
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      setState({ status: 'error', message: error?.message ?? String(error) });
    }
    return state;
  });
  ipcMain.handle('updater-install', () => {
    if (state.status !== 'downloaded') return false;
    // Not silent: the installer shows what it does; relaunch afterwards
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  });

  if (!unsupportedReason()) {
    setTimeout(() => void check(), FIRST_CHECK_MS);
    setInterval(() => void check(), CHECK_EVERY_MS);
  } else {
    state = { ...state, status: 'unsupported', message: unsupportedReason() };
  }
}
