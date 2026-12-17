const osc = require('osc');
const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Add HTTP client for radio software requests
const https = require('https');
const { URL } = require('url');
const os = require('os');
const integrations = require('./integrations');
const dashboard = require('./dashboard');
const discovery = require('./discovery');

// Settings file path
const SETTINGS_FILE = path.join(__dirname, '..', 'bridge-settings.json');

// Load settings from file or use environment variables
function loadSettings() {
  let settings = {};

  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = fs.readFileSync(SETTINGS_FILE, 'utf8');
      settings = JSON.parse(data);
    }
  } catch (error) {
    console.warn('⚠️ Could not load settings:', error.message);
  }

  return {
    mixer: {
      // No default: the bridge must not talk to whatever device happens to own a guessed IP.
      // The app sends the configured IP (update_mixer_ip); headless mode sets MIXER_IP.
      ip: process.env.MIXER_IP || settings.mixer?.ip || '',
      port: parseInt(process.env.MIXER_PORT) || settings.mixer?.port || 10024
    },
    bridge: {
      // Only reachable from this computer unless explicitly opened up.
      host: process.env.BRIDGE_HOST || settings.bridge?.host || '127.0.0.1',
      // Required for connections from other computers (ws://host:8080/?token=...).
      token: process.env.BRIDGE_TOKEN || settings.bridge?.token || ''
    },
    radioSoftware: settings.radioSoftware || {
      type: 'mairlist',
      host: 'localhost',
      port: 9300,
      enabled: false
    },
    faderMappings: settings.faderMappings || [],
    speakerMute: settings.speakerMute || {
      enabled: false,
      triggerChannels: [],
      muteType: 'bus',
      busNumber: 1,
      muteGroupNumber: 1,
      threshold: 10,
      description: 'Mute main speakers when mics are open'
    }
  };
}

// Load initial settings
const config = loadSettings();

// Configuration - Make MIXER_IP dynamic and allow runtime updates
let MIXER_IP = config.mixer.ip;
const MIXER_PORT = config.mixer.port;
const BRIDGE_PORT = parseInt(process.env.BRIDGE_PORT) || 8080;
// Network access can be changed at runtime from the app (Advanced Settings), unless the
// environment or bridge-settings.json pins it: then those win and the app only sees the state.
const NETWORK_ACCESS_PINNED = !!(process.env.BRIDGE_HOST || process.env.BRIDGE_TOKEN ||
    loadSettingsFileBridge().host || loadSettingsFileBridge().token);
let BRIDGE_HOST = config.bridge.host;
let BRIDGE_TOKEN = config.bridge.token;

function loadSettingsFileBridge() {
    try {
        return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).bridge || {};
    } catch {
        return {};
    }
}
const LOCAL_OSC_PORT = 10023;

console.log(`🎛️ Mix It Play It bridge starting on ${BRIDGE_HOST}:${BRIDGE_PORT}...`);

// Radio software configuration - Load from settings
let radioConfig = config.radioSoftware.enabled ? config.radioSoftware : null;

// Fader mapping state
let faderStates = new Map();
let activeMappings = config.faderMappings.filter(m => m.enabled);

// Speaker mute configuration and state
let speakerMuteConfig = config.speakerMute.enabled ? config.speakerMute : null;
let isSpeakerMuted = false;

// VU meter state - IMPLEMENT BACKEND FUNCTIONALITY
let metersSubscribed = false;
let lastMeterData = {
    channels: Array(40).fill(-90), // Initialize with -90dB (silence)
    buses: Array(6).fill(-90), // Initialize 6 bus meters with -90dB (silence)
    timestamp: Date.now()
};

// Dynamics meter state (gate and compressor reduction)
let dynamicsSubscribed = false;
let lastDynamicsData = {
    channels: Array(16).fill(null).map(() => ({ gate: 0, comp: 0 })),
    timestamp: Date.now()
};

// Store firmware version
let firmwareVersion = null;

// State the app reports (fader/mute logic runs in the app), used by the HTTP API and Companion
let appState = { onAir: false, speakerMuted: false, silenceAlarm: false };
// What the app's broadcasting dashboard shows, for the browser dashboard at /dashboard
let dashboardState = null;
let dashboardPublisher = null;
const companion = new integrations.CompanionPusher();
// The app's built-in playout, for Stream Deck buttons (GET/POST /api/playout...) and Companion
let playoutState = null;
let playoutHost = null;
const pendingPlayout = new Map();
let playoutCommandId = 0;
const PLAYOUT_COMMAND_TIMEOUT_MS = 3000;

/** Passes a button to the app and waits for its answer. */
function runPlayoutCommand(command) {
    if (!playoutHost || playoutHost.readyState !== WebSocket.OPEN) {
        return Promise.resolve({ ok: false, status: 503, error: 'The app is not running' });
    }
    const id = ++playoutCommandId;
    return new Promise(resolve => {
        const timer = setTimeout(() => {
            pendingPlayout.delete(id);
            resolve({ ok: false, status: 504, error: 'The app did not answer' });
        }, PLAYOUT_COMMAND_TIMEOUT_MS);
        pendingPlayout.set(id, result => {
            clearTimeout(timer);
            pendingPlayout.delete(id);
            resolve(result);
        });
        try {
            playoutHost.send(JSON.stringify({ type: 'playout_command', id, command }));
        } catch (error) {
            pendingPlayout.get(id)({ ok: false, status: 503, error: 'Could not reach the app' });
        }
    });
}

/** The app is gone: no stale playout on the buttons, and no button left waiting. */
function dropPlayoutHost() {
    playoutHost = null;
    playoutState = null;
    for (const finish of [...pendingPlayout.values()]) finish({ ok: false, status: 503, error: 'The app closed' });
    pushCompanionState();
}

/** Asks the mixer for its mute groups; the answers arrive as /config/mute/<n>. */
function requestMuteGroups() {
    if (!oscPort || !oscPort.socket) return;
    for (let n = 1; n <= MUTE_GROUP_COUNT; n++) {
        oscPort.send({ address: `/config/mute/${n}`, args: [] });
    }
}

/**
 * Switches mute group 1-4 (mode on, off or toggle). A toggle of a group not read yet turns it on.
 * Returns { ok, active } or { ok: false, status, error }.
 */
function setMuteGroup(group, mode) {
    if (!Number.isInteger(group) || group < 1 || group > MUTE_GROUP_COUNT) {
        return { ok: false, status: 400, error: `Mute group must be 1-${MUTE_GROUP_COUNT}` };
    }
    if (!oscPort || !oscPort.socket || !mixerConnected) {
        return { ok: false, status: 503, error: 'Mixer not connected' };
    }
    const active = mode === 'toggle' ? !muteGroups[group - 1] : mode === 'on';
    oscPort.send({ address: `/config/mute/${group}`, args: [{ type: 'i', value: active ? 1 : 0 }] });
    muteGroups[group - 1] = active;
    console.log(`🔇 Mute group ${group} ${active ? 'on' : 'off'} (HTTP API)`);
    pushCompanionState();
    return { ok: true, active };
}

function currentStatus() {
    const scene = currentSceneId !== null ? sceneList[currentSceneId] : null;
    return {
        mixerConnected,
        mixerIP: MIXER_IP,
        onAir: !!appState.onAir,
        speakerMuted: !!appState.speakerMuted,
        silenceAlarm: !!appState.silenceAlarm,
        sceneNumber: currentSceneId !== null ? currentSceneId + 1 : null,
        sceneName: scene ? scene.name || '' : '',
        muteGroups: [...muteGroups],
        radioSoftware: radioConfig ? radioConfig.type : null
    };
}

function pushCompanionState() {
    companion.push({ ...currentStatus(), playout: playoutState }).then(results => {
        const failed = results.filter(r => !r.ok);
        if (failed.length > 0) {
            console.warn(`🎛️ Companion: could not set ${failed.map(f => f.name).join(', ')} (${failed[0].error}). Create these custom variables in Companion.`);
        }
    });
}

// Scene state
let sceneList = []; // Will be populated when mixer connects
let currentSceneId = null;
let sceneListRequesting = false; // Prevent simultaneous requests
let sceneResponseCount = 0; // Track how many responses we've received

// Mixer validation state
let mixerConnected = false;
// The mixer's four mute groups (/config/mute/1-4): true active, false off, null not read yet
const MUTE_GROUP_COUNT = 4;
let muteGroups = Array(MUTE_GROUP_COUNT).fill(null);
let lastMixerResponse = null;
let validationTimer = null;
// One renewal timer each: a mixer that drops out and comes back (every time on a shaky network)
// subscribes again, and must not add another timer every time
let metersRenewTimer = null;
let dynamicsRenewTimer = null;
let xremoteTimer = null;

// Parse meter blob for /meters/1 based on debug findings
function parseMeterBlob(blob) {
    const buffer = Buffer.from(blob);
    if (buffer.length < 4) return null;

    // First 4 bytes = count of meter values (big-endian)
    const count = buffer.readInt32BE(0);
    
    const values = [];
    for (let i = 0; i < count; i++) {
        const offset = 4 + i * 2; // Each meter value is 2 bytes
        if (offset + 2 > buffer.length) break;
        
        // Read 16-bit value as little-endian and treat as signed
        const val = buffer.readInt16LE(offset);
        values.push(val / 256.0); // Convert to dB (adjusted for 16-bit values)
    }

    return values;
}

