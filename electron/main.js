import { app, BrowserWindow, Menu, dialog, globalShortcut, ipcMain, powerSaveBlocker, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { registerMediaScheme, registerPlayout, stopPlayout } from './playoutMain.js';
import { registerBroadcast } from './broadcastMain.js';
import { registerCatalog } from './catalogMain.js';
import { registerPlanner } from './plannerMain.js';
import { registerAds } from './adsMain.js';
import { registerStreams } from './streamMain.js';
import { registerPlaylists } from './playlistMain.js';
import { registerBackup } from './backupMain.js';
import { registerUpdater } from './updater.js';
import { registerDashboardWindow } from './dashboardWindow.js';
import { mainText, setMainLanguage } from './mainText.js';
import { appendFileSync, mkdirSync, renameSync, statSync } from 'fs';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { promises as fsp } from 'fs';
import { chooseBridgePort, DEFAULT_BRIDGE_PORT, FALLBACK_PORTS } from './bridgePort.js';
import { migrateUserData } from './userDataMigration.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow;
let cloudSyncServer = null;

// Multichannel RTA capture via PipeWire (see nativeAudioCapture.cjs)
const nativeAudio = createRequire(import.meta.url)(join(__dirname, 'nativeAudioCapture.cjs'));
const nativeCapture = new nativeAudio.NativeCapture();
// A second capture for recording voice tracks, so the RTA can keep running meanwhile
const voiceCapture = new nativeAudio.NativeCapture();
// A third for the microphone meter on the dashboard: it stays open while voice tracks are recorded
const micMeterCapture = new nativeAudio.NativeCapture();

const isDev = !app.isPackaged;

// Renamed from "X-Air Radio Control" in 3.0.0: take the old data folder along. Before the
// single-instance lock, because its lock file lives in that folder too.
app.setPath('userData', migrateUserData(app.getPath('appData'), app.getName()).path);

// One app per computer: a second one would start a second playout and fight over the
// bridge port. Starting the app again brings the running one to the front instead.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });
}

// Linux on Wayland: without this GNOME (Zorin, Ubuntu) shows the window without a title bar
// and window buttons, because Wayland leaves drawing them to the app. Forcing XWayland
// instead crashed the GPU process on some machines, so the window never appeared.
// MIPI_OZONE_PLATFORM=x11 still forces XWayland for a machine where that works better.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
  if (process.env.MIPI_OZONE_PLATFORM) app.commandLine.appendSwitch('ozone-platform', process.env.MIPI_OZONE_PLATFORM);
}

// On Wayland the window manager draws no title bar for Electron (GNOME: Zorin, Ubuntu),
// so the app draws its own: drag area plus minimise, maximise and close.
const customFrame = process.platform === 'linux'
  && !!(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland')
  && process.env.MIPI_OZONE_PLATFORM !== 'x11';

// Playout: fader start plays audio without a click in the window
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

registerMediaScheme();

// ---------------------------------------------------------------- crash recovery

/** The crash log is set aside (once, as crash.old.log) when it grows past this. */
const CRASH_LOG_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Started from a terminal or launcher that has since closed, stdout and stderr are a broken
 * pipe: every console line then fails with EPIPE. Without a listener that error is uncaught,
 * the handler below logs it to the console again, which fails again: the main process spins
 * and the window stops responding. A broken pipe just silences the console.
 */
let consoleGone = false;
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.('error', error => {
    if (error?.code === 'EPIPE' || error?.code === 'ERR_STREAM_DESTROYED') consoleGone = true;
  });
}

let loggingCrash = false;

/** Appends to logs/crash.log in the app data folder; never throws, never recurses. */
function logCrash(message) {
  if (loggingCrash) return;
  loggingCrash = true;
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    if (!consoleGone) console.error(line.trim());
  } catch {
    consoleGone = true;
  }
  try {
    const dir = join(app.getPath('userData'), 'logs');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'crash.log');
    try {
      if (statSync(file).size > CRASH_LOG_MAX_BYTES) renameSync(file, join(dir, 'crash.old.log'));
    } catch {
      // No log yet
    }
    appendFileSync(file, line);
  } catch {
    // Logging must never take the app down
  } finally {
    loggingCrash = false;
  }
}

/** A broken console pipe is not worth a log line (and logging it could repeat forever). */
const isBrokenPipe = error => error?.code === 'EPIPE' || error?.code === 'ERR_STREAM_DESTROYED';

