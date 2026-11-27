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
  
  // Multichannel RTA input via PipeWire (Linux); listSources() is empty elsewhere
  nativeAudio: {
    listSources: () => ipcRenderer.invoke('rta-native-list'),
    start: (options) => ipcRenderer.invoke('rta-native-start', options),
    setChannel: (channel) => ipcRenderer.invoke('rta-native-set-channel', channel),
    stop: () => ipcRenderer.invoke('rta-native-stop'),
    onData: (callback) => subscribe('rta-native-data', (_event, samples) => callback(samples)),
    onEnded: (callback) => subscribe('rta-native-ended', (_event, reason) => callback(reason)),
  },

  // Cloud Sync Server
  cloudSync: {
    startServer: (port, apiKey) => ipcRenderer.invoke('cloud-sync-start-server', port, apiKey),
    stopServer: () => ipcRenderer.invoke('cloud-sync-stop-server'),
    getStatus: () => ipcRenderer.invoke('cloud-sync-server-status')
  }
});