// Parse dynamics meter blob for /meters/6 (gate and compressor reduction)
// /meters/6 structure: 39 values total
// Values 0-15: Channel 1-16 gate reduction
// Values 16-31: Channel 1-16 compressor reduction
// Values 32-37: Bus 1-6 compressor reduction
// Value 38: LR main compressor reduction
function parseDynamicsBlob(blob) {
    const buffer = Buffer.from(blob);
    if (buffer.length < 4) return null;

    // First 4 bytes = count of meter values (big-endian)
    const count = buffer.readInt32BE(0);
    
    const values = [];
    for (let i = 0; i < count; i++) {
        const offset = 4 + i * 2; // Each meter value is 2 bytes
        if (offset + 2 > buffer.length) break;
        
        // Read 16-bit value as little-endian and treat as signed
        const val = buffer.readInt16LE(offset);
        values.push(val / 256.0); // Convert to dB (gain reduction)
    }

    return values;
}

// Broadcast speaker mute status to all clients
function broadcastSpeakerMuteStatus(muted) {
  const statusMessage = JSON.stringify({
    type: 'speaker_mute_status',
    muted: muted,
    config: speakerMuteConfig,
    timestamp: Date.now()
  });

  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(statusMessage);
      } catch (error) {
        console.error('Error sending speaker mute status to client:', error);
      }
    }
  });
}

// Get effective trigger channels for speaker mute (supporting name-based mapping)
function getEffectiveSpeakerMuteTriggerChannels() {
  if (!speakerMuteConfig) return [];

  // If following channel names, look up current positions of those names
  if (speakerMuteConfig.followChannelNames && speakerMuteConfig.triggerChannelNames) {
    const effectiveChannels = [];
    
    for (const channelName of speakerMuteConfig.triggerChannelNames) {
      const foundChannel = findChannelByName(channelName);
      if (foundChannel !== null) {
        effectiveChannels.push(foundChannel);
      } else {
        console.warn(`⚠️ Speaker mute trigger channel with name "${channelName}" not found`);
      }
    }
    
    return effectiveChannels;
  }

  // Fall back to traditional channel positions
  return speakerMuteConfig.triggerChannels || [];
}

// Find channel by name
function findChannelByName(channelName) {
  const channelNames = config.channelNames || {};
  for (const [channel, name] of Object.entries(channelNames)) {
    if (name && name.toLowerCase().trim() === channelName.toLowerCase().trim()) {
      return parseInt(channel);
    }
  }
  return null;
}

// Process speaker mute logic
function processSpeakerMute() {
  if (!speakerMuteConfig) return;

  // Get effective trigger channels (supporting name-based mapping)
  const effectiveTriggerChannels = getEffectiveSpeakerMuteTriggerChannels();

  // Check if any trigger channels are above threshold AND not muted
  const shouldMute = effectiveTriggerChannels.some(channel => {
    const state = faderStates.get(channel);
    // Only trigger if fader is above threshold AND channel is NOT muted
    return state && state.value >= speakerMuteConfig.threshold && !state.muted;
  });

  // Only send command if mute state has changed. The state only changes when the
  // command went out, so a dropped command is retried on the next fader update.
  if (shouldMute !== isSpeakerMuted) {
    if (shouldMute) {
      console.log(`🔇 Muting speakers - mic channels active (channels: ${effectiveTriggerChannels.join(', ')})`);
    } else {
      console.log(`🔊 Unmuting speakers - no mic channels active`);
    }
    if (sendSpeakerMuteCommand(shouldMute)) {
      isSpeakerMuted = shouldMute;
    }
  }
}

/** Returns true when the new state took effect (sent, or indicator-only mode). */
function sendSpeakerMuteCommand(mute) {
  if (!speakerMuteConfig) return false;

  // Indicator only: never touch a bus or mute group
  if (speakerMuteConfig.muteType === 'none') {
    broadcastSpeakerMuteStatus(mute);
    return true;
  }

  if (!oscPort || !oscPort.socket) return false;

  let oscCommand;

  if (speakerMuteConfig.muteType === 'bus') {
    // Bus mute: /bus/1/mix/on with 0 (mute) or 1 (unmute)
    oscCommand = {
      address: `/bus/${speakerMuteConfig.busNumber || 1}/mix/on`,
      args: [{ type: 'i', value: mute ? 0 : 1 }]
    };
  } else {
    // Mute group: /config/mute/1 with 1 (activate) or 0 (deactivate)
    oscCommand = {
      address: `/config/mute/${speakerMuteConfig.muteGroupNumber || 1}`,
      args: [{ type: 'i', value: mute ? 1 : 0 }]
    };
    const group = speakerMuteConfig.muteGroupNumber || 1;
    if (group >= 1 && group <= MUTE_GROUP_COUNT) muteGroups[group - 1] = mute;
  }

  oscPort.send(oscCommand);
  console.log(`🔇 Sent speaker ${mute ? 'mute' : 'unmute'} command: ${oscCommand.address}`);

  // Broadcast speaker mute status to clients
  broadcastSpeakerMuteStatus(mute);
  return true;
}

// Fader mapping processing function
function processFaderUpdate(channel, value) {
  const currentState = faderStates.get(channel) || {
    channel,
    value: 0,
    isActive: false,
    commandExecuted: false
  };

  const previousValue = currentState.value;
  currentState.value = value;
  // Store before the speaker-mute check so it sees a channel's very first update
  faderStates.set(channel, currentState);

  // Process speaker mute logic
  processSpeakerMute();

  // Find mappings for this channel
  const relevantMappings = activeMappings.filter(mapping => {
    if (mapping.isStereo) {
      return channel === mapping.channel; // Only consider the primary channel for stereo mappings
    }
    return channel === mapping.channel;
  });

  let isActive = false;
  let commandExecuted = false;

  for (const mapping of relevantMappings) {
    // Check for fade up trigger
    const shouldFadeUp = shouldTriggerFadeUp(mapping, channel, value, previousValue);

    // Check for fade down trigger
    const shouldFadeDown = shouldTriggerFadeDown(mapping, channel, value, previousValue);

    // --- Listen to mute logic ---
    let isMuted = false;
    if (mapping.listenToMute) {
      // Try to get mute state for this channel
      if (typeof currentState.muted === 'boolean') {
        isMuted = currentState.muted;
      }
    }

    if (shouldFadeUp) {
      // If listenToMute is enabled and currently muted, do NOT run the start command
      if (!(mapping.listenToMute && isMuted)) {
        console.log(`🎚️ Triggering fade UP mapping for channel ${channel}: ${mapping.command}`);
        executeRadioCommand(mapping.command);
        commandExecuted = true;
        currentState.lastTriggered = Date.now();
      } else {
        console.log(`⏸️ Fade UP ignored for channel ${channel} (muted, listenToMute enabled)`);
      }
    }

    if (shouldFadeDown && mapping.fadeDownCommand) {
      console.log(`🎚️ Triggering fade DOWN mapping for channel ${channel}: ${mapping.fadeDownCommand}`);
      executeRadioCommand(mapping.fadeDownCommand);
      commandExecuted = true;
      currentState.lastTriggered = Date.now();
    }

    // Check if fader is above threshold (active state)
    if (value >= mapping.threshold) {
      isActive = true;
    }
  }

  currentState.isActive = isActive;
  currentState.commandExecuted = commandExecuted;
  faderStates.set(channel, currentState);

  // Broadcast fader state to clients
  if (relevantMappings.length > 0) {
    broadcastFaderUpdate(channel, isActive, commandExecuted);
  }
}

function shouldTriggerFadeUp(mapping, channel, currentValue, previousValue) {
  // Only trigger when crossing the threshold upwards
  const wasAboveThreshold = previousValue >= mapping.threshold;
  const isAboveThreshold = currentValue >= mapping.threshold;

  // Trigger when going from below threshold to above threshold
  return !wasAboveThreshold && isAboveThreshold;
}

function shouldTriggerFadeDown(mapping, channel, currentValue, previousValue) {
  if (!mapping.fadeDownThreshold || !mapping.fadeDownCommand) {
    return false;
  }

  // Only trigger when crossing the fade down threshold downwards
  const wasAboveFadeDownThreshold = previousValue >= mapping.fadeDownThreshold;
  const isBelowFadeDownThreshold = currentValue < mapping.fadeDownThreshold;

  // Trigger when going from above fade down threshold to below fade down threshold
  return wasAboveFadeDownThreshold && isBelowFadeDownThreshold;
}

async function executeRadioCommand(command) {
  if (!radioConfig) {
    console.warn('⚠️ Radio software not configured, cannot execute command');
    return;
  }

  try {
    console.log(`📻 Executing ${radioConfig.type} command: ${command}`);
    console.log(`📻 Target: ${radioConfig.host}:${radioConfig.port}`);

    const result = await sendRadioCommand(command, radioConfig);
    console.log(`✅ Radio command executed successfully: ${command}`);
    console.log(`📋 Response (${result.statusCode}): ${result.response}`);

  } catch (error) {
    console.error('❌ Failed to execute radio command:', error);
  }
}

