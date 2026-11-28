import { app, BrowserWindow, Menu, globalShortcut, ipcMain } from 'electron';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { registerMediaScheme, registerPlayout, stopPlayout } from './playoutMain.js';
import { spawn } from 'child_process';
import { createRequire } from 'module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow;
let cloudSyncServer = null;

// Multichannel RTA capture via PipeWire (see nativeAudioCapture.cjs)
const nativeAudio = createRequire(import.meta.url)(join(__dirname, 'nativeAudioCapture.cjs'));
const nativeCapture = new nativeAudio.NativeCapture();

const isDev = !app.isPackaged;

// Playout: fader start plays audio without a click in the window
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

registerMediaScheme();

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
      preload: join(__dirname, 'preload.js')
    },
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

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Handle fullscreen changes
  mainWindow.on('enter-full-screen', () => {
    console.log('Entered fullscreen mode');
  });

  mainWindow.on('leave-full-screen', () => {
    console.log('Left fullscreen mode');
  });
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
    sender.once('destroyed', () => nativeCapture.stop());
    sender.once('did-start-navigation', () => nativeCapture.stop());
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

// Cloud Sync Server IPC handlers
ipcMain.handle('cloud-sync-start-server', async (event, port = 8081, apiKey = '') => {
  try {
    if (cloudSyncServer) {
      return { success: false, message: 'Server already running' };
    }

    const require = createRequire(import.meta.url);
    const CloudSyncServer = require(join(__dirname, 'cloudSyncServer.cjs'));
    cloudSyncServer = new CloudSyncServer(port, apiKey);
    cloudSyncServer.start();

    return { success: true, message: `Cloud sync server started on port ${port}` };
  } catch (error) {
    console.error('Failed to start cloud sync server:', error);
    return { success: false, message: error.message };
  }
});

ipcMain.handle('cloud-sync-stop-server', async () => {
  try {
    if (cloudSyncServer) {
      cloudSyncServer.stop();
      cloudSyncServer = null;
      return { success: true, message: 'Cloud sync server stopped' };
    }
    return { success: false, message: 'Server not running' };
  } catch (error) {
    console.error('Failed to stop cloud sync server:', error);
    return { success: false, message: error.message };
  }
});

ipcMain.handle('cloud-sync-server-status', async () => {
  if (cloudSyncServer && cloudSyncServer.isRunning) {
    return {
      running: true,
      port: cloudSyncServer.port,
      configCount: cloudSyncServer.getConfigCount()
    };
  }
  return { running: false };
});

app.whenReady().then(() => {
  registerPlayout();
  createWindow();
  startBridgeServer();

  // Handle keyboard shortcuts only when window has focus
  // Using 'before-input-event' ensures keys only trigger when the app window is focused
  // This prevents interference with other applications on multi-monitor setups
  mainWindow.webContents.on('before-input-event', (event, input) => {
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
  nativeCapture.stop();
  stopPlayout();
  // Stop cloud sync server
  if (cloudSyncServer) {
    cloudSyncServer.stop();
  }
  // Bridge server will be cleaned up automatically when the main process exits
});
