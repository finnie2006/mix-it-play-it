// The broadcasting dashboard in a window of its own, for a second screen in the studio.
//
// It loads the same page the bridge serves to browsers (dashboard.html): view only, fed by
// the bridge with what the main window shows. From file:// and this computer it needs no
// token. The window opens fullscreen on another screen when there is one, remembers that
// screen, and comes back at the next start when it was open when the app closed.
import { app, BrowserWindow, ipcMain, powerSaveBlocker, screen } from 'electron';
import { promises as fsp } from 'fs';
import { join } from 'path';

let dashboardWindow = null;
let ownerWindow = null;
let displaySleepBlocker = null;
/** True while the app closes: the window goes, but stays "open" for the next start. */
let appClosing = false;
let options = { isDev: false, appDir: '', bridgePort: 8080 };

const stateFile = () => join(app.getPath('userData'), 'dashboard-window.json');

async function loadState() {
  try {
    const state = JSON.parse(await fsp.readFile(stateFile(), 'utf8'));
    return { open: state.open === true, displayId: typeof state.displayId === 'number' ? state.displayId : null };
  } catch {
    return { open: false, displayId: null };
  }
}

let saveQueue = Promise.resolve();

/** One write at a time, so a quick close-and-reopen ends with the last state on disk. */
function saveState(state) {
  saveQueue = saveQueue.then(async () => {
    await fsp.mkdir(app.getPath('userData'), { recursive: true });
    await fsp.writeFile(stateFile(), JSON.stringify(state));
  }).catch(error => console.error('Could not save the dashboard window state:', error));
  return saveQueue;
}

/** The chosen screen if it is still there, otherwise another screen than the main window's. */
function pickDisplay(displayId) {
  const displays = screen.getAllDisplays();
  const chosen = displays.find(display => display.id === displayId);
  if (chosen) return chosen;
  const mainDisplay = ownerWindow && !ownerWindow.isDestroyed()
    ? screen.getDisplayMatching(ownerWindow.getBounds())
    : screen.getPrimaryDisplay();
  return displays.find(display => display.id !== mainDisplay.id) ?? mainDisplay;
}

function notifyOwner() {
  if (ownerWindow && !ownerWindow.isDestroyed()) ownerWindow.webContents.send('dashboard-window-changed', isOpen());
}

const isOpen = () => !!dashboardWindow && !dashboardWindow.isDestroyed();

/** A studio screen must not go dark while the dashboard is on it. */
function setDisplaySleepBlocked(blocked) {
  if (blocked && displaySleepBlocker === null) {
    displaySleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!blocked && displaySleepBlocker !== null) {
    powerSaveBlocker.stop(displaySleepBlocker);
    displaySleepBlocker = null;
  }
}

function loadPage(window) {
  // The page finds the bridge from ?port= (it is not always on 8080)
  const query = { port: String(options.bridgePort) };
  if (options.isDev) window.loadURL(`http://localhost:5173/dashboard.html?${new URLSearchParams(query)}`);
  else window.loadFile(join(options.appDir, '../dist/dashboard.html'), { query });
}

/** The window shows by then, also when it has not drawn yet. */
const SHOW_AT_THE_LATEST_MS = 4000;

/**
 * Fullscreen through the page (as a user's click would), so the page knows it is fullscreen and
 * its own button can leave it. Electron makes the window fullscreen with it.
 */
function setPageFullscreen(window, enabled) {
  if (window.isDestroyed()) return;
  const code = enabled
    ? 'document.fullscreenElement ? true : document.documentElement.requestFullscreen().then(() => true)'
    : 'document.fullscreenElement ? document.exitFullscreen().then(() => true) : true';
  window.webContents.executeJavaScript(code, true)
    .catch(() => false)
    .then(done => {
      if (window.isDestroyed()) return;
      // The page refused: fullscreen as a window, as before (its button then cannot leave it)
      if (enabled && !done) window.setFullScreen(true);
      // Fullscreen as a window (not through the page) also ends
      if (!enabled && window.isFullScreen()) window.setFullScreen(false);
    });
}

