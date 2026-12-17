/**
 * The bridge's state as Companion sees it: variables and the checks behind the feedbacks.
 * Pure functions, so they can be tested without Companion.
 *
 * status:  GET /api/status  → { mixerConnected, onAir, speakerMuted, silenceAlarm, sceneNumber, sceneName }
 * playout: GET /api/playout → { automation, next, decks: [{ id, status, title, artist, remaining, fading }],
 *                              carts: [{ number, title, playing, remaining }] }, or null while the app is closed
 */

const DECK_IDS = ['A', 'B', 'C']
const DECK_STATUSES = ['playing', 'paused', 'ready', 'empty', 'error']
/** Carts get variables and presets up to at least this many, also before the app has reported its cartwall. */
const MIN_CARTS = 8
const MAX_CARTS = 99
const MUTE_GROUPS = 4

/** "3:07"; empty without a known time. */
function formatRemaining(seconds) {
	if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return ''
	const s = Math.max(0, Math.round(seconds))
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function findDeck(playout, id) {
	if (!playout || !Array.isArray(playout.decks)) return null
	return playout.decks.find((deck) => String(deck.id).toUpperCase() === id) || null
}

function findCart(playout, number) {
	if (!playout || !Array.isArray(playout.carts)) return null
	return playout.carts.find((cart) => cart.number === number) || null
}

/** playing, ready (loaded) or empty. */
function cartStatus(cart) {
	if (!cart) return 'empty'
	return cart.playing ? 'playing' : cart.title ? 'ready' : 'empty'
}

/** How many carts get variables: the cartwall's size, at least MIN_CARTS. */
function cartCount(playout) {
	const carts = playout && Array.isArray(playout.carts) ? playout.carts : []
	const highest = carts.reduce((max, cart) => (Number.isInteger(cart.number) ? Math.max(max, cart.number) : max), 0)
	return Math.min(MAX_CARTS, Math.max(MIN_CARTS, highest))
}

/** The players the app uses (A and B, or A, B and C); A and B before it has said. */
function deckIds(playout) {
	if (!playout || !Array.isArray(playout.decks) || playout.decks.length === 0) return ['A', 'B']
	const ids = playout.decks.map((deck) => String(deck.id).toUpperCase())
	return DECK_IDS.filter((id) => ids.includes(id))
}

function variableDefinitions(carts) {
	const defs = [
		{ variableId: 'app', name: 'App running (1/0)' },
		{ variableId: 'on_air', name: 'On air: a microphone is open (1/0)' },
		{ variableId: 'speakers_muted', name: 'Studio speakers muted (1/0)' },
		{ variableId: 'silence', name: 'Silence alarm active (1/0)' },
		{ variableId: 'mixer', name: 'Mixer connected (1/0)' },
		{ variableId: 'scene', name: 'Current scene name' },
		{ variableId: 'scene_number', name: 'Current scene number (1-64)' },
		...Array.from({ length: MUTE_GROUPS }, (_, i) => ({
			variableId: `mutegroup_${i + 1}`,
			name: `Mute group ${i + 1} active (1/0)`,
		})),
		{ variableId: 'automation', name: 'Automation on (1/0)' },
		{ variableId: 'next', name: 'Player that Next starts (A, B, C)' },
	]
	for (const id of DECK_IDS) {
		const d = id.toLowerCase()
		defs.push(
			{ variableId: `deck_${d}_status`, name: `Player ${id}: playing, paused, ready, empty or error` },
			{ variableId: `deck_${d}_title`, name: `Player ${id}: title` },
			{ variableId: `deck_${d}_label`, name: `Player ${id}: title and artist for a button, or "empty"` },
			{ variableId: `deck_${d}_artist`, name: `Player ${id}: artist` },
			{ variableId: `deck_${d}_remaining`, name: `Player ${id}: time left (3:07)` },
			{ variableId: `deck_${d}_remaining_seconds`, name: `Player ${id}: seconds left` },
		)
	}
	for (let n = 1; n <= carts; n++) {
		defs.push(
			{ variableId: `cart_${n}`, name: `Cart ${n}: playing, ready or empty` },
			{ variableId: `cart_${n}_title`, name: `Cart ${n}: name` },
			{ variableId: `cart_${n}_label`, name: `Cart ${n}: name for a button, or "Cart ${n}"` },
			{ variableId: `cart_${n}_remaining`, name: `Cart ${n}: time left while it plays` },
		)
	}
	return defs
}

/** What a title button shows: "Title\nArtist", or why there is nothing. */
function deckLabel(id, deck, appRunning) {
	if (!appRunning) return `${id}: app closed`
	if (!deck) return `${id}: not in use`
	if (!deck.title) return `${id}: empty`
	return deck.artist ? `${deck.title}\n${deck.artist}` : String(deck.title)
}

const flag = (value) => (value ? '1' : '0')

function variableValues(status, playout, carts) {
	const s = status || {}
	const values = {
		app: flag(!!playout),
		on_air: flag(s.onAir),
		speakers_muted: flag(s.speakerMuted),
		silence: flag(s.silenceAlarm),
		mixer: flag(s.mixerConnected),
		scene: s.sceneName || '',
		scene_number: s.sceneNumber ? String(s.sceneNumber) : '',
		automation: flag(playout && playout.automation),
		next: playout && playout.next ? String(playout.next).toUpperCase() : '',
	}
	for (let n = 1; n <= MUTE_GROUPS; n++) {
		const active = muteGroupActive(s, n)
		values[`mutegroup_${n}`] = active === null ? '' : flag(active)
	}
	for (const id of DECK_IDS) {
		const d = id.toLowerCase()
		const deck = findDeck(playout, id)
		values[`deck_${d}_status`] = deck ? String(deck.status || 'empty') : ''
		values[`deck_${d}_title`] = deck ? String(deck.title || '') : ''
		values[`deck_${d}_label`] = deckLabel(id, deck, !!playout)
		values[`deck_${d}_artist`] = deck ? String(deck.artist || '') : ''
		values[`deck_${d}_remaining`] = deck ? formatRemaining(deck.remaining) : ''
		values[`deck_${d}_remaining_seconds`] =
			deck && typeof deck.remaining === 'number' ? String(Math.max(0, Math.round(deck.remaining))) : ''
	}
	for (let n = 1; n <= carts; n++) {
		const cart = findCart(playout, n)
		values[`cart_${n}`] = playout ? cartStatus(cart) : ''
		values[`cart_${n}_title`] = cart ? String(cart.title || '') : ''
		values[`cart_${n}_label`] = (cart && cart.title) || `Cart ${n}`
		values[`cart_${n}_remaining`] = cart ? formatRemaining(cart.remaining) : ''
	}
	return values
}

/** Only the values that differ from what Companion already has. */
function changedValues(previous, next) {
	const changed = {}
	for (const [key, value] of Object.entries(next)) {
		if (previous[key] !== value) changed[key] = value
	}
	return changed
}

/** true/false, or null while the bridge has not read it from the mixer (or is too old to know). */
function muteGroupActive(status, group) {
	const groups = status && Array.isArray(status.muteGroups) ? status.muteGroups : []
	const value = groups[group - 1]
	return typeof value === 'boolean' ? value : null
}

/** A player plays and has at most `seconds` left (a stream, without an end, never ends). */
function deckEnding(playout, id, seconds) {
	const deck = findDeck(playout, id)
	return !!deck && deck.status === 'playing' && typeof deck.remaining === 'number' && deck.remaining <= seconds
}

module.exports = {
	DECK_IDS,
	DECK_STATUSES,
	MIN_CARTS,
	MAX_CARTS,
	MUTE_GROUPS,
	muteGroupActive,
	formatRemaining,
	findDeck,
	findCart,
	cartStatus,
	cartCount,
	deckIds,
	variableDefinitions,
	variableValues,
	changedValues,
	deckEnding,
}