// Broadcast fader update to all clients
function broadcastFaderUpdate(channel, isActive, commandExecuted) {
  const updateMessage = JSON.stringify({
    type: 'fader_update',
    channel: channel,
    isActive: isActive,
    commandExecuted: commandExecuted,
    timestamp: Date.now()
  });

  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(updateMessage);
      } catch (error) {
        console.error('Error sending fader update to client:', error);
      }
    }
  });
}

// Broadcast VU meter update to all clients - IMPLEMENT
function broadcastMeterUpdate(meterData) {
    const updateMessage = JSON.stringify({
        type: 'vu_meters',
        data: meterData,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(updateMessage);
            } catch (error) {
                console.error('Error sending meter update to client:', error);
            }
        }
    });
}

// Broadcast dynamics meter update to all clients
function broadcastDynamicsUpdate(dynamicsData) {
    const updateMessage = JSON.stringify({
        type: 'dynamics_meters',
        channels: dynamicsData.channels,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(updateMessage);
            } catch (error) {
                console.error('Error sending dynamics update to client:', error);
            }
        }
    });
}

// Subscribe to VU meters - IMPLEMENT
function subscribeToMeters() {
    if (!oscPort || !oscPort.socket) {
        console.log('📊 Cannot subscribe to meters - OSC port not ready');
        return;
    }

    // Send meter subscription message
    oscPort.send({
        address: '/meters',
        args: [{ type: 's', value: '/meters/1' }]
    });

    metersSubscribed = true;

    // Re-subscribe every 5 seconds to maintain connection
    clearInterval(metersRenewTimer);
    metersRenewTimer = setInterval(() => {
        if (oscPort && oscPort.socket && mixerConnected) {
            oscPort.send({
                address: '/meters',
                args: [{ type: 's', value: '/meters/1' }]
            });
        }
    }, 5000);
}

// Subscribe to dynamics meters (gate and compressor reduction)
// /meters/6 returns 39 values: 16 gate + 16 channel comp + 6 bus comp + 1 LR comp
// NO channel argument - this endpoint returns ALL dynamics at once
function subscribeToDynamics() {
    if (!oscPort || !oscPort.socket) {
        console.log('📊 Cannot subscribe to dynamics - OSC port not ready');
        return;
    }

    // Send dynamics meter subscription message - NO channel argument
    oscPort.send({
        address: '/meters',
        args: [{ type: 's', value: '/meters/6' }]
    });

    dynamicsSubscribed = true;

    // Re-subscribe every 5 seconds to maintain connection
    clearInterval(dynamicsRenewTimer);
    dynamicsRenewTimer = setInterval(() => {
        if (oscPort && oscPort.socket && mixerConnected) {
            oscPort.send({
                address: '/meters',
                args: [{ type: 's', value: '/meters/6' }]
            });
        }
    }, 5000);
}

// Scene management functions
// Scenes are 0-63 in the app (mixer uses 1-64). Reject anything else (NaN, floats, out of range)
// so a malformed request can never load or overwrite an unintended snapshot.
function isValidSceneId(id) {
    return Number.isInteger(id) && id >= 0 && id < 64;
}

function loadScene(sceneId) {
    if (!oscPort || !oscPort.socket) {
        console.error('🎬 Cannot load scene - OSC port not ready');
        return false;
    }

    console.log(`🎬 Loading scene ${sceneId}`);
    
    // Send scene load command: /-snap/load with scene index (1-64, not 0-63)
    oscPort.send({
        address: '/-snap/load',
        args: [{ type: 'i', value: sceneId + 1 }]
    });

    currentSceneId = sceneId;
    pushCompanionState();

    // Broadcast to all clients
    const message = JSON.stringify({
        type: 'scene_loaded',
        sceneId: sceneId,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(message);
            } catch (error) {
                console.error('Error sending scene loaded notification:', error);
            }
        }
    });
    return true;
}

function saveScene(sceneId, name) {
    if (!oscPort || !oscPort.socket) {
        console.error('🎬 Cannot save scene - OSC port not ready');
        return;
    }

    console.log(`🎬 Saving current state to scene ${sceneId}${name ? ` as "${name}"` : ''}`);
    
    // Send scene save command: /-snap/save with scene index (1-64, not 0-63)
    oscPort.send({
        address: '/-snap/save',
        args: [{ type: 'i', value: sceneId + 1 }]
    });

    // If name is provided, also set the scene name
    if (name) {
        // Set scene name: /-snap/01/name (scenes use 1-64 indexing)
        const sceneIndex = String(sceneId + 1).padStart(2, '0');
        oscPort.send({
            address: `/-snap/${sceneIndex}/name`,
            args: [{ type: 's', value: name }]
        });
    }

    // Update scene list
    requestSceneList();

    // Broadcast to all clients
    const message = JSON.stringify({
        type: 'scene_saved',
        sceneId: sceneId,
        name: name,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(message);
            } catch (error) {
                console.error('Error sending scene saved notification:', error);
            }
        }
    });
}

function requestSceneList() {
    if (!oscPort || !oscPort.socket) {
        console.log('🎬 Cannot request scene list - OSC port not ready');
        return;
    }

    // Prevent multiple simultaneous requests
    if (sceneListRequesting) {
        console.log('🎬 Scene list request already in progress, skipping...');
        return;
    }

    sceneListRequesting = true;
    sceneResponseCount = 0;
    
    // Initialize scene list with empty entries
    sceneList = Array.from({ length: 64 }, (_, i) => ({
        id: i,
        name: '',
        timestamp: Date.now()
    }));
    
    // Clear any existing timeouts
    if (global.sceneListRequestTimeout) {
        clearTimeout(global.sceneListRequestTimeout);
    }
    if (global.sceneListBroadcastTimeout) {
        clearTimeout(global.sceneListBroadcastTimeout);
    }
    
    // Set a timeout to finalize the request even if we don't get all responses
    global.sceneListRequestTimeout = setTimeout(() => {
        broadcastSceneList();
        sceneListRequesting = false;
        global.sceneListRequestTimeout = null;
    }, 8000); // 8 second timeout to allow for slower responses
    
    // Request scene names with proper X-Air format
    // Send requests in batches with delays to avoid overwhelming the mixer
    let batchIndex = 0;
    const batchSize = 8; // Send 8 requests at a time
    const batchDelay = 100; // 100ms delay between batches
    
    const sendBatch = () => {
        const startIdx = batchIndex * batchSize;
        const endIdx = Math.min(startIdx + batchSize, 64);
        
        for (let i = startIdx; i < endIdx; i++) {
            const sceneIndex = String(i + 1).padStart(2, '0');
            oscPort.send({
                address: `/-snap/${sceneIndex}/name`,
                args: []
            });
        }
        
        batchIndex++;
        if (batchIndex * batchSize < 64) {
            setTimeout(sendBatch, batchDelay);
        }
    };
    
    sendBatch();

    // Also request current scene index
    oscPort.send({
        address: '/-snap/index',
        args: []
    });
}

function broadcastSceneList() {
    pushCompanionState();
    const message = JSON.stringify({
        type: 'scene_list',
        scenes: sceneList,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(message);
            } catch (error) {
                console.error('Error sending scene list to client:', error);
            }
        }
    });
}

// Channel properties to copy/swap
const CHANNEL_PROPERTIES = [
    'config/name',
    'config/color',
    'config/insrc',
    'preamp/hpf',
    'preamp/hpon',
    'preamp/invert',
    'gate/on',
    'gate/mode',
    'gate/thr',
    'gate/range',
    'gate/attack',
    'gate/hold',
    'gate/release',
    'gate/keysrc',
    'gate/filter/on',
    'gate/filter/type',
    'gate/filter/f',
    'dyn/on',
    'dyn/mode',
    'dyn/det',
    'dyn/env',
    'dyn/thr',
    'dyn/ratio',
    'dyn/knee',
    'dyn/mgain',
    'dyn/attack',
    'dyn/hold',
    'dyn/release',
    'dyn/mix',
    'dyn/auto',
    'dyn/keysrc',
    'dyn/filter/on',
    'dyn/filter/type',
    'dyn/filter/f',
    'insert/on',
    'insert/fxslot',
    'eq/on',
    'eq/1/type',
    'eq/1/f',
    'eq/1/g',
    'eq/1/q',
    'eq/2/type',
    'eq/2/f',
    'eq/2/g',
    'eq/2/q',
    'eq/3/type',
    'eq/3/f',
    'eq/3/g',
    'eq/3/q',
    'eq/4/type',
    'eq/4/f',
    'eq/4/g',
    'eq/4/q',
    'mix/on',
    'mix/fader',
    'mix/pan',
    'mix/lr',
    'grp/dca',
    'grp/mute',
    'automix/group',
    'automix/weight'
];

// Bus send properties for each channel (1-6)
const BUS_SEND_PROPERTIES = [
    'mix/01/on',
    'mix/01/level',
    'mix/01/pan',
    'mix/01/tap',
    'mix/01/grpon',
    'mix/02/on',
    'mix/02/level',
    'mix/02/pan',
    'mix/02/tap',
    'mix/02/grpon',
    'mix/03/on',
    'mix/03/level',
    'mix/03/pan',
    'mix/03/tap',
    'mix/03/grpon',
    'mix/04/on',
    'mix/04/level',
    'mix/04/pan',
    'mix/04/tap',
    'mix/04/grpon',
    'mix/05/on',
    'mix/05/level',
    'mix/05/pan',
    'mix/05/tap',
    'mix/05/grpon',
    'mix/06/on',
    'mix/06/level',
    'mix/06/pan',
    'mix/06/tap',
    'mix/06/grpon'
];

