/**
 * Integrations that are not tied to one playout program:
 *  - "Custom HTTP": fire any HTTP request when a fader mapping triggers.
 *  - Companion / Stream Deck: an HTTP API Companion can call (scenes, playout
 *    commands, status) and pushing app state into Companion custom variables.
 *
 * Pure helpers live here so they can be unit tested without starting the bridge.
 */
const http = require('http');
const https = require('https');

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** "Name: value" per line → headers object. Lines without a valid name are skipped. */
function parseHeaderLines(text) {
    const headers = {};
    for (const line of String(text || '').split(/\r?\n/)) {
        const index = line.indexOf(':');
        if (index <= 0) continue;
        const name = line.slice(0, index).trim();
        const value = line.slice(index + 1).trim();
        if (!HEADER_NAME.test(name) || /[\r\n]/.test(value)) continue;
        headers[name] = value;
    }
    return headers;
}

/**
 * Builds the request for a "Custom HTTP" command.
 * - A command that is itself an http(s) URL is requested as-is.
 * - Otherwise `{command}` in the URL template is replaced (URL-encoded) and
 *   `{command}` in the body template is replaced (JSON-escaped when the body is JSON).
 */
function buildHttpCommandRequest(command, config) {
    const method = String(config.httpMethod || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) throw new Error(`Unsupported HTTP method: ${method}`);

    const raw = String(command ?? '').trim();
    let url;
    if (/^https?:\/\//i.test(raw)) {
        url = raw;
    } else {
        const template = String(config.urlTemplate || '').trim();
        if (!template) throw new Error('No URL template configured');
        url = template.includes('{command}')
            ? template.split('{command}').join(encodeURIComponent(raw))
            : template;
    }

    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Only http and https URLs are supported (got ${parsed.protocol})`);
    }

    const headers = parseHeaderLines(config.headers);
    let body = null;
    if (method !== 'GET' && config.bodyTemplate) {
        const contentType = config.contentType || 'application/json';
        const isJson = contentType.includes('json');
        // JSON.stringify gives a quoted, escaped string; strip the quotes to splice it in
        const value = isJson ? JSON.stringify(raw).slice(1, -1) : raw;
        body = String(config.bodyTemplate).split('{command}').join(value);
        if (!Object.keys(headers).some(h => h.toLowerCase() === 'content-type')) {
            headers['Content-Type'] = contentType;
        }
    }

    return { url: parsed.toString(), method, headers, body };
}

/** Sends a request built by buildHttpCommandRequest. Resolves for any HTTP status < 400. */
function sendHttpRequest({ url, method, headers, body }, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const client = parsed.protocol === 'https:' ? https : http;
        const finalHeaders = { ...headers };
        if (body !== null && body !== undefined) finalHeaders['Content-Length'] = Buffer.byteLength(body);

        const req = client.request(parsed, { method, headers: finalHeaders, timeout: timeoutMs }, res => {
            let data = '';
            res.on('data', chunk => {
                if (data.length < 64 * 1024) data += chunk;
            });
            res.on('end', () => {
                const result = { success: res.statusCode < 400, statusCode: res.statusCode, response: data };
                if (result.success) resolve(result);
                else reject({ ...result, error: `HTTP ${res.statusCode}` });
            });
        });
        req.on('timeout', () => req.destroy(new Error(`Timeout after ${timeoutMs} ms`)));
        req.on('error', error => reject({ success: false, error: error.message }));
        if (body !== null && body !== undefined) req.write(body);
        req.end();
    });
}

// ---- Companion ----------------------------------------------------------------

const COMPANION_VARIABLE_NAME = /^[A-Za-z0-9_-]+$/;

/** The custom variables pushed to Companion, from the bridge's view of the app state. */
function companionVariables(state, prefix = 'xair_') {
    const p = COMPANION_VARIABLE_NAME.test(prefix) ? prefix : 'xair_';
    return {
        [`${p}onair`]: state.onAir ? '1' : '0',
        [`${p}speakers_muted`]: state.speakerMuted ? '1' : '0',
        [`${p}silence`]: state.silenceAlarm ? '1' : '0',
        [`${p}mixer`]: state.mixerConnected ? '1' : '0',
        [`${p}scene`]: state.sceneName || '',
        [`${p}scene_number`]: state.sceneNumber ? String(state.sceneNumber) : '',
    };
}

/**
 * Keeps Companion custom variables in sync. Only changed values are sent, and a
 * value Companion rejected is forgotten again, so it is retried on the next push.
 * Companion 3+: POST /api/custom-variable/<name>/value?value=<value>
 */
class CompanionPusher {
    constructor(send = sendHttpRequest) {
        this.send = send;
        this.config = null;
        this.sent = new Map();
    }

    configure(config) {
        const next = config && config.enabled && config.host ? config : null;
        const key = c => (c ? `${c.host}:${c.port}:${c.prefix}` : '');
        if (key(next) !== key(this.config)) this.sent = new Map();
        this.config = next;
    }

    async push(state) {
        if (!this.config) return [];
        const { host, port = 8000, prefix } = this.config;
        const variables = companionVariables(state, prefix);
        const jobs = Object.entries(variables)
            .filter(([name, value]) => this.sent.get(name) !== value)
            .map(async ([name, value]) => {
                const url = `http://${host}:${port}/api/custom-variable/${encodeURIComponent(name)}/value?value=${encodeURIComponent(value)}`;
                // Marked before sending so back-to-back pushes don't send the same value twice
                const sent = this.sent;
                sent.set(name, value);
                try {
                    await this.send({ url, method: 'POST', headers: {}, body: null }, 2000);
                    return { name, ok: true };
                } catch (error) {
                    if (sent.get(name) === value) sent.delete(name); // retry on the next push
                    return { name, ok: false, error: error.error || error.message };
                }
            });
        return Promise.all(jobs);
    }
}

