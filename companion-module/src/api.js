/**
 * The Mix It Play It bridge's HTTP API (see bridge-server/README.md in the app's repository).
 * Callers on the studio computer itself need no token; other computers send it as X-Bridge-Token.
 */

const REQUEST_TIMEOUT_MS = 3000
// The bridge waits up to 3 s for the app before it answers a button
const COMMAND_TIMEOUT_MS = 5000

/** Thrown when the bridge answered, but not with 2xx. */
class ApiError extends Error {
	constructor(status, message) {
		super(message)
		this.status = status
	}
}

/**
 * The host as typed, made into a bare host: "http://192.168.1.147:8082/api/" → "192.168.1.147".
 * The port field decides the port.
 */
function cleanHost(host) {
	let h = String(host || '').trim()
	h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '') // http://
	h = h.replace(/[/?#].*$/, '') // path, query
	h = h.replace(/^[^@]*@/, '') // user:password@
	if (h.startsWith('[')) return h.slice(1).split(']')[0] // [::1]:8080
	// One colon: a port typed after the host; more colons: an IPv6 address
	if ((h.match(/:/g) || []).length === 1) h = h.split(':')[0]
	return h || '127.0.0.1'
}

function baseUrl(host, port) {
	const h = cleanHost(host)
	// An IPv6 address needs brackets in a URL
	const hostPart = h.includes(':') ? `[${h}]` : h
	return `http://${hostPart}:${Number(port) || 8080}`
}

/** The path of a playout button, as the bridge expects it. */
const paths = {
	deck: (deck, action) => `/api/playout/deck/${String(deck).toLowerCase()}/${action}`,
	next: () => '/api/playout/next',
	cart: (number) => `/api/playout/cart/${number}`,
	stopCarts: () => '/api/playout/carts/stop',
	automation: (mode) => `/api/playout/automation/${mode}`,
	scene: (number) => `/api/scene/${number}/load`,
	muteGroup: (group, mode) => `/api/mutegroup/${group}/${mode}`,
	radioCommand: (command) => `/api/radio/command?command=${encodeURIComponent(command)}`,
}

class BridgeClient {
	constructor({ host, port, token }, fetchImpl = globalThis.fetch) {
		this.base = baseUrl(host, port)
		this.token = String(token || '').trim()
		this.fetch = fetchImpl
	}

	/** The parsed JSON body; throws ApiError on a non-2xx answer, or the network error. */
	async request(method, path, timeoutMs = REQUEST_TIMEOUT_MS) {
		const headers = { Accept: 'application/json' }
		if (this.token) headers['X-Bridge-Token'] = this.token
		const res = await this.fetch(this.base + path, { method, headers, signal: AbortSignal.timeout(timeoutMs) })
		let body = null
		try {
			body = await res.json()
		} catch {
			body = null
		}
		if (!res.ok) throw new ApiError(res.status, (body && body.error) || `HTTP ${res.status}`)
		return body
	}

	get(path) {
		return this.request('GET', path)
	}

	post(path) {
		return this.request('POST', path, COMMAND_TIMEOUT_MS)
	}
}

module.exports = { ApiError, BridgeClient, baseUrl, paths }
