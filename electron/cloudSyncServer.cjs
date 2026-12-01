// Studio Sync server (named "cloud sync" in code and stored settings) - runs inside the Electron app
// Provides HTTP API for other studio computers to sync configurations

const http = require('http');
const crypto = require('crypto');

const MIN_API_KEY_LENGTH = 16;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** A client counts as connected while it has asked something this recently (clients poll every second or two). */
const CLIENT_TIMEOUT_MS = 10 * 1000;
const MAX_NAME_LENGTH = 80;
const MAX_COMMAND_BYTES = 16 * 1024;
// Settings that must never leave the computer they were set on
const PRIVATE_ADVANCED_KEYS = ['password', 'passwordHash', 'passwordSalt', 'passwordProtectionEnabled'];

/** Browsers may only call the API from the app itself (file:// in Electron, localhost in dev). */
function isAllowedOrigin(origin) {
  if (!origin || origin === 'null' || origin.startsWith('file://')) return true;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
  } catch {
    return false;
  }
}

function stripPrivateSettings(config) {
  const advanced = config?.data?.advancedSettings;
  if (advanced && typeof advanced === 'object') {
    for (const key of PRIVATE_ADVANCED_KEYS) delete advanced[key];
  }
  return config;
}

class CloudSyncServer {
  constructor(port = 8081, apiKey = '') {
    if (typeof apiKey !== 'string' || apiKey.length < MIN_API_KEY_LENGTH) {
      throw new Error(`An API key of at least ${MIN_API_KEY_LENGTH} characters is required to run the sync server`);
    }
    this.apiKey = apiKey;
    this.port = port;
    this.server = null;
    this.configs = new Map(); // Store configs in memory
    /** deviceId -> { id, name, address, firstSeen, lastSeen } */
    this.clients = new Map();
    /** The playout as this computer's app last published it (see setPlayoutState). */
    this.playout = null;
    this.serverName = '';
    /** (command, client) => Promise<{ ok, error?, status? }>: carries out a playout command in the app. */
    this.commandHandler = null;
    this.isRunning = false;
  }

