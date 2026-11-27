// Cloud Sync Server - Runs inside Electron app
// Provides HTTP API for other studio computers to sync configurations

const http = require('http');
const crypto = require('crypto');

const MIN_API_KEY_LENGTH = 16;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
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
    this.isRunning = false;
  }

  start() {
    if (this.isRunning) {
      console.log(`☁️ Cloud sync server already running on port ${this.port}`);
      return;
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
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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
      // Route: GET /api/status - Server status
      else if (pathname === '/api/status' && req.method === 'GET') {
        this.handleStatus(req, res);
      }
      else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      }
    });

    this.server.listen(this.port, () => {
      this.isRunning = true;
      console.log(`☁️ Cloud sync server started on http://localhost:${this.port}`);
      console.log(`☁️ Other computers can connect to: http://<this-computer-ip>:${this.port}`);
    });

    this.server.on('error', (error) => {
      console.error('☁️ Cloud sync server error:', error);
      this.isRunning = false;
    });
  }

  isAuthorized(req) {
    const header = req.headers.authorization || '';
    const provided = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(this.apiKey);
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  }

  stop() {
    if (this.server && this.isRunning) {
      this.server.close(() => {
        console.log('☁️ Cloud sync server stopped');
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