// The main process keeps running on an unexpected error: the bridge and the window stay up
process.on('uncaughtException', error => {
  if (isBrokenPipe(error)) {
    consoleGone = true;
    return;
  }
  logCrash(`Main process error: ${error?.stack ?? error}`);
});
process.on('unhandledRejection', reason => logCrash(`Main process rejection: ${reason?.stack ?? reason}`));

const RELOAD_WINDOW_MS = 60_000;
const MAX_RELOADS = 3;
const UNRESPONSIVE_RELOAD_MS = 20_000;
let reloads = [];

/**
 * Reloads the window after its page crashed or hung. The playout saves what is on air
 * every second and carries on from there (see resumeAfterCrash in the playout).
 * At most a few times a minute, so a page that crashes on start does not loop forever.
 */
function recoverWindow(window, reason) {
  const now = Date.now();
  reloads = reloads.filter(t => now - t < RELOAD_WINDOW_MS);
  if (reloads.length >= MAX_RELOADS) {
    logCrash(`Not reloading again (${reason}): ${MAX_RELOADS} reloads within a minute`);
    return;
  }
  reloads.push(now);
  logCrash(`Reloading the window (${reason})`);
  setTimeout(() => {
    if (window.isDestroyed()) return;
    if (isDev) window.loadURL('http://localhost:5173');
    else window.loadFile(join(__dirname, '../dist/index.html'));
  }, 1000);
}

function watchWindow(window) {
  window.webContents.on('render-process-gone', (event, details) => {
    logCrash(`Window process gone: ${details.reason} (exit code ${details.exitCode})`);
    if (details.reason !== 'clean-exit') recoverWindow(window, details.reason);
  });
  let hangTimer = null;
  window.on('unresponsive', () => {
    logCrash('Window not responding');
    clearTimeout(hangTimer);
    hangTimer = setTimeout(() => {
      if (window.isDestroyed()) return;
      window.webContents.forcefullyCrashRenderer();
      // render-process-gone follows and reloads
    }, UNRESPONSIVE_RELOAD_MS);
  });
  window.on('responsive', () => {
    clearTimeout(hangTimer);
    hangTimer = null;
  });
  window.webContents.on('console-message', details => {
    // Errors from the page end up in the crash log too, for after a broadcast
    if (details.level === 'error' && /crash|uncaught|unhandled/i.test(details.message)) logCrash(`Page: ${details.message}`);
  });
}

/**
 * The application menu. Electron's default menu reloads the page on Ctrl+R / Ctrl+Shift+R and
 * closes the app on Ctrl+W / Ctrl+Q: on air that stops the playout mid-song. Here those exist
 * only in development; zoom and copy/paste stay. F11 is left out on purpose: it is handled
 * below so the fullscreen password still applies.
 */
function buildAppMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...(isDev ? [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }] : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
      ],
    },
    { label: 'Window', submenu: [{ role: 'minimize' }] },
  ];
  return Menu.buildFromTemplate(template);
}

// What the page last reported: a player or cart is on air. Closing then asks first.
let onAir = false;
let closeConfirmed = false;
let closeDialogOpen = false;
ipcMain.on('playout-on-air', (_event, value) => {
  onAir = value === true;
});

// While something is on air or automation runs, the computer must not go to sleep:
// that would stop the audio, or miss a fixed time. The screen may still turn off.
let keepAwakeBlocker = null;
ipcMain.on('playout-keep-awake', (_event, value) => {
  if (value === true && keepAwakeBlocker === null) {
    keepAwakeBlocker = powerSaveBlocker.start('prevent-app-suspension');
  } else if (value !== true && keepAwakeBlocker !== null) {
    powerSaveBlocker.stop(keepAwakeBlocker);
    keepAwakeBlocker = null;
  }
});

// The language the page shows, for the few dialogs the main process opens itself
ipcMain.on('ui-language', (_event, language) => setMainLanguage(language));
// Windows is shutting down or logging off: no question, or it would hold up the shutdown
app.on('session-end', () => {
  closeConfirmed = true;
});