  /** Resolves once the server listens; rejects when it cannot (e.g. EADDRINUSE: the port is taken). */
  start() {
    if (this.isRunning) {
      console.log(`☁️ Studio Sync server already running on port ${this.port}`);
      return Promise.resolve();
    }

    this.server = http.createServer((req, res) => {
      const origin = req.headers.origin;
      if (!isAllowedOrigin(origin)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Origin not allowed' }));
        return;
      }
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id, X-Device-Name');
      }

      // Handle preflight requests
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (!this.isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid or missing API key' }));
        console.warn(`☁️ Rejected unauthorized request from ${req.socket.remoteAddress}`);
        return;
      }

      const client = this.recordClient(req);

      let pathname;
      try {
        pathname = new URL(req.url, 'http://sync').pathname;
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bad request' }));
        return;
      }

      // Route: GET /api/configs - List all configs
      if (pathname === '/api/configs' && req.method === 'GET') {
        this.handleListConfigs(req, res);
      }
      // Route: POST /api/configs - Upload new config
      else if (pathname === '/api/configs' && req.method === 'POST') {
        this.handleUploadConfig(req, res);
      }
      // Route: GET /api/configs/latest - Get most recent config (must come before /:id)
      else if (pathname === '/api/configs/latest' && req.method === 'GET') {
        this.handleGetLatest(req, res);
      }
      // Route: GET /api/configs/:id - Get specific config
      else if (pathname.match(/^\/api\/configs\/[^/]+$/) && req.method === 'GET') {
        const configId = decodeURIComponent(pathname.split('/').pop());
        this.handleGetConfig(req, res, configId);
      }
      // Route: DELETE /api/configs/:id - Delete config
      else if (pathname.match(/^\/api\/configs\/[^/]+$/) && req.method === 'DELETE') {
        const configId = decodeURIComponent(pathname.split('/').pop());
        this.handleDeleteConfig(req, res, configId);
      }
      // Route: GET /api/playout - The playout as it is on this computer now
      else if (pathname === '/api/playout' && req.method === 'GET') {
        this.handleGetPlayout(req, res);
      }
      // Route: POST /api/playout/command - Operate the playout on this computer
      else if (pathname === '/api/playout/command' && req.method === 'POST') {
        this.handlePlayoutCommand(req, res, client);
      }
      // Route: GET /api/status - Server status
      else if (pathname === '/api/status' && req.method === 'GET') {
        this.handleStatus(req, res);
      }
      else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      }
    });

    return new Promise((resolve, reject) => {
      let listening = false;
      this.server.on('error', (error) => {
        console.error('☁️ Studio Sync server error:', error);
        this.isRunning = false;
        if (!listening) reject(error);
      });
      this.server.listen(this.port, () => {
        listening = true;
        this.isRunning = true;
        console.log(`☁️ Studio Sync server started on http://localhost:${this.port}`);
        console.log(`☁️ Other computers can connect to: http://<this-computer-ip>:${this.port}`);
        resolve();
      });
    });
  }

  isAuthorized(req) {
    const header = req.headers.authorization || '';
    const provided = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(this.apiKey);
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  }

  /** Remembers who asked: clients send their device id and name with every request. */
  recordClient(req) {
    // Values are URI-encoded by the client (header values must be ASCII)
    const header = (name) => {
      const value = req.headers[name];
      if (typeof value !== 'string') return '';
      let text = value;
      try { text = decodeURIComponent(value); } catch { /* keep as sent */ }
      return text.replace(/[\u0000-\u001f]/g, '').trim().slice(0, MAX_NAME_LENGTH);
    };
    const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const id = header('x-device-id') || `address:${address}`;
    const now = Date.now();
    const known = this.clients.get(id);
    const client = {
      id,
      name: header('x-device-name') || known?.name || address || 'Unknown computer',
      address,
      firstSeen: known?.firstSeen ?? now,
      lastSeen: now,
    };
    this.clients.set(id, client);
    return client;
  }

  setCommandHandler(handler) {
    this.commandHandler = typeof handler === 'function' ? handler : null;
  }

  handlePlayoutCommand(req, res, client) {
    const reply = (status, body) => {
      if (res.headersSent) return;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    let body = '';
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      body += chunk.toString();
      if (body.length > MAX_COMMAND_BYTES) {
        tooLarge = true;
        reply(413, { ok: false, error: 'Command too large' });
        req.destroy();
      }
    });
    req.on('end', () => {
      if (tooLarge) return;
      let command;
      try {
        command = JSON.parse(body).command;
      } catch {
        reply(400, { ok: false, error: 'Invalid JSON' });
        return;
      }
      if (!this.commandHandler) {
        reply(503, { ok: false, error: 'The app on the server is not ready' });
        return;
      }
      const { id, name, address } = client;
      Promise.resolve(this.commandHandler(command, { id, name, address }))
        .then(result => {
          const ok = !!result?.ok;
          reply(ok ? 200 : (Number.isInteger(result?.status) ? result.status : 400), { ok, error: ok ? undefined : String(result?.error || 'Refused') });
        })
        .catch(error => {
          console.error('☁️ Playout command failed:', error);
          reply(500, { ok: false, error: 'The command failed on the server' });
        });
    });
  }

  /** Clients seen in the last few seconds, most recent first; older ones are forgotten. */
  getClients(now = Date.now()) {
    for (const [id, client] of this.clients) {
      if (now - client.lastSeen > CLIENT_TIMEOUT_MS) this.clients.delete(id);
    }
    return Array.from(this.clients.values()).sort((a, b) => b.lastSeen - a.lastSeen);
  }

  /** The app on this computer hands over its playout state; clients read it with GET /api/playout. */
  setPlayoutState(state, serverName) {
    this.playout = state && typeof state === 'object' ? state : null;
    if (typeof serverName === 'string') this.serverName = serverName.slice(0, MAX_NAME_LENGTH);
  }

  handleGetPlayout(req, res) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ serverName: this.serverName, serverTime: Date.now(), playout: this.playout }));
  }

  stop() {
    if (this.server && this.isRunning) {
      this.server.close(() => {
        console.log('☁️ Studio Sync server stopped');
        this.isRunning = false;
      });
    }
  }

  handleListConfigs(req, res) {
    const configList = Array.from(this.configs.values());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(configList));
    console.log(`☁️ Listed ${configList.length} configs`);
  }

  handleUploadConfig(req, res) {
    let body = '';
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      body += chunk.toString();
      if (body.length > MAX_BODY_BYTES) {
        tooLarge = true;
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Config too large' }));
        req.destroy();
      }
    });

    req.on('end', () => {
      if (tooLarge) return;
      try {
        const config = stripPrivateSettings(JSON.parse(body));
        
        // Validate required fields
        if (typeof config.id !== 'string' || typeof config.name !== 'string' || !config.data || typeof config.data !== 'object') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing required fields: id, name, data' }));
          return;
        }

        // Store config
        config.lastModified = Date.now();
        this.configs.set(config.id, config);
        
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ 
          success: true, 
          id: config.id,
          message: 'Config uploaded successfully' 
        }));
        
        console.log(`☁️ Uploaded config from "${config.name}" (${config.id})`);
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
  }

  handleGetConfig(req, res, configId) {
    const config = this.configs.get(configId);
    
    if (!config) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Config not found' }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(config));
    console.log(`☁️ Retrieved config: ${config.name}`);
  }

  handleGetLatest(req, res) {
    if (this.configs.size === 0) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'No configs available' }));
      return;
    }

    // Find most recent config
    const latest = Array.from(this.configs.values())
      .reduce((newest, current) => 
        current.lastModified > newest.lastModified ? current : newest
      );

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(latest));
    console.log(`☁️ Retrieved latest config: ${latest.name}`);
  }

  handleDeleteConfig(req, res, configId) {
    if (this.configs.has(configId)) {
      const config = this.configs.get(configId);
      this.configs.delete(configId);
      
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ 
        success: true, 
        message: 'Config deleted' 
      }));
      
      console.log(`☁️ Deleted config: ${config.name}`);
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Config not found' }));
    }
  }

  handleStatus(req, res) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'running',
      port: this.port,
      configCount: this.configs.size,
      clientCount: this.getClients().length,
      uptime: process.uptime()
    }));
  }

  getConfigCount() {
    return this.configs.size;
  }

  getConfigs() {
    return Array.from(this.configs.values());
  }
}

module.exports = CloudSyncServer;
