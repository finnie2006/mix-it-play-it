const { contextBridge, ipcRenderer } = require('electron');

const subscribe = (channel, callback) => {
  ipcRenderer.on(channel, callback);
  return () => ipcRenderer.removeListener(channel, callback);
};

contextBridge.exposeInMainWorld('electronAPI', {
  getBridgeStatus: () => ipcRenderer.invoke('bridge-status'),
  onBridgeMessage: (callback) => ipcRenderer.on('bridge-message', callback),
  removeBridgeListener: (callback) => ipcRenderer.removeListener('bridge-message', callback),
  
  // Fullscreen control (for password protection)
  fullscreen: {
    setFullscreen: (enabled) => ipcRenderer.invoke('set-fullscreen', enabled),
    getState: () => ipcRenderer.invoke('get-fullscreen-state'),
    // Both subscriptions return an unsubscribe function so React effects can clean up
    onRequestExit: (callback) => subscribe('request-fullscreen-exit', callback),
    onFullscreenChanged: (callback) => subscribe('fullscreen-changed', callback)
  },
  
  // Cloud Sync Server
  cloudSync: {
    startServer: (port) => ipcRenderer.invoke('cloud-sync-start-server', port),
    stopServer: () => ipcRenderer.invoke('cloud-sync-stop-server'),
    getStatus: () => ipcRenderer.invoke('cloud-sync-server-status')
  }
});