// All properties combined
const ALL_CHANNEL_PROPERTIES = [...CHANNEL_PROPERTIES, ...BUS_SEND_PROPERTIES];

// Read all properties of a channel
async function readChannelProperties(channelIndex) {
    return new Promise((resolve, reject) => {
        if (!oscPort || !oscPort.socket) {
            reject(new Error('OSC port not ready'));
            return;
        }

        const channelNum = String(channelIndex + 1).padStart(2, '0');
        const properties = {};
        let responsesReceived = 0;
        const totalProperties = ALL_CHANNEL_PROPERTIES.length;

        console.log(`🔍 Reading ${totalProperties} properties from Channel ${channelIndex + 1}...`);

        const timeout = setTimeout(() => {
            console.log(`⏱️ Read timeout for Channel ${channelIndex + 1}, received ${responsesReceived}/${totalProperties} responses`);
            resolve(properties); // Return what we have
        }, 5000);

        const listener = (oscMessage) => {
            const addressPrefix = `/ch/${channelNum}/`;
            if (oscMessage.address && oscMessage.address.startsWith(addressPrefix)) {
                const propPath = oscMessage.address.substring(addressPrefix.length);
                if (ALL_CHANNEL_PROPERTIES.includes(propPath)) {
                    properties[propPath] = oscMessage.args;
                    responsesReceived++;

                    if (responsesReceived >= totalProperties) {
                        clearTimeout(timeout);
                        oscPort.off('message', listener);
                        console.log(`✅ Read complete for Channel ${channelIndex + 1}: ${responsesReceived} properties`);
                        resolve(properties);
                    }
                }
            }
        };

        oscPort.on('message', listener);

        // Request all properties
        ALL_CHANNEL_PROPERTIES.forEach(prop => {
            oscPort.send({
                address: `/ch/${channelNum}/${prop}`,
                args: []
            });
        });
    });
}

// Write properties to a channel
async function writeChannelProperties(channelIndex, properties) {
    if (!oscPort || !oscPort.socket) {
        throw new Error('OSC port not ready');
    }

    const channelNum = String(channelIndex + 1).padStart(2, '0');
    console.log(`📝 Writing ${Object.keys(properties).length} properties to Channel ${channelIndex + 1}...`);

    for (const [propPath, args] of Object.entries(properties)) {
        oscPort.send({
            address: `/ch/${channelNum}/${propPath}`,
            args: args || []
        });
        // Small delay to avoid overwhelming the mixer
        await new Promise(resolve => setTimeout(resolve, 10));
    }

    console.log(`✅ Write complete for Channel ${channelIndex + 1}`);
}

// Copy channel from source to target
async function copyChannel(sourceIndex, targetIndex) {
    console.log(`📋 Copying Channel ${sourceIndex + 1} → Channel ${targetIndex + 1}`);
    
    const sourceProperties = await readChannelProperties(sourceIndex);
    await writeChannelProperties(targetIndex, sourceProperties);
    
    console.log(`✅ Copy complete: Channel ${sourceIndex + 1} → Channel ${targetIndex + 1}`);
}

// Swap two channels
async function swapChannels(channel1Index, channel2Index) {
    console.log(`🔀 Swapping Channel ${channel1Index + 1} ↔ Channel ${channel2Index + 1}`);
    
    // Read both channels
    const [channel1Props, channel2Props] = await Promise.all([
        readChannelProperties(channel1Index),
        readChannelProperties(channel2Index)
    ]);
    
    // Write them swapped
    await Promise.all([
        writeChannelProperties(channel1Index, channel2Props),
        writeChannelProperties(channel2Index, channel1Props)
    ]);
    
    console.log(`✅ Swap complete: Channel ${channel1Index + 1} ↔ Channel ${channel2Index + 1}`);
}

// Function to send HTTP request to radio software
async function sendRadioCommand(command, config) {
    if (config.type === 'http') {
        const request = integrations.buildHttpCommandRequest(command, config);
        console.log(`📻 Sending HTTP command: ${request.method} ${request.url}`);
        return integrations.sendHttpRequest(request);
    }
    return new Promise((resolve, reject) => {
        let url, options, postData = null;

        if (config.type === 'radiodj') {
            // RadioDJ format: GET http://localhost:8090/opt?command=COMMANDFROMFADERMAPPING&auth=finn&arg=1
            const queryParams = new URLSearchParams({
                command: command,
                arg: '1'
            });

            // Add auth parameter if password is provided
            if (config.password) {
                queryParams.append('auth', config.password);
            }

            url = `http://${config.host}:${config.port}/opt?${queryParams.toString()}`;

            options = {
                method: 'GET',
                headers: {}
            };

            console.log(`📻 Sending RadioDJ command to ${url}`);
        } else {
            // mAirList format: POST with form data
            url = `http://${config.host}:${config.port}/execute`;
            postData = `command=${encodeURIComponent(command)}`;

            options = {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Content-Length': Buffer.byteLength(postData)
                }
            };

            // Add basic auth if credentials are provided for mAirList
            if (config.username && config.password) {
                const auth = Buffer.from(`${config.username}:${config.password}`).toString('base64');
                options.headers['Authorization'] = `Basic ${auth}`;
                console.log(`🔐 Using basic auth for mAirList: ${config.username}`);
            }

            console.log(`📻 Sending mAirList command to ${url}: ${command}`);
        }

        const parsedUrl = new URL(url);
        options.hostname = parsedUrl.hostname;
        options.port = parsedUrl.port;
        options.path = parsedUrl.pathname + parsedUrl.search;

        const req = http.request(options, (res) => {
            let data = '';

            res.on('data', (chunk) => {
                data += chunk;
            });

            res.on('end', () => {
                console.log(`✅ ${config.type} command executed successfully. Status: ${res.statusCode}`);
                console.log(`📋 Response: ${data}`);
                resolve({
                    success: true,
                    statusCode: res.statusCode,
                    response: data
                });
            });
        });

        req.on('error', (error) => {
            console.error(`❌ ${config.type} command failed: ${error.message}`);
            reject({
                success: false,
                error: error.message
            });
        });

        // Only write post data for mAirList
        if (postData) {
            req.write(postData);
        }

        req.end();
    });
}

// Create OSC UDP port with initial configuration.
// It is only opened once a mixer IP is known (see bottom of file and updateMixerIP).
let oscPort = new osc.UDPPort({
    localAddress: '0.0.0.0',
    localPort: LOCAL_OSC_PORT,
    remoteAddress: MIXER_IP || '127.0.0.1',
    remotePort: MIXER_PORT,
    metadata: true
});

// ---- WebSocket access control -------------------------------------------------
// Any web page open in a browser on this computer can open ws://localhost:8080,
// so connections are checked before they can load scenes or fire radio commands.
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const EXTRA_ALLOWED_ORIGINS = (process.env.BRIDGE_ALLOWED_ORIGINS || '')
    .split(',').map(o => o.trim()).filter(Boolean);

function isAllowedOrigin(origin) {
    // Node clients and tools send no Origin; the packaged Electron app loads from file://
    if (!origin || origin === 'null' || origin.startsWith('file://')) return true;
    if (EXTRA_ALLOWED_ORIGINS.includes(origin)) return true;
    try {
        return LOCAL_HOSTNAMES.has(new URL(origin).hostname);
    } catch {
        return false;
    }
}

function tokenMatches(provided) {
    if (!BRIDGE_TOKEN || typeof provided !== 'string') return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(BRIDGE_TOKEN);
    return a.length === b.length && require('crypto').timingSafeEqual(a, b);
}

function verifyClient({ origin, req }) {
    let token = null;
    try {
        token = new URL(req.url, 'ws://bridge').searchParams.get('token');
    } catch {
        token = null;
    }
    if (!isAllowedOrigin(origin)) {
        // The browser dashboard served by this bridge (http://<this pc>:8080/dashboard).
        // Always needs the token, also on this computer: a site that points its own
        // domain at 127.0.0.1 (DNS rebinding) looks same-origin too.
        if (dashboard.isSameOrigin(origin, req.headers.host) && tokenMatches(token)) return true;
        console.warn(`🛡️ Rejected bridge connection from web origin ${origin}`);
        return false;
    }
    const remote = req.socket.remoteAddress;
    if (LOOPBACK_ADDRESSES.has(remote)) return true;

    // Connections from other computers need the shared token
    if (tokenMatches(token)) return true;
    console.warn(`🛡️ Rejected bridge connection from ${remote}: ${BRIDGE_TOKEN ? 'invalid token' : 'no BRIDGE_TOKEN configured'}`);
    return false;
}

/** Same rules as WebSocket connections: no foreign web origins; remote callers need the token. */
function isApiRequestAuthorized(req, url) {
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) {
        console.warn(`🛡️ Rejected API request from web origin ${origin}`);
        return false;
    }
    if (LOOPBACK_ADDRESSES.has(req.socket.remoteAddress)) return true;
    const header = req.headers['x-bridge-token'];
    if (tokenMatches(typeof header === 'string' ? header : url.searchParams.get('token'))) return true;
    console.warn(`🛡️ Rejected API request from ${req.socket.remoteAddress}: ${BRIDGE_TOKEN ? 'invalid token' : 'no BRIDGE_TOKEN configured'}`);
    return false;
}