/** Asks before the window closes while something is on air (the close waits for the answer). */
function confirmCloseOnAir(window, event) {
  if (!onAir || closeConfirmed) return;
  event.preventDefault();
  if (closeDialogOpen) return;
  closeDialogOpen = true;
  dialog.showMessageBox(window, {
    type: 'warning',
    title: mainText('onAirTitle'),
    message: mainText('onAirTitle'),
    detail: mainText('onAirDetail'),
    buttons: [mainText('keepRunning'), mainText('closeAnyway')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }).then(({ response }) => {
    closeDialogOpen = false;
    if (response === 1 && !window.isDestroyed()) {
      closeConfirmed = true;
      window.close();
    }
  }).catch(() => {
    closeDialogOpen = false;
  });
}

/** Keys that would reload or close the app window (outside development). */
function isDangerousShortcut(input) {
  if (isDev || input.type !== 'keyDown') return false;
  const key = input.key.toLowerCase();
  const ctrl = input.control || input.meta;
  return key === 'f5' || (ctrl && (key === 'r' || key === 'w' || key === 'q'));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    // Window/taskbar icon on Linux and Windows (macOS takes it from the app bundle)
    icon: join(__dirname, '../assets/icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      // Keep timers exact while minimised: playout cue points and fader start depend on them
      backgroundThrottling: false,
      preload: join(__dirname, 'preload.js'),
      // Tells the page to draw its own title bar, and where the bridge is
      additionalArguments: [
        ...(customFrame ? ['--mipi-custom-frame'] : []),
        `--mipi-bridge-port=${bridgePort}`,
        ...(bridgePortMoved ? ['--mipi-bridge-port-moved'] : []),
      ]
    },
    frame: !customFrame,
    show: false,
    titleBarStyle: 'default',
    fullscreenable: true,
    autoHideMenuBar: true
  });

  // Load the app
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'));
  }

  watchWindow(mainWindow);
  registerDashboardWindow(mainWindow, { isDev, appDir: __dirname, bridgePort });

  const window = mainWindow;
  // The settings window is drawn by the same page: without it, it would stay behind empty
  window.webContents.on('did-create-window', child => {
    const close = () => {
      if (!child.isDestroyed()) child.destroy();
    };
    window.webContents.once('render-process-gone', close);
    child.once('closed', () => {
      if (!window.isDestroyed()) window.webContents.off('render-process-gone', close);
    });
  });
  window.on('close', event => confirmCloseOnAir(window, event));

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });
  // Never stay invisible: if the page does not get to its first paint (dev server slow,
  // GPU trouble), show the window anyway so it can be seen and reloaded
  setTimeout(() => {
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  }, 5000);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // The app's own title bar shows the maximise/restore state
  const sendMaximized = () => mainWindow?.webContents.send('window-maximized', mainWindow.isMaximized());
  mainWindow.on('maximize', sendMaximized);
  mainWindow.on('unmaximize', sendMaximized);

  // Handle fullscreen changes
  mainWindow.on('enter-full-screen', () => {
    console.log('Entered fullscreen mode');
  });

  mainWindow.on('leave-full-screen', () => {
    console.log('Left fullscreen mode');
  });
}

// ---------------------------------------------------------------- navigation

/** The app's own pages: the dev server, or the built files. */
function isAppUrl(url) {
  if (isDev) return url.startsWith('http://localhost:5173/');
  return url.startsWith(`${pathToFileURL(join(__dirname, '../dist')).href}/`);
}

/** Windows of the page itself (see usePopout): playout settings, the log and the presenter notes. */
const POPOUT_WINDOWS = new Set(['playout-settings', 'playout-log', 'playout-notes']);

/**
 * No window ever leaves the app's own pages: a link or a page that redirects would replace
 * the playout mid-broadcast. Web links open in the browser instead; new windows are refused,
 * except the playout's own (POPOUT_WINDOWS): empty windows the page fills itself (usePopout).
 */
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && POPOUT_WINDOWS.has(frameName) && mainWindow && contents === mainWindow.webContents) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          // Stays above the main window (also in fullscreen) and closes with it
          parent: mainWindow,
          minWidth: 640,
          minHeight: 400,
          icon: join(__dirname, '../assets/icon.png'),
          frame: !customFrame,
          fullscreenable: false,
          autoHideMenuBar: true,
          backgroundColor: '#111111',
        },
      };
    }
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  contents.on('will-attach-webview', event => event.preventDefault());
});

// ---------------------------------------------------------------- bridge