export function openDashboardWindow(displayId = null) {
  if (isOpen()) {
    const current = screen.getDisplayMatching(dashboardWindow.getBounds());
    if (displayId !== null && displayId !== current.id) {
      // Another screen chosen: open it there instead
      const window = dashboardWindow;
      window.once('closed', () => openDashboardWindow(displayId));
      window.close();
      return true;
    }
    if (dashboardWindow.isMinimized()) dashboardWindow.restore();
    dashboardWindow.focus();
    return true;
  }
  const display = pickDisplay(displayId);
  const ownDisplay = ownerWindow && !ownerWindow.isDestroyed()
    && screen.getDisplayMatching(ownerWindow.getBounds()).id === display.id;
  const { x, y, width, height } = display.workArea;

  const window = new BrowserWindow({
    x: ownDisplay ? x + 40 : x,
    y: ownDisplay ? y + 40 : y,
    width: ownDisplay ? Math.min(1280, width - 80) : width,
    height: ownDisplay ? Math.min(720, height - 80) : height,
    minWidth: 640,
    minHeight: 400,
    title: 'Broadcasting Dashboard',
    icon: join(options.appDir, '../assets/icon.png'),
    autoHideMenuBar: true,
    backgroundColor: '#111111',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  dashboardWindow = window;
  loadPage(window);

  // Shown once it has drawn, or after a few seconds anyway: never an open window nobody can see
  let shown = false;
  const reveal = () => {
    if (shown || window.isDestroyed()) return;
    shown = true;
    window.show();
    // On a screen of its own it fills the screen; next to the app it is an ordinary window
    if (!ownDisplay) setPageFullscreen(window, true);
  };
  window.once('ready-to-show', reveal);
  setTimeout(reveal, SHOW_AT_THE_LATEST_MS);

  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      setPageFullscreen(window, !window.isFullScreen());
    } else if (input.key === 'Escape' && window.isFullScreen()) {
      event.preventDefault();
      setPageFullscreen(window, false);
    }
  });

  // A crashed dashboard simply loads again; it holds no state of its own
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    setTimeout(() => {
      if (!window.isDestroyed()) loadPage(window);
    }, 1000);
  });

  window.on('closed', () => {
    if (dashboardWindow === window) dashboardWindow = null;
    setDisplaySleepBlocked(false);
    if (!appClosing) saveState({ open: false, displayId: display.id });
    notifyOwner();
  });

  setDisplaySleepBlocked(true);
  saveState({ open: true, displayId: display.id });
  notifyOwner();
  return true;
}

export function closeDashboardWindow() {
  if (isOpen()) dashboardWindow.close();
}

/** Screens to choose from in the app, with the one the dashboard is on now. */
function listDisplays() {
  const primaryId = screen.getPrimaryDisplay().id;
  const currentId = isOpen() ? screen.getDisplayMatching(dashboardWindow.getBounds()).id : null;
  return screen.getAllDisplays().map((display, index) => ({
    id: display.id,
    label: display.label || `Screen ${index + 1}`,
    width: display.size.width,
    height: display.size.height,
    primary: display.id === primaryId,
    current: display.id === currentId,
  }));
}

/**
 * Sets up the IPC for the dashboard window. `owner` is the main window: the dashboard
 * closes with it, and reopens with the app when it was open at the last close.
 */
export function registerDashboardWindow(owner, { isDev, appDir, bridgePort }) {
  ownerWindow = owner;
  options = { isDev, appDir, bridgePort };
  appClosing = false;

  owner.on('closed', () => {
    appClosing = true;
    closeDashboardWindow();
    ownerWindow = null;
  });

  loadState().then(state => {
    if (state.open && ownerWindow) openDashboardWindow(state.displayId);
  });
}

ipcMain.handle('dashboard-window-open', (_event, displayId) =>
  openDashboardWindow(typeof displayId === 'number' ? displayId : null));
ipcMain.handle('dashboard-window-close', () => {
  closeDashboardWindow();
  return true;
});
ipcMain.handle('dashboard-window-state', () => ({ open: isOpen(), displays: listDisplays() }));

app.on('before-quit', () => {
  appClosing = true;
});