// HTTP API (Companion / Stream Deck, scripts) shares the port with the WebSocket server
const httpServer = http.createServer(async (req, res) => {
    const handled = await integrations.handleApiRequest(req, res, {
        isAuthorized: isApiRequestAuthorized,
        getStatus: currentStatus,
        getScenes: () => sceneList.filter(scene => scene.name).map(scene => ({ number: scene.id + 1, name: scene.name })),
        loadScene: index => loadScene(index) === true,
        setMuteGroup,
        getPlayout: () => playoutState,
        runPlayout: runPlayoutCommand,
        runCommand: async command => {
            if (!radioConfig) return { success: false, error: 'No radio software configured' };
            try {
                return await sendRadioCommand(command, radioConfig);
            } catch (error) {
                return { success: false, error: error.error || error.message || 'Unknown error' };
            }
        }
    });
    if (!handled && !dashboard.handleDashboardRequest(req, res)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('X-Air bridge. HTTP API lives under /api/, the broadcasting dashboard at /dashboard.');
    }
});
httpServer.on('error', error => console.error('❌ Bridge HTTP server error:', error.message));
httpServer.listen(BRIDGE_PORT, BRIDGE_HOST);

const isRemoteHost = host => !LOOPBACK_ADDRESSES.has(host) && host !== 'localhost';

function lanAddresses() {
    return Object.values(os.networkInterfaces()).flat()
        .filter(a => a && a.family === 'IPv4' && !a.internal)
        .map(a => a.address);
}

function networkAccessStatus() {
    return {
        type: 'bridge_access_status',
        allowRemote: isRemoteHost(BRIDGE_HOST),
        hasToken: !!BRIDGE_TOKEN,
        host: BRIDGE_HOST,
        port: BRIDGE_PORT,
        pinned: NETWORK_ACCESS_PINNED,
        addresses: isRemoteHost(BRIDGE_HOST) ? lanAddresses() : [],
        timestamp: Date.now()
    };
}

/**
 * Opens or closes the bridge to other computers without restarting it. Existing
 * connections from other computers are dropped whenever access shrinks or the token
 * changes, so an old token stops working immediately.
 */
function applyNetworkAccess(allowRemote, token) {
    const nextHost = allowRemote ? '0.0.0.0' : '127.0.0.1';
    const nextToken = allowRemote ? token : '';
    const tokenChanged = nextToken !== BRIDGE_TOKEN;
    const hostChanged = nextHost !== BRIDGE_HOST;
    if (!tokenChanged && !hostChanged) return;

    BRIDGE_TOKEN = nextToken;
    if (hostChanged) {
        BRIDGE_HOST = nextHost;
        // close() stops accepting; open connections (this app's own) stay up
        httpServer.close();
        httpServer.listen(BRIDGE_PORT, BRIDGE_HOST);
    }
    let dropped = 0;
    clients.forEach(client => {
        if (!client.isLocal) {
            client.terminate();
            clients.delete(client);
            dropped++;
        }
    });
    console.log(`🛡️ Bridge network access: ${allowRemote ? `open on ${BRIDGE_HOST}:${BRIDGE_PORT} (token required)` : 'this computer only'}` +
        (dropped ? `, dropped ${dropped} remote connection(s)` : ''));
    broadcastToClients(networkAccessStatus());
}

/** Dashboards that watch: the app only measures its playout levels (and opens a microphone) for them. */
let dashboardViewersSent = -1;
function dashboardViewers() {
    let count = 0;
    clients.forEach(client => {
        if (client !== dashboardPublisher && (client.viewOnly || client.wantsDashboard) && client.readyState === WebSocket.OPEN) count++;
    });
    return count;
}

function sendDashboardViewers(force = false) {
    const count = dashboardViewers();
    if (!dashboardPublisher || dashboardPublisher.readyState !== WebSocket.OPEN || (!force && count === dashboardViewersSent)) return;
    dashboardViewersSent = count;
    try {
        dashboardPublisher.send(JSON.stringify({ type: 'dashboard_viewers', count }));
    } catch (error) {
        console.error('Error sending the dashboard viewer count:', error);
    }
}

/** Live levels of the app's own playout (playout-only mode, no mixer meters), to the dashboards. */
function sendPlayoutMeters(levels) {
    const text = JSON.stringify({ type: 'playout_meters', levels });
    clients.forEach(client => {
        if (client !== dashboardPublisher && (client.viewOnly || client.wantsDashboard) && client.readyState === WebSocket.OPEN) {
            try {
                client.send(text);
            } catch (error) {
                console.error('Error sending playout meters:', error);
            }
        }
    });
}

function sendDashboardState() {
    const text = JSON.stringify({ type: 'dashboard_state', state: dashboardState });
    clients.forEach(client => {
        if ((client.viewOnly || client.wantsDashboard) && client.readyState === WebSocket.OPEN) {
            try {
                client.send(text);
            } catch (error) {
                console.error('Error sending dashboard state:', error);
            }
        }
    });
}

function broadcastToClients(payload) {
    const text = JSON.stringify(payload);
    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(text);
            } catch (error) {
                console.error('Error sending to client:', error);
            }
        }
    });
}

// Create WebSocket server
const wss = new WebSocket.Server({
    server: httpServer,
    perMessageDeflate: false,
    maxPayload: 1024 * 1024,
    verifyClient
});

if (isRemoteHost(BRIDGE_HOST)) {
    console.warn(`⚠️ Bridge is listening on ${BRIDGE_HOST}: reachable from the network.` +
        (BRIDGE_TOKEN ? ' Remote clients must pass ?token=.' : ' No BRIDGE_TOKEN set, so remote clients will be rejected.'));
}

// Track connected clients
const clients = new Set();

// Function to update mixer IP and restart OSC connection
const MIXER_HOST_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$|^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/;

function updateMixerIP(newIP) {
    if (typeof newIP !== 'string' || !MIXER_HOST_PATTERN.test(newIP.trim())) {
        console.warn(`🛡️ Ignoring invalid mixer address: ${String(newIP).slice(0, 64)}`);
        return;
    }
    newIP = newIP.trim();
    if (newIP === MIXER_IP && oscPort && oscPort.socket) return;

    console.log(`🔄 Updating mixer IP from ${MIXER_IP} to ${newIP}`);
    MIXER_IP = newIP;

    // Close existing OSC port
    if (oscPort && oscPort.socket) {
        oscPort.close();
    }

    // Create new OSC port with updated IP
    oscPort = new osc.UDPPort({
        localAddress: '0.0.0.0',
        localPort: LOCAL_OSC_PORT,
        remoteAddress: MIXER_IP,
        remotePort: MIXER_PORT,
        metadata: true
    });

    // Reset connection state
    mixerConnected = false;
    lastMixerResponse = null;
    metersSubscribed = false;

    // Set up OSC port handlers
    setupOSCHandlers();

    // Open the new OSC port
    oscPort.open();

    // Broadcast IP change to all clients
    broadcastMixerStatus(false, `Mixer IP updated to ${MIXER_IP}, reconnecting...`);
}

// Broadcast status to all clients
function broadcastMixerStatus(connected, message = '') {
    pushCompanionState();
    const statusMessage = JSON.stringify({
        type: 'mixer_status',
        connected: connected,
        mixerIP: MIXER_IP,
        mixerPort: MIXER_PORT,
        message: message,
        timestamp: Date.now()
    });

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(statusMessage);
            } catch (error) {
                console.error('Error sending status to client:', error);
            }
        }
    });
}

// Current mixer status to one client (broadcastMixerStatus only fires on a change)
function sendMixerStatus(ws) {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({
        type: 'mixer_status',
        connected: mixerConnected,
        mixerIP: MIXER_IP,
        mixerPort: MIXER_PORT,
        message: mixerConnected ? 'Mixer responding' : 'Validating mixer connection...',
        timestamp: Date.now()
    }));
}

// A connected mixer streams meters about every 50 ms, so a short silence already means trouble:
// ask /info, and with no answer in time it counts as lost (about 3.5 s from cable to red bar).
const MIXER_SILENCE_MS = 2000;
const MIXER_ANSWER_TIMEOUT_MS = 1500;
setInterval(() => {
    if (!mixerConnected || validationTimer || !oscPort || !oscPort.socket) return;
    if (Date.now() - (lastMixerResponse || 0) > MIXER_SILENCE_MS) validateMixerConnection();
}, 500);

// Validate mixer connectivity
function validateMixerConnection() {
    // Send /info command to test mixer response
    if (oscPort && oscPort.socket) {
        oscPort.send({
            address: '/info',
            args: []
        });
    }

    // No answer since this request: the mixer is gone (or was never there)
    const sentAt = Date.now();
    const validationTimeout = setTimeout(() => {
        validationTimer = null;
        if ((lastMixerResponse || 0) < sentAt) {
            mixerConnected = false;
            broadcastMixerStatus(false, `No response from mixer at ${MIXER_IP}:${MIXER_PORT}`);
        }
    }, MIXER_ANSWER_TIMEOUT_MS);

    // Clear any existing validation timer
    if (validationTimer) {
        clearTimeout(validationTimer);
    }
    validationTimer = validationTimeout;
}