/** Port chosen at start (see chooseBridgePort); the page and the dashboard window get it too. */
let bridgePort = DEFAULT_BRIDGE_PORT;
/** The bridge is not on 8080 because another program holds that port. */
let bridgePortMoved = false;

const bridgePortFile = () => join(app.getPath('userData'), 'bridge-port.json');

async function loadRememberedPort() {
  try {
    const { port } = JSON.parse(await fsp.readFile(bridgePortFile(), 'utf8'));
    return Number.isInteger(port) ? port : null;
  } catch {
    return null;
  }
}

async function rememberPort(port) {
  try {
    await fsp.mkdir(app.getPath('userData'), { recursive: true });
    await fsp.writeFile(bridgePortFile(), JSON.stringify({ port }));
  } catch (error) {
    console.error('Could not remember the bridge port:', error);
  }
}

/**
 * Picks the bridge port before the window opens. When another program holds 8080 the bridge
 * moves to a free port nearby (remembered for next time); only when none is free, or a port
 * set with BRIDGE_PORT is taken, the user is asked: try again, carry on without the mixer, or quit.
 * Resolves with whether the bridge must be started (false: one runs already, or none can).
 */
async function settleBridgePort() {
  const fixed = parseInt(process.env.BRIDGE_PORT, 10) || null;
  const remembered = fixed ? null : await loadRememberedPort();
  for (;;) {
    const choice = await chooseBridgePort({ fixed, remembered });
    if (choice.port !== null) {
      bridgePort = choice.port;
      // Only worth a notice when it changed now; a port remembered from before is known already
      bridgePortMoved = choice.moved && choice.port !== remembered;
      // Set before the bridge module loads: it reads its port from here
      process.env.BRIDGE_PORT = String(choice.port);
      if (choice.start && !fixed && choice.port !== remembered) await rememberPort(choice.port);
      if (choice.moved) logCrash(`Bridge port ${DEFAULT_BRIDGE_PORT} is in use by another program; the bridge uses ${choice.port}`);
      if (!choice.start) console.log(`🔌 An X-Air bridge already runs on port ${choice.port}; the app uses that one`);
      return choice.start;
    }
    const port = fixed ?? DEFAULT_BRIDGE_PORT;
    logCrash(`No free port for the bridge (${fixed ? `BRIDGE_PORT=${fixed}` : `${DEFAULT_BRIDGE_PORT} and ${FALLBACK_PORTS[0]}-${FALLBACK_PORTS.at(-1)}`} in use)`);
    const { response } = await dialog.showMessageBox({
      type: 'error',
      title: mainText('portBusyTitle'),
      message: mainText('portBusyTitle'),
      detail: mainText(fixed ? 'portBusyDetail' : 'noFreePortDetail', { port, from: FALLBACK_PORTS[0], to: FALLBACK_PORTS.at(-1) }),
      buttons: [mainText('tryAgain'), mainText('continueWithoutMixer'), mainText('quit')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 1) {
      bridgePort = port;
      return false;
    }
    if (response === 2) {
      closeConfirmed = true;
      app.quit();
      return false;
    }
  }
}

function startBridgeServer() {
  try {
    // Run bridge server in the same process instead of spawning
    console.log('Starting bridge server in same process...');
    
    // Import and run the bridge server module using createRequire for CommonJS
    const require = createRequire(import.meta.url);

    // The bridge serves the browser dashboard (/dashboard) from the built app files,
    // which in the packaged app live inside app.asar, not next to the bridge
    process.env.DASHBOARD_DIR ??= join(__dirname, '../dist');
    
    if (isDev) {
      // In development, require directly
      const serverPath = join(__dirname, '../bridge-server/server.js');
      require(serverPath);
      console.log('✅ Bridge server started successfully (development mode)');
    } else {
      // In production, import from resources (now with its own node_modules)
      const serverPath = join(process.resourcesPath, 'bridge-server/server.js');
      require(serverPath);
      console.log('✅ Bridge server started successfully (production mode)');
    }
  } catch (error) {
    console.error('❌ Failed to start bridge server:', error);
  }
}

// Window buttons of the app's own title bar (Wayland)
ipcMain.handle('window-minimize', () => mainWindow?.minimize());
ipcMain.handle('window-toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('window-is-maximized', () => mainWindow?.isMaximized() ?? false);
ipcMain.handle('window-close', () => mainWindow?.close());

// Fullscreen control IPC handlers (for password protection)
let isPasswordProtectionEnabled = false;

ipcMain.handle('set-fullscreen', async (event, fullscreen) => {
  if (mainWindow) {
    mainWindow.setFullScreen(fullscreen);
    // Broadcast fullscreen state change to all listeners
    mainWindow.webContents.send('fullscreen-changed', fullscreen);
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('get-fullscreen-state', async () => {
  if (mainWindow) {
    return { isFullScreen: mainWindow.isFullScreen() };
  }
  return { isFullScreen: false };
});

// Handler to update password protection state from renderer
ipcMain.handle('set-password-protection-state', async (event, enabled) => {
  isPasswordProtectionEnabled = enabled;
  console.log('Password protection state updated:', enabled);
  return { success: true };
});

/** Windows each capture already watches: started again and again, a capture adds its listeners only once. */
const watchedWindows = new WeakMap();

/** Stops a capture when the window that started it closes or reloads. */
function stopWithWindow(capture, sender) {
  let watched = watchedWindows.get(capture);
  if (!watched) watchedWindows.set(capture, (watched = new WeakSet()));
  if (watched.has(sender)) return;
  watched.add(sender);
  sender.on('destroyed', () => capture.stop());
  // A reload or another page; not a frame inside it, nor a jump within the page
  sender.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) capture.stop();
  });
}

// Native (PipeWire) audio capture for the RTA
ipcMain.handle('rta-native-list', async () => nativeAudio.listSources());

ipcMain.handle('rta-native-start', async (event, options) => {
  const sender = event.sender;
  try {
    const info = await nativeCapture.start(
      options || {},
      samples => { if (!sender.isDestroyed()) sender.send('rta-native-data', samples); },
      reason => { if (!sender.isDestroyed()) sender.send('rta-native-ended', reason); },
    );
    // Never keep capturing for a window that is gone
    stopWithWindow(nativeCapture, sender);
    return { success: true, ...info };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('rta-native-set-channel', async (event, channel) => {
  nativeCapture.setChannel(channel);
});

ipcMain.handle('rta-native-stop', async () => {
  nativeCapture.stop();
});

// Voice track recording from one channel of a multichannel PipeWire input
ipcMain.handle('voice-native-start', async (event, options) => {
  const sender = event.sender;
  try {
    const info = await voiceCapture.start(
      options || {},
      samples => { if (!sender.isDestroyed()) sender.send('voice-native-data', samples); },
      reason => { if (!sender.isDestroyed()) sender.send('voice-native-ended', reason); },
    );
    stopWithWindow(voiceCapture, sender);
    return { success: true, ...info };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('voice-native-stop', async () => {
  voiceCapture.stop();
});

// The dashboard's microphone meter from one channel of a PipeWire input: only the peak goes to the page
ipcMain.handle('mic-meter-native-start', async (event, options) => {
  const sender = event.sender;
  try {
    const info = await micMeterCapture.start(
      options || {},
      samples => {
        if (sender.isDestroyed()) return;
        let peak = 0;
        for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
        sender.send('mic-meter-native-level', peak);
      },
      reason => { if (!sender.isDestroyed()) sender.send('mic-meter-native-ended', reason); },
    );
    stopWithWindow(micMeterCapture, sender);
    return { success: true, ...info };
  } catch (error) {
    return { success: false, message: error.message };
  }
});

ipcMain.handle('mic-meter-native-stop', async () => {
  micMeterCapture.stop();
});

// Studio Sync: playout commands from clients are carried out by the app window, which answers with a result
const pendingCommands = new Map();
let nextCommandId = 1;
const COMMAND_TIMEOUT_MS = 5000;

function forwardPlayoutCommand(command, client) {
  return new Promise(resolve => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      resolve({ ok: false, status: 503, error: 'The app on the server is not ready' });
      return;
    }
    const id = nextCommandId++;
    const timer = setTimeout(() => {
      pendingCommands.delete(id);
      resolve({ ok: false, status: 504, error: 'The app on the server did not answer' });
    }, COMMAND_TIMEOUT_MS);
    pendingCommands.set(id, result => {
      clearTimeout(timer);
      resolve(result);
    });
    mainWindow.webContents.send('cloud-sync-command', id, command, client);
  });
}

ipcMain.on('cloud-sync-command-result', (_event, id, result) => {
  const done = pendingCommands.get(id);
  if (!done) return;
  pendingCommands.delete(id);
  done(result && typeof result === 'object' ? result : { ok: false, error: 'No answer' });
});

// Studio Sync server IPC handlers
ipcMain.handle('cloud-sync-start-server', async (event, port = 8081, apiKey = '') => {
  try {
    if (cloudSyncServer) {
      return { success: false, message: 'Server already running' };
    }

    const require = createRequire(import.meta.url);
    const CloudSyncServer = require(join(__dirname, 'cloudSyncServer.cjs'));
    cloudSyncServer = new CloudSyncServer(port, apiKey);
    cloudSyncServer.setCommandHandler(forwardPlayoutCommand);
    await cloudSyncServer.start();

    return { success: true, message: `Studio Sync server started on port ${port}` };
  } catch (error) {
    console.error('Failed to start Studio Sync server:', error);
    cloudSyncServer = null;
    const message = error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use by another program. Choose another port for Studio Sync.`
      : error.message;
    return { success: false, message };
  }
});

ipcMain.handle('cloud-sync-stop-server', async () => {
  try {
    if (cloudSyncServer) {
      cloudSyncServer.stop();
      cloudSyncServer = null;
      return { success: true, message: 'Studio Sync server stopped' };
    }
    return { success: false, message: 'Server not running' };
  } catch (error) {
    console.error('Failed to stop Studio Sync server:', error);
    return { success: false, message: error.message };
  }
});

ipcMain.handle('cloud-sync-server-status', async () => {
  if (cloudSyncServer && cloudSyncServer.isRunning) {
    return {
      running: true,
      port: cloudSyncServer.port,
      configCount: cloudSyncServer.getConfigCount(),
      clients: cloudSyncServer.getClients().map(({ id, name, address, firstSeen, lastSeen }) => ({ id, name, address, firstSeen, lastSeen })),
    };
  }
  return { running: false };
});

// The app publishes its playout here (a few times a second) so sync clients can follow it
ipcMain.on('cloud-sync-playout', (_event, state, serverName) => {
  cloudSyncServer?.setPlayoutState(state, serverName);
});

app.whenReady().then(async () => {
  // A second start only wakes the first one (see second-instance above)
  if (!isFirstInstance) return;
  registerPlayout();
  registerBroadcast();
  registerCatalog();
  registerPlanner();
  registerAds();
  registerStreams();
  registerBackup();
  registerPlaylists();
  registerUpdater();
  Menu.setApplicationMenu(buildAppMenu());
  // The port first: the window is told where the bridge is
  const startBridge = await settleBridgePort();
  if (!isFirstInstance || closeConfirmed) return;
  createWindow();
  if (startBridge) startBridgeServer();

  // Handle keyboard shortcuts only when window has focus
  // Using 'before-input-event' ensures keys only trigger when the app window is focused
  // This prevents interference with other applications on multi-monitor setups
  mainWindow.webContents.on('before-input-event', (event, input) => {
    // Reloading or closing by a stray key press would stop what is on air
    if (isDangerousShortcut(input)) {
      event.preventDefault();
      return;
    }

    // F11 for fullscreen toggle
    if (input.key === 'F11' && input.type === 'keyDown') {
      event.preventDefault();
      const isFullScreen = mainWindow.isFullScreen();
      
      if (isFullScreen) {
        // Request exit - renderer will handle password protection if enabled
        mainWindow.webContents.send('request-fullscreen-exit');
      } else {
        // Enter fullscreen
        mainWindow.setFullScreen(true);
        mainWindow.webContents.send('fullscreen-changed', true);
      }
    }
    
    // Escape to exit fullscreen (only when in fullscreen mode)
    if (input.key === 'Escape' && input.type === 'keyDown' && mainWindow.isFullScreen()) {
      event.preventDefault();
      // Request exit - renderer will handle password protection if enabled
      mainWindow.webContents.send('request-fullscreen-exit');
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // Unregister all shortcuts
  globalShortcut.unregisterAll();

  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (keepAwakeBlocker !== null) powerSaveBlocker.stop(keepAwakeBlocker);
  nativeCapture.stop();
  voiceCapture.stop();
  micMeterCapture.stop();
  stopPlayout();
  // Stop Studio Sync server
  if (cloudSyncServer) {
    cloudSyncServer.stop();
  }
  // Bridge server will be cleaned up automatically when the main process exits
});
