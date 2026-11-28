const { contextBridge, ipcRenderer, webUtils } = require('electron');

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

  // Built-in playout: pick audio files, and get the path of a dropped file
  playout: {
    pickFiles: (multiple) => ipcRenderer.invoke('playout-pick-files', multiple),
    getPathForFile: (file) => webUtils.getPathForFile(file),
    pickFolder: () => ipcRenderer.invoke('playout-pick-folder'),
    scanLibrary: (folders) => ipcRenderer.invoke('playout-library-scan', folders),
    describe: (paths) => ipcRenderer.invoke('playout-describe', paths),
    onLibraryProgress: (callback) => subscribe('playout-library-progress', (_event, progress) => callback(progress)),
    listMultichannelSinks: () => ipcRenderer.invoke('playout-pw-sinks'),
    ensurePairOutput: (sinkName, offset) => ipcRenderer.invoke('playout-pw-ensure', sinkName, offset),
    loadData: () => ipcRenderer.invoke('playout-data-load'),
    saveData: (data) => ipcRenderer.invoke('playout-data-save', data),
    exportData: (data) => ipcRenderer.invoke('playout-data-export', data),
    importData: () => ipcRenderer.invoke('playout-data-import'),
    checkFiles: (paths) => ipcRenderer.invoke('playout-check-files', paths),
  },

  // Cloud Sync Server
  cloudSync: {
    startServer: (port, apiKey) => ipcRenderer.invoke('cloud-sync-start-server', port, apiKey),
    stopServer: () => ipcRenderer.invoke('cloud-sync-stop-server'),
    getStatus: () => ipcRenderer.invoke('cloud-sync-server-status')
  }
});
