const { contextBridge, ipcRenderer, webUtils } = require('electron');

const subscribe = (channel, callback) => {
  ipcRenderer.on(channel, callback);
  return () => ipcRenderer.removeListener(channel, callback);
};

// Where the built-in bridge listens: 8080, or a free port nearby when another program has 8080
const argValue = (name) => process.argv.find(arg => arg.startsWith(`${name}=`))?.slice(name.length + 1);
const bridgePort = Number(argValue('--mipi-bridge-port')) || 8080;

contextBridge.exposeInMainWorld('electronAPI', {
  bridgePort,
  /** True when the bridge moved off 8080 at this start (another program holds it). */
  bridgePortMoved: process.argv.includes('--mipi-bridge-port-moved'),

  getBridgeStatus: () => ipcRenderer.invoke('bridge-status'),
  onBridgeMessage: (callback) => ipcRenderer.on('bridge-message', callback),
  removeBridgeListener: (callback) => ipcRenderer.removeListener('bridge-message', callback),
  
  // The app's own title bar, on Wayland where the window manager draws none
  windowControls: {
    customFrame: process.argv.includes('--mipi-custom-frame'),
    minimize: () => ipcRenderer.invoke('window-minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window-toggle-maximize'),
    isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
    close: () => ipcRenderer.invoke('window-close'),
    onMaximized: (callback) => subscribe('window-maximized', (_event, maximized) => callback(maximized)),
  },

  // The broadcasting dashboard in a window of its own, for a second screen
  dashboardWindow: {
    open: (displayId) => ipcRenderer.invoke('dashboard-window-open', displayId),
    close: () => ipcRenderer.invoke('dashboard-window-close'),
    getState: () => ipcRenderer.invoke('dashboard-window-state'),
    onChanged: (callback) => subscribe('dashboard-window-changed', (_event, open) => callback(open)),
  },

  /** Tells the main process which language the page shows, for its own dialogs. */
  setLanguage: (language) => ipcRenderer.send('ui-language', language),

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
    /** Tells the app whether a player or cart is on air, so closing the window asks first. */
    reportOnAir: (onAir) => ipcRenderer.send('playout-on-air', onAir),
    /** On air or automation running: the computer must not go to sleep. */
    reportKeepAwake: (keepAwake) => ipcRenderer.send('playout-keep-awake', keepAwake),
    pickFiles: (multiple) => ipcRenderer.invoke('playout-pick-files', multiple),
    getPathForFile: (file) => webUtils.getPathForFile(file),
    pickFolder: () => ipcRenderer.invoke('playout-pick-folder'),
    scanLibrary: (folders) => ipcRenderer.invoke('playout-library-scan', folders),
    describe: (paths) => ipcRenderer.invoke('playout-describe', paths),
    onLibraryProgress: (callback) => subscribe('playout-library-progress', (_event, progress) => callback(progress)),
    listMultichannelSinks: () => ipcRenderer.invoke('playout-pw-sinks'),
    pipewireSinkSerials: () => ipcRenderer.invoke('playout-pw-serials'),
    ensurePairOutput: (sinkName, offset) => ipcRenderer.invoke('playout-pw-ensure', sinkName, offset),
    loadData: () => ipcRenderer.invoke('playout-data-load'),
    saveData: (data) => ipcRenderer.invoke('playout-data-save', data),
    exportData: (data) => ipcRenderer.invoke('playout-data-export', data),
    importData: () => ipcRenderer.invoke('playout-data-import'),
    checkFiles: (paths) => ipcRenderer.invoke('playout-check-files', paths),
    /** The title an internet stream announces (Icecast/Shoutcast), as it changes. */
    onStreamTitle: (callback) => subscribe('playout-stream-title', (_event, url, title) => callback(url, title)),
  },

  // Broadcast tools: as-run log, now playing, voice tracks, fallback folder
  broadcast: {
    asRunAppend: (entry) => ipcRenderer.invoke('asrun-append', entry),
    asRunDays: () => ipcRenderer.invoke('asrun-days'),
    asRunExport: (from, to) => ipcRenderer.invoke('asrun-export', from, to),
    asRunOpenFolder: () => ipcRenderer.invoke('asrun-open-folder'),
    publishNowPlaying: (payload) => ipcRenderer.invoke('nowplaying-publish', payload),
    pickNowPlayingFile: () => ipcRenderer.invoke('nowplaying-pick-file'),
    saveVoiceTrack: (data, name) => ipcRenderer.invoke('voicetrack-save', data, name),
    listFallback: (folder) => ipcRenderer.invoke('fallback-list', folder),
    /** News files: size and modification time (null when missing). */
    newsStat: (paths) => ipcRenderer.invoke('news-stat', paths),
    /** Where the app keeps a downloaded news file when no file was chosen. */
    newsPath: (id, url) => ipcRenderer.invoke('news-path', id, url),
    /** Downloads a news file over the old one. */
    newsDownload: (url, path, auth) => ipcRenderer.invoke('news-download', url, path, auth),
    // One channel of a multichannel PipeWire input, for voice tracks (Linux)
    voiceCapture: {
      start: (options) => ipcRenderer.invoke('voice-native-start', options),
      stop: () => ipcRenderer.invoke('voice-native-stop'),
      onData: (callback) => subscribe('voice-native-data', (_event, samples) => callback(samples)),
      onEnded: (callback) => subscribe('voice-native-ended', (_event, reason) => callback(reason)),
    },
    // The microphone meter on the dashboard, from one channel of a PipeWire input (Linux)
    micMeter: {
      start: (options) => ipcRenderer.invoke('mic-meter-native-start', options),
      stop: () => ipcRenderer.invoke('mic-meter-native-stop'),
      onLevel: (callback) => subscribe('mic-meter-native-level', (_event, peak) => callback(peak)),
      onEnded: (callback) => subscribe('mic-meter-native-ended', (_event, reason) => callback(reason)),
    },
  },

  // The music database: labels and planning data, play history and export
  catalog: {
    load: () => ipcRenderer.invoke('catalog-load'),
    save: (catalog) => ipcRenderer.invoke('catalog-save', catalog),
    playStats: () => ipcRenderer.invoke('catalog-play-stats'),
    history: (query) => ipcRenderer.invoke('catalog-history', query),
    exportCsv: (name, rows) => ipcRenderer.invoke('catalog-export-csv', name, rows),
  },

  // The format planner: formats and settings, and what was on air lately
  planner: {
    load: () => ipcRenderer.invoke('planner-load'),
    save: (planner) => ipcRenderer.invoke('planner-save', planner),
    recent: (since) => ipcRenderer.invoke('planner-recent', since),
    days: () => ipcRenderer.invoke('planner-days'),
    loadDay: (date) => ipcRenderer.invoke('planner-day-load', date),
    saveDay: (date, plan) => ipcRenderer.invoke('planner-day-save', date, plan),
    deleteDay: (date) => ipcRenderer.invoke('planner-day-delete', date),
  },

  // Commercials: advertisers, campaigns and blocks, and the schedule per date
  ads: {
    load: () => ipcRenderer.invoke('ads-load'),
    save: (ads) => ipcRenderer.invoke('ads-save', ads),
    days: () => ipcRenderer.invoke('ads-days'),
    loadDay: (date) => ipcRenderer.invoke('ads-day-load', date),
    saveDay: (date, day) => ipcRenderer.invoke('ads-day-save', date, day),
    deleteDay: (date) => ipcRenderer.invoke('ads-day-delete', date),
    aired: (from, to) => ipcRenderer.invoke('ads-aired', from, to),
  },

  // Saved playlists, and M3U files
  playlists: {
    list: () => ipcRenderer.invoke('playlists-list'),
    all: () => ipcRenderer.invoke('playlists-all'),
    load: (name) => ipcRenderer.invoke('playlists-load', name),
    save: (name, items) => ipcRenderer.invoke('playlists-save', name, items),
    remove: (name) => ipcRenderer.invoke('playlists-delete', name),
    importM3u: () => ipcRenderer.invoke('playlists-import-m3u'),
    exportM3u: (name, items) => ipcRenderer.invoke('playlists-export-m3u', name, items),
  },

  // Daily backups in the app's data folder
  backup: {
    hasToday: () => ipcRenderer.invoke('backup-has-today'),
    saveToday: (json) => ipcRenderer.invoke('backup-save-today', json),
    openFolder: () => ipcRenderer.invoke('backup-open-folder'),
  },

  // Updates (GitHub releases)
  updater: {
    getState: () => ipcRenderer.invoke('updater-get-state'),
    check: () => ipcRenderer.invoke('updater-check'),
    download: () => ipcRenderer.invoke('updater-download'),
    install: () => ipcRenderer.invoke('updater-install'),
    onState: (callback) => subscribe('updater-state', (_event, state) => callback(state)),
  },

  // Studio Sync server (stored as "cloud sync" for older settings)
  cloudSync: {
    startServer: (port, apiKey) => ipcRenderer.invoke('cloud-sync-start-server', port, apiKey),
    stopServer: () => ipcRenderer.invoke('cloud-sync-stop-server'),
    getStatus: () => ipcRenderer.invoke('cloud-sync-server-status'),
    publishPlayout: (state, serverName) => ipcRenderer.send('cloud-sync-playout', state, serverName),
    onCommand: (callback) => subscribe('cloud-sync-command', (_event, id, command, client) => callback(id, command, client)),
    commandResult: (id, result) => ipcRenderer.send('cloud-sync-command-result', id, result)
  }
});