// Set up OSC port event handlers
function setupOSCHandlers() {
    oscPort.on('ready', () => {
        // Start mixer validation
        validateMixerConnection();

        // Send periodic /xremote command to keep connection alive (one timer, also after a new mixer address)
        clearInterval(xremoteTimer);
        xremoteTimer = setInterval(() => {
            if (oscPort && oscPort.socket) {
                oscPort.send({
                    address: '/xremote',
                    args: []
                });

                // Revalidate mixer connection every 30 seconds
                if (Date.now() - (lastMixerResponse || 0) > 30000) {
                    validateMixerConnection();
                }
            }
        }, 9000);

        // Request firmware info on ready
        setTimeout(() => {
            if (oscPort && oscPort.socket) {
                oscPort.send({
                    address: '/xinfo',
                    args: []
                });
            }
        }, 1000);
    });

    oscPort.on('error', (error) => {
        console.error('❌ OSC Error:', error);
        mixerConnected = false;
        broadcastMixerStatus(false, `OSC Error: ${error.message}`);
    });

    // Handle incoming OSC messages from mixer
    oscPort.on('message', (oscMessage) => {
        // Update mixer connection status
        lastMixerResponse = Date.now();
        if (!mixerConnected) {
            mixerConnected = true;
            broadcastMixerStatus(true, 'Mixer responding to OSC commands');

            // Clear validation timer since we got a response
            if (validationTimer) {
                clearTimeout(validationTimer);
                validationTimer = null;
            }

            // Auto-subscribe to meters when connection is established
            setTimeout(() => subscribeToMeters(), 1000);

            // Auto-subscribe to dynamics meters when connection is established
            setTimeout(() => subscribeToDynamics(), 1500);

            // Request scene list when connection is established
            setTimeout(() => requestSceneList(), 2000);

            // And the mute groups (changes made elsewhere arrive through /xremote)
            setTimeout(() => requestMuteGroups(), 2500);
        }

        // VU METER HANDLING - IMPLEMENT BASED ON DEBUG FINDINGS
        if (oscMessage.address === '/meters/1') {
            try {
                const blob = oscMessage.args.find(arg => arg.type === 'b')?.value;
                if (blob) {
                    const values = parseMeterBlob(blob);
                    if (values && values.length >= 38) {
                        // Update meter data with parsed values
                        // /meters/1 structure: 16 mono + 5x2 fx/aux + 6 bus + 4 fx send (all pre) + 2 st (post) + 2 monitor
                        // Positions: 0-15 (16 mono), 16-25 (5x2 fx/aux), 26-31 (6 bus), 32-35 (4 fx send), 36-37 (2 st/main LR), 38-39 (2 monitor)
                        const channels = Array(40).fill(-90);
                        const buses = Array(6).fill(-90);
                        
                        // Copy channel data (first 16 are mono channels)
                        for (let i = 0; i < Math.min(16, values.length); i++) {
                            channels[i] = values[i] < -90 ? -90 : values[i];
                        }
                        
                        // Bus meters at positions 26-31 (6 buses)
                        for (let i = 0; i < 6 && (26 + i) < values.length; i++) {
                            buses[i] = values[26 + i] < -90 ? -90 : values[26 + i];
                        }
                        
                        // Main LR post-fader at positions 36, 37
                        if (values.length >= 38) {
                            channels[36] = values[36] < -90 ? -90 : values[36]; // Main L
                            channels[37] = values[37] < -90 ? -90 : values[37]; // Main R
                        }

                        lastMeterData = {
                            channels: channels,
                            buses: buses,
                            timestamp: Date.now()
                        };

                        // Broadcast to clients
                        broadcastMeterUpdate(lastMeterData);
                    }
                }
            } catch (error) {
                console.error('❌ Error parsing meter data:', error);
            }
        }

        // DYNAMICS METER HANDLING - /meters/6 contains gate and compressor reduction
        // Structure: 39 values total
        // Values 0-15: Channel 1-16 gate reduction
        // Values 16-31: Channel 1-16 compressor reduction
        // Values 32-37: Bus 1-6 compressor reduction
        // Value 38: LR main compressor reduction
        if (oscMessage.address === '/meters/6') {
            try {
                const blob = oscMessage.args.find(arg => arg.type === 'b')?.value;
                if (blob) {
                    const values = parseDynamicsBlob(blob);
                    if (values) {
                        // Log received count for debugging
                        if (!global.dynamicsCountLogged) {
                            console.log(`📊 /meters/6 received ${values.length} values (expected 39: 16 gate + 16 comp + 6 bus comp + 1 LR comp)`);
                            global.dynamicsCountLogged = true;
                        }
                        
                        if (values.length >= 32) {
                            // Extract channel dynamics (first 32 values)
                            const channels = [];
                            
                            for (let i = 0; i < 16; i++) {
                                channels.push({
                                    gate: values[i] || 0,           // Gate reduction at index 0-15
                                    comp: values[16 + i] || 0       // Comp reduction at index 16-31
                                });
                            }

                            lastDynamicsData = {
                                channels: channels,
                                buses: values.slice(32, 38) || [],  // Bus comp at index 32-37 (6 values)
                                mainLR: values[38] || 0,            // Main LR comp at index 38
                                timestamp: Date.now()
                            };

                            // Broadcast to clients
                            broadcastDynamicsUpdate(lastDynamicsData);
                        }
                    }
                }
            } catch (error) {
                console.error('❌ Error parsing dynamics data:', error);
            }
        }

        // Handle /xinfo response for firmware version
        if (oscMessage.address === '/xinfo') {
            try {
                // Combine third and fourth string arguments if present, prefixing 'V' to the fourth
                let fw = null;
                if (
                    Array.isArray(oscMessage.args) &&
                    oscMessage.args.length >= 4 &&
                    oscMessage.args[2].type === 's' &&
                    oscMessage.args[3].type === 's'
                ) {
                    fw = `${oscMessage.args[2].value}-V${oscMessage.args[3].value}`;
                }

                if (fw) {
                    firmwareVersion = fw;
                    console.log(`✅ Connected to mixer at ${MIXER_IP}:${MIXER_PORT} | Firmware: ${firmwareVersion}`);
                    const fwMsg = JSON.stringify({
                        type: 'firmware_version',
                        version: firmwareVersion,
                        timestamp: Date.now()
                    });
                    clients.forEach(client => {
                        if (client.readyState === WebSocket.OPEN) {
                            try {
                                client.send(fwMsg);
                            } catch (error) {
                                // Silent error
                            }
                        }
                    });
                }
            } catch (error) {
                console.error('❌ Error parsing /xinfo firmware version:', error);
            }
        }

        // Process fader updates for mappings (e.g., /ch/01/mix/fader)
        if (oscMessage.address && oscMessage.address.includes('/fader') && oscMessage.args && oscMessage.args.length > 0) {
            // Extract channel number from address like /ch/01/mix/fader
            const channelMatch = oscMessage.address.match(/\/ch\/(\d+)\//);
            if (channelMatch) {
                const channel = parseInt(channelMatch[1]);
                const faderValue = oscMessage.args[0]?.value || oscMessage.args[0];

                if (typeof faderValue === 'number') {
                    processFaderUpdate(channel, faderValue);
                }
            }
        }

        // Handle mute state updates for /ch/XX/mix/on
        if (oscMessage.address && oscMessage.address.match(/^\/ch\/\d+\/mix\/on$/) && oscMessage.args && oscMessage.args.length > 0) {
            const channelMatch = oscMessage.address.match(/\/ch\/(\d+)\/mix\/on/);
            if (channelMatch) {
                const channel = parseInt(channelMatch[1]);
                const muted = oscMessage.args[0]?.value === 0;
                
                // Store mute state in faderStates
                const state = faderStates.get(channel) || { channel, value: 0, isActive: false, commandExecuted: false };
                state.muted = muted;
                faderStates.set(channel, state);

                // Process speaker mute logic (mute/unmute affects speaker mute trigger)
                processSpeakerMute();

                // Process mute change for mappings that listen to mute
                const relevantMappings = activeMappings.filter(
                    mapping => mapping.listenToMute && (
                        (mapping.isStereo && (channel === mapping.channel || channel === mapping.channel + 1)) ||
                        (!mapping.isStereo && channel === mapping.channel)
                    )
                );

                for (const mapping of relevantMappings) {
                    if (muted) {
                        // Mute = Stop command
                        if (mapping.fadeDownCommand) {
                            console.log(`🔇 Mute triggered stop command for channel ${channel}: ${mapping.fadeDownCommand}`);
                            executeRadioCommand(mapping.fadeDownCommand);
                        }
                    } else {
                        // Unmute = Play command, but only if fader is above 0
                        if (mapping.command && state.value > 0) {
                          console.log(`🎚️ Unmute triggered start command for channel ${channel} (fader: ${state.value.toFixed(1)}%): ${mapping.command}`);
                          executeRadioCommand(mapping.command);
                        } else if (mapping.command && state.value === 0) {
                          console.log(`⏸️ Unmute ignored for channel ${channel} (fader at 0%)`);
                        }
                    }
                }
            }
        }

        // Handle channel name responses: /ch/01/config/name through /ch/16/config/name
        if (oscMessage.address && oscMessage.address.match(/^\/ch\/\d+\/config\/name$/)) {
            const channelMatch = oscMessage.address.match(/^\/ch\/(\d+)\/config\/name$/);
            if (channelMatch) {
                const channel = parseInt(channelMatch[1]);
                const channelName = oscMessage.args && oscMessage.args.length > 0 ? oscMessage.args[0].value : '';
                
                // Broadcast to all clients
                const nameMsg = JSON.stringify({
                    type: 'channel-name',
                    channel: channel,
                    name: channelName,
                    timestamp: Date.now()
                });
                
                clients.forEach(client => {
                    if (client.readyState === WebSocket.OPEN) {
                        try {
                            client.send(nameMsg);
                        } catch (error) {
                            console.error('Error sending channel name to client:', error);
                        }
                    }
                });
            }
        }
        
        // Handle scene name responses: /-snap/01/name or /-snap/01/name/01
        if (oscMessage.address && (oscMessage.address.match(/^\/-snap\/\d+\/name$/) || oscMessage.address.match(/^\/-snap\/\d+\/name\/\d+$/))) {
            const sceneMatch = oscMessage.address.match(/^\/-snap\/(\d+)\/name/);
            if (sceneMatch) {
                const sceneIndex = parseInt(sceneMatch[1]) - 1; // Convert to 0-based index
                const sceneName = oscMessage.args && oscMessage.args.length > 0 ? oscMessage.args[0].value : '';
                
                // Increment response count
                sceneResponseCount++;
                
                // Update the scene in the list (list is pre-initialized with all 64 slots)
                if (sceneIndex >= 0 && sceneIndex < sceneList.length) {
                    sceneList[sceneIndex].name = sceneName;
                    sceneList[sceneIndex].timestamp = Date.now();
                }

                // Clear any existing broadcast timeout and set a new one
                if (global.sceneListBroadcastTimeout) {
                    clearTimeout(global.sceneListBroadcastTimeout);
                }
                
                // Debounced broadcast - wait for responses to stop coming
                global.sceneListBroadcastTimeout = setTimeout(() => {
                    // Cancel the timeout since we're broadcasting now
                    if (global.sceneListRequestTimeout) {
                        clearTimeout(global.sceneListRequestTimeout);
                        global.sceneListRequestTimeout = null;
                    }
                    
                    broadcastSceneList();
                    
                    // Allow new requests after broadcasting
                    sceneListRequesting = false;
                    global.sceneListBroadcastTimeout = null;
                }, 1500); // Wait 1.5 seconds after last response to ensure batch processing completes
            }
        }

        // Mute groups: /config/mute/1-4 with 1 (active) or 0 (off), as an answer or through /xremote
        const muteGroupMatch = oscMessage.address && oscMessage.address.match(/^\/config\/mute\/([1-4])$/);
        if (muteGroupMatch && oscMessage.args && oscMessage.args.length > 0) {
            const active = Number(oscMessage.args[0].value) === 1;
            const index = parseInt(muteGroupMatch[1], 10) - 1;
            if (muteGroups[index] !== active) {
                muteGroups[index] = active;
                pushCompanionState();
            }
        }

        // Handle current scene index response: /-snap/index
        if (oscMessage.address === '/-snap/index') {
            if (oscMessage.args && oscMessage.args.length > 0) {
                // Mixer sends 1-64, convert to 0-63 for internal use
                currentSceneId = oscMessage.args[0].value - 1;
                pushCompanionState();
                
                // Broadcast current scene to clients
                const message = JSON.stringify({
                    type: 'current_scene',
                    sceneId: currentSceneId,
                    timestamp: Date.now()
                });

                clients.forEach(client => {
                    if (client.readyState === WebSocket.OPEN) {
                        try {
                            client.send(message);
                        } catch (error) {
                            console.error('Error sending current scene to client:', error);
                        }
                    }
                });
            }
        }

        // Broadcast to all WebSocket clients
        const message = JSON.stringify({
            type: 'osc',
            address: oscMessage.address,
            args: oscMessage.args || [],
            timestamp: Date.now()
        });

        clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
                try {
                    client.send(message);
                } catch (error) {
                    console.error('Error sending to client:', error);
                }
            }
        });
    });
}

