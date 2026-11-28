// The broadcasting dashboard in a browser: http://<studio pc>:8080/dashboard
//
// Serves the built page (dist/dashboard.html and its assets). The page itself holds
// nothing secret; its live data comes over the bridge WebSocket, which needs the
// token from other computers and is view-only for the dashboard.

const fs = require('fs');
const path = require('path');

const CONTENT_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.json': 'application/json',
};

const ROOT_FILES = new Set(['/favicon.svg', '/favicon.ico']);
const ASSET_PATTERN = /^\/assets\/[A-Za-z0-9._-]+$/;

/** Messages a view-only dashboard connection may send; everything else is ignored. */
const VIEW_ONLY_MESSAGES = new Set(['subscribe_meters', 'get_dashboard_state']);

const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // The token is in the page address: never pass it on
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'",
};

/** Built app files: Electron passes the packaged location, otherwise ../dist. */
function dashboardDir() {
    return process.env.DASHBOARD_DIR || path.join(__dirname, '..', 'dist');
}

/** True when the page making the request was served by this very host (the browser dashboard). */
function isSameOrigin(origin, host) {
    if (!origin || !host) return false;
    try {
        const url = new URL(origin);
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === host;
    } catch {
        return false;
    }
}

/** Maps a request path to a file in `dir`, or null when it is not a dashboard file. */
function resolveFile(pathname, dir) {
    if (pathname === '/dashboard') return path.join(dir, 'dashboard.html');
    if (ROOT_FILES.has(pathname) || ASSET_PATTERN.test(pathname)) {
        const file = path.join(dir, pathname);
        // Belt and braces: the patterns already rule out '..'
        return file.startsWith(dir + path.sep) ? file : null;
    }
    return null;
}

/** Handles dashboard page/asset requests; returns false for anything else. */
function handleDashboardRequest(req, res, dir = dashboardDir()) {
    let url;
    try {
        url = new URL(req.url, 'http://bridge');
    } catch {
        return false;
    }
    const pathname = url.pathname;

    // Relative asset paths need the page at /dashboard, not /dashboard/
    if (pathname === '/dashboard/' || pathname === '/dashboard/index.html' || pathname === '/') {
        res.writeHead(302, { Location: `/dashboard${url.search}`, ...SECURITY_HEADERS });
        res.end();
        return true;
    }

    const file = resolveFile(pathname, path.resolve(dir));
    if (!file) return false;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain' });
        res.end('Method not allowed');
        return true;
    }

    fs.readFile(file, (error, data) => {
        if (error) {
            const isPage = pathname === '/dashboard';
            res.writeHead(isPage ? 503 : 404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
            res.end(isPage ? 'The dashboard is not built yet. Run "npm run build" in the app folder.' : 'Not found');
            return;
        }
        const type = CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, {
            'Content-Type': type,
            'Content-Length': data.length,
            // Asset names carry a content hash; the page itself must always be fresh
            'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
            ...SECURITY_HEADERS,
        });
        res.end(req.method === 'HEAD' ? undefined : data);
    });
    return true;
}

module.exports = {
    VIEW_ONLY_MESSAGES,
    dashboardDir,
    handleDashboardRequest,
    isSameOrigin,
    resolveFile,
};
