// The dashboard window's only bridge to the app: its fullscreen state. The page is sandboxed
// and fullscreen as a window (not through the page), which the page cannot leave by itself.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dashboardWindow', {
  isFullscreen: () => ipcRenderer.invoke('dashboard-window-is-fullscreen'),
  setFullscreen: (enabled) => ipcRenderer.invoke('dashboard-window-set-fullscreen', enabled === true),
  onFullscreenChanged: (callback) => {
    const listener = (_event, value) => callback(value === true);
    ipcRenderer.on('dashboard-window-fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('dashboard-window-fullscreen-changed', listener);
  },
});