// Open initial OSC port
setupOSCHandlers();
if (MIXER_IP) {
    oscPort.open();
} else {
    console.log('🎛️ No mixer IP configured yet - waiting for the app to send one');
}

// Handle WebSocket connections
wss.on('connection', (ws, req) => {
  // Only this computer may change security settings (network access)
  ws.isLocal = LOOPBACK_ADDRESSES.has(req.socket.remoteAddress);
  // The browser dashboard only watches; it may not control anything
  try {
    ws.viewOnly = new URL(req.url, 'ws://bridge').searchParams.get('view') === 'dashboard';
  } catch {
    ws.viewOnly = false;
  }
  clients.add(ws);
  ws.send(JSON.stringify(networkAccessStatus()));

  // Send connection status
  ws.send(JSON.stringify({
    type: 'status',
    connected: true,
    mixerIP: MIXER_IP,
    mixerPort: MIXER_PORT
  }));

  // Send current mixer validation status
  ws.send(JSON.stringify({
    type: 'mixer_status',
    connected: mixerConnected,
    mixerIP: MIXER_IP,
    mixerPort: MIXER_PORT,
    message: mixerConnected ? 'Mixer responding' : 'Validating mixer connection...',
    timestamp: Date.now()
  }));

  // Send speaker mute status if available
  if (speakerMuteConfig) {
    ws.send(JSON.stringify({
      type: 'speaker_mute_status',
      muted: isSpeakerMuted,
      config: speakerMuteConfig,
      timestamp: Date.now()
    }));
  }

  // Send last meter data if available
  if (lastMeterData.channels) {
    ws.send(JSON.stringify({
      type: 'vu_meters',
      data: lastMeterData,
      timestamp: Date.now()
    }));
  }

  // Send firmware version if available
  if (firmwareVersion) {
    ws.send(JSON.stringify({
      type: 'firmware_version',
      version: firmwareVersion,
      timestamp: Date.now()
    }));
  }

  // Send scene list if available
  if (sceneList.length > 0) {
    ws.send(JSON.stringify({
      type: 'scene_list',
      scenes: sceneList,
      timestamp: Date.now()
    }));
  }

  // Send current scene if available
  if (currentSceneId !== null) {
    ws.send(JSON.stringify({
      type: 'current_scene',
      sceneId: currentSceneId,
      timestamp: Date.now()
    }));
  }

  // Handle messages from WebSocket client
  ws.on('message', async (data) => {
    try {
      const message = JSON.parse(data.toString());
      if (!message || typeof message !== 'object') return;
      if (ws.viewOnly && !dashboard.VIEW_ONLY_MESSAGES.has(message.type)) return;

      if (message.type === 'osc' && message.address) {
        // Send OSC message to mixer
        if (oscPort && oscPort.socket) {
          oscPort.send({
            address: message.address,
            args: message.args || []
          });
        }
      } else if (message.type === 'subscribe') {
        // Handle subscription requests
        if (oscPort && oscPort.socket) {
          oscPort.send({
            address: message.address,
            args: []
          });
        }
      } else if (message.type === 'subscribe_meters') {
        // Handle VU meter subscription
        subscribeToMeters();
      } else if (message.type === 'subscribe_dynamics') {
        // Handle dynamics meter subscription
        subscribeToDynamics();
      } else if (message.type === 'validate_mixer') {
        // Manual mixer validation request
        sendMixerStatus(ws);
        validateMixerConnection();
      } else if (message.type === 'find_mixers') {
        // Looks for mixers on the network (the setup wizard's search button)
        const reply = result => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'mixers_found', ...result }));
        };
        discovery.findMixers({ port: MIXER_PORT }).then(
          mixers => reply({ mixers }),
          error => reply({ mixers: [], error: error.message }),
        );
      } else if (message.type === 'update_mixer_ip' && message.mixerIP) {
        // Handle mixer IP update from client
        updateMixerIP(message.mixerIP);
        // The app resets its status when it (re)connects; an unchanged IP broadcasts nothing
        sendMixerStatus(ws);
      } else if (message.type === 'radio_config' && message.config) {
        // Update radio software configuration
        radioConfig = message.config;
        console.log(`📻 Radio config updated: ${radioConfig.host}:${radioConfig.port} (${radioConfig.type})`);

        // Send confirmation back to client
        ws.send(JSON.stringify({
          type: 'radio_config_updated',
          success: true,
          timestamp: Date.now()
        }));
      } else if (message.type === 'radio_test' && message.config && message.command) {
        // Try a command with an unsaved config (the settings screen's test button)
        try {
          const result = await sendRadioCommand(String(message.command), message.config);
          ws.send(JSON.stringify({ type: 'radio_test_result', success: true, statusCode: result.statusCode, response: String(result.response || '').slice(0, 500) }));
        } catch (error) {
          ws.send(JSON.stringify({ type: 'radio_test_result', success: false, statusCode: error.statusCode, error: error.error || error.message || 'Unknown error' }));
        }
      } else if (message.type === 'app_state' && message.state && typeof message.state === 'object') {
        // The app runs the fader/mute logic and reports the result for the API and Companion
        for (const key of ['onAir', 'speakerMuted', 'silenceAlarm']) {
          if (typeof message.state[key] === 'boolean') appState[key] = message.state[key];
        }
        pushCompanionState();
      } else if (message.type === 'dashboard_state') {
        // Only the app on this computer publishes the dashboard
        if (ws.isLocal && message.state && typeof message.state === 'object') {
          dashboardState = message.state;
          const newPublisher = dashboardPublisher !== ws;
          dashboardPublisher = ws;
          sendDashboardState();
          if (newPublisher) sendDashboardViewers(true);
        }
      } else if (message.type === 'playout_state') {
        // Only the app on this computer runs the playout the buttons operate
        if (ws.isLocal && message.state && typeof message.state === 'object') {
          playoutState = message.state;
          playoutHost = ws;
          pushCompanionState();
        }
      } else if (message.type === 'playout_command_result') {
        const finish = ws === playoutHost ? pendingPlayout.get(message.id) : undefined;
        if (finish) finish({ ok: !!message.ok, status: message.ok ? 200 : 409, error: typeof message.error === 'string' ? message.error : undefined });
      } else if (message.type === 'playout_meters') {
        if (ws === dashboardPublisher && message.levels && typeof message.levels === 'object') sendPlayoutMeters(message.levels);
      } else if (message.type === 'get_dashboard_state') {
        ws.wantsDashboard = true;
        ws.send(JSON.stringify({ type: 'dashboard_state', state: dashboardState }));
        sendDashboardViewers();
      } else if (message.type === 'bridge_access') {
        const result = integrations.validateNetworkAccess(message.config);
        if (!ws.isLocal) {
          console.warn('🛡️ Ignored network access change from another computer');
        } else if (NETWORK_ACCESS_PINNED) {
          console.log('🛡️ Network access is set by BRIDGE_HOST/BRIDGE_TOKEN or bridge-settings.json; app setting ignored');
        } else if (result.error) {
          console.warn(`🛡️ Network access not changed: ${result.error}`);
        } else {
          applyNetworkAccess(result.allowRemote, result.token);
        }
        ws.send(JSON.stringify({ ...networkAccessStatus(), error: ws.isLocal ? result.error : 'Only this computer can change network access' }));
      } else if (message.type === 'companion_config') {
        companion.configure(message.config);
        console.log(`🎛️ Companion ${message.config && message.config.enabled ? `push to ${message.config.host}:${message.config.port}` : 'disabled'}`);
        pushCompanionState();
      } else if (message.type === 'radio_command' && message.command) {
        // Execute radio software command
        if (!radioConfig) {
          console.warn('⚠️ Radio command requested but no radio config available');
          ws.send(JSON.stringify({
            type: 'radio_command_result',
            success: false,
            error: 'No radio configuration available',
            command: message.command,
            timestamp: Date.now()
          }));
          return;
        }

        try {
          const result = await sendRadioCommand(message.command, radioConfig);

          // Send result back to client
          ws.send(JSON.stringify({
            type: 'radio_command_result',
            success: true,
            command: message.command,
            statusCode: result.statusCode,
            response: result.response,
            timestamp: Date.now()
          }));
        } catch (error) {
          console.error(`❌ Radio command execution failed:`, error);

          // Send error back to client
          ws.send(JSON.stringify({
            type: 'radio_command_result',
            success: false,
            error: error.error || error.message || 'Unknown error',
            command: message.command,
            timestamp: Date.now()
          }));
        }
      } else if (message.type === 'reload_settings') {
        // Reload settings from file
        try {
          const newConfig = loadSettings();
          radioConfig = newConfig.radioSoftware.enabled ? newConfig.radioSoftware : null;
          activeMappings = newConfig.faderMappings.filter(m => m.enabled);
          speakerMuteConfig = newConfig.speakerMute.enabled ? newConfig.speakerMute : null;

          console.log(`⚙️ Settings reloaded: ${activeMappings.length} active mappings, radio ${radioConfig ? 'enabled' : 'disabled'}, speaker mute ${speakerMuteConfig ? 'enabled' : 'disabled'}`);

          // Broadcast updated fader mappings to all clients
          const mappingUpdateMessage = JSON.stringify({
            type: 'fader_mappings',
            mappings: activeMappings,
            timestamp: Date.now()
          });

          clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
              try {
                client.send(mappingUpdateMessage);
              } catch (error) {
                console.error('Error sending mapping update to client:', error);
              }
            }
          });

          // Send confirmation back to requesting client
          ws.send(JSON.stringify({
            type: 'settings_reloaded',
            success: true,
            timestamp: Date.now()
          }));
        } catch (error) {
          console.error('❌ Failed to reload settings:', error);
          ws.send(JSON.stringify({
            type: 'settings_reloaded',
            success: false,
            error: error.message,
            timestamp: Date.now()
          }));
        }
      } else if (message.type === 'get_scene_list') {
        // Request scene list from mixer
        requestSceneList();
        
        // Send current scene list if available
        if (sceneList.length > 0) {
          ws.send(JSON.stringify({
            type: 'scene_list',
            scenes: sceneList,
            timestamp: Date.now()
          }));
        }
      } else if (message.type === 'load_scene' && isValidSceneId(message.sceneId)) {
        // Load a specific scene
        loadScene(message.sceneId);
      } else if (message.type === 'save_scene' && isValidSceneId(message.sceneId)) {
        // Save current state to a scene
        saveScene(message.sceneId, message.name);
      } else if (message.type === 'get_fader_mappings') {
        // Send current fader mappings to client
        ws.send(JSON.stringify({
          type: 'fader_mappings',
          mappings: activeMappings,
          timestamp: Date.now()
        }));
      } else if (message.type === 'set-channel-name' && message.channel && message.name) {
        // Set channel name on mixer
        if (oscPort && oscPort.socket) {
          const paddedChannel = String(message.channel).padStart(2, '0');
          const address = `/ch/${paddedChannel}/config/name`;
          
          oscPort.send({
            address: address,
            args: [{ type: 's', value: message.name }]
          });
          
          console.log(`🏷️ Set channel ${message.channel} name: "${message.name}"`);
          
          // Send confirmation back to client
          ws.send(JSON.stringify({
            type: 'channel_name_set',
            channel: message.channel,
            name: message.name,
            success: true,
            timestamp: Date.now()
          }));
        }
      } else if (message.type === 'get-channel-names') {
        // Request all channel names from mixer
        if (oscPort && oscPort.socket) {
          // Request names for channels 1-16
          for (let ch = 1; ch <= 16; ch++) {
            const paddedChannel = String(ch).padStart(2, '0');
            const address = `/ch/${paddedChannel}/config/name`;
            
            oscPort.send({
              address: address,
              args: []
            });
          }
          
          console.log('🏷️ Requested all channel names from mixer');
        }
      } else if (message.type === 'swap_channels' && typeof message.sourceChannel === 'number' && typeof message.targetChannel === 'number') {
        // Swap two channels with all their properties
        console.log(`🔀 Swapping Channel ${message.sourceChannel + 1} ↔ Channel ${message.targetChannel + 1}`);
        
        try {
          await swapChannels(message.sourceChannel, message.targetChannel);
          
          ws.send(JSON.stringify({
            type: 'channel_operation_complete',
            operation: 'swap',
            sourceChannel: message.sourceChannel,
            targetChannel: message.targetChannel,
            success: true,
            timestamp: Date.now()
          }));
        } catch (error) {
          console.error('❌ Channel swap failed:', error);
          ws.send(JSON.stringify({
            type: 'channel_operation_error',
            operation: 'swap',
            error: error.message,
            timestamp: Date.now()
          }));
        }
      } else if (message.type === 'copy_channel' && typeof message.sourceChannel === 'number' && typeof message.targetChannel === 'number') {
        // Copy source channel to target channel
        console.log(`📋 Copying Channel ${message.sourceChannel + 1} → Channel ${message.targetChannel + 1}`);
        
        try {
          await copyChannel(message.sourceChannel, message.targetChannel);
          
          ws.send(JSON.stringify({
            type: 'channel_operation_complete',
            operation: 'copy',
            sourceChannel: message.sourceChannel,
            targetChannel: message.targetChannel,
            success: true,
            timestamp: Date.now()
          }));
        } catch (error) {
          console.error('❌ Channel copy failed:', error);
          ws.send(JSON.stringify({
            type: 'channel_operation_error',
            operation: 'copy',
            error: error.message,
            timestamp: Date.now()
          }));
        }
      }
    } catch (error) {
      console.error('❌ Error parsing WebSocket message:', error);
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    if (ws === playoutHost) dropPlayoutHost();
    if (ws === dashboardPublisher) {
      // The app is gone: the browser dashboard must not keep showing a stale "on air"
      dashboardPublisher = null;
      dashboardState = null;
      sendDashboardState();
    } else {
      sendDashboardViewers();
    }
  });

  ws.on('error', (error) => {
    console.error('❌ WebSocket error:', error);
    clients.delete(ws);
    sendDashboardViewers();
  });
});

const features = [];
if (radioConfig) features.push(`radio integration`);
if (activeMappings.length > 0) features.push(`${activeMappings.length} fader mappings`);
if (speakerMuteConfig) features.push(`speaker mute`);

console.log(`🚀 Bridge ready | Features: ${features.length > 0 ? features.join(', ') : 'none'}`);