// ---- Inbound HTTP API (for Companion's "Generic HTTP" module, scripts, ...) ----

function sendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
}

function readBody(req, limit = 16 * 1024) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => {
            data += chunk;
            if (data.length > limit) {
                reject(new Error('Body too large'));
                req.destroy();
            }
        });
        req.on('end', () => resolve(data));
        req.on('error', reject);
    });
}

/** Reads `command` from the query string, a JSON body, a form body or a plain-text body. */
async function readCommand(req, url) {
    const fromQuery = url.searchParams.get('command');
    if (fromQuery) return fromQuery;
    const body = (await readBody(req)).trim();
    if (!body) return '';
    const type = String(req.headers['content-type'] || '');
    if (type.includes('json')) {
        try {
            return String(JSON.parse(body).command || '');
        } catch {
            return '';
        }
    }
    if (type.includes('x-www-form-urlencoded')) return new URLSearchParams(body).get('command') || '';
    return body;
}

/**
 * Handles /api/* requests. Returns false when the path is not an API path.
 * ctx: { isAuthorized(req, url), getStatus(), getScenes(), loadScene(index0), runCommand(command) }
 *
 * Actions are POST-only: a web page can make a browser send a GET (e.g. an <img>)
 * without an Origin header, which would bypass the origin check.
 *
 * Routes:
 *   GET  /api/status
 *   GET  /api/scenes
 *   POST /api/scene/<1-64>/load
 *   POST /api/radio/command   (command via ?command=, JSON {command}, form or text body)
 */
async function handleApiRequest(req, res, ctx) {
    let url;
    try {
        url = new URL(req.url, 'http://bridge');
    } catch {
        return false;
    }
    if (!url.pathname.startsWith('/api/')) return false;

    if (!ctx.isAuthorized(req, url)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden' });
        return true;
    }

    const path = url.pathname.replace(/\/+$/, '');
    const method = req.method || 'GET';

    try {
        if (path === '/api/status' && method === 'GET') {
            sendJson(res, 200, { ok: true, ...ctx.getStatus() });
            return true;
        }
        if (path === '/api/scenes' && method === 'GET') {
            sendJson(res, 200, { ok: true, scenes: ctx.getScenes() });
            return true;
        }
        const scene = path.match(/^\/api\/scene\/(\d{1,2})\/load$/);
        if (scene) {
            if (method !== 'POST') return methodNotAllowed(res), true;
            const number = parseInt(scene[1], 10);
            if (number < 1 || number > 64) {
                sendJson(res, 400, { ok: false, error: 'Scene number must be 1-64' });
                return true;
            }
            const loaded = ctx.loadScene(number - 1);
            sendJson(res, loaded ? 200 : 503, loaded ? { ok: true, scene: number } : { ok: false, error: 'Mixer not connected' });
            return true;
        }
        if (path === '/api/radio/command') {
            if (method !== 'POST') return methodNotAllowed(res), true;
            const command = await readCommand(req, url);
            if (!command) {
                sendJson(res, 400, { ok: false, error: 'Missing command' });
                return true;
            }
            const result = await ctx.runCommand(command);
            sendJson(res, result.success ? 200 : 502, { ok: !!result.success, command, ...result });
            return true;
        }
        sendJson(res, 404, { ok: false, error: 'Unknown endpoint' });
    } catch (error) {
        sendJson(res, 500, { ok: false, error: error.message || String(error) });
    }
    return true;
}

function methodNotAllowed(res) {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
}

// ---- Network access -------------------------------------------------------------

const MIN_TOKEN_LENGTH = 16;

/** Checks an access request from the app: remote access always needs a strong token. */
function validateNetworkAccess(config) {
    if (!config || typeof config !== 'object') return { error: 'Missing configuration' };
    if (!config.allowRemote) return { allowRemote: false, token: '' };
    const token = typeof config.token === 'string' ? config.token.trim() : '';
    if (token.length < MIN_TOKEN_LENGTH) return { error: `Token must be at least ${MIN_TOKEN_LENGTH} characters` };
    if (!/^[\x21-\x7e]+$/.test(token)) return { error: 'Token may only contain visible ASCII characters' };
    return { allowRemote: true, token };
}

module.exports = {
    MIN_TOKEN_LENGTH,
    validateNetworkAccess,
    parseHeaderLines,
    buildHttpCommandRequest,
    sendHttpRequest,
    companionVariables,
    CompanionPusher,
    handleApiRequest,
};
