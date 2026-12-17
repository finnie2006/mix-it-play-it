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

/**
 * The cartwall's colours (Mix It Play It's cartColors, OKLCH) as RGB for Stream Deck keys:
 * loaded a mid tone with white text, playing the bright accent with black text.
 */
const CART_PALETTE = {
	grey: { ready: [68, 72, 77], playing: [185, 190, 196] },
	red: { ready: [150, 61, 58], playing: [255, 149, 141] },
	orange: { ready: [143, 71, 0], playing: [247, 160, 98] },
	yellow: { ready: [120, 89, 0], playing: [216, 179, 73] },
	green: { ready: [25, 112, 55], playing: [118, 207, 138] },
	teal: { ready: [0, 114, 109], playing: [33, 209, 202] },
	blue: { ready: [26, 96, 158], playing: [115, 189, 255] },
	purple: { ready: [110, 73, 147], playing: [203, 161, 250] },
}

/**
 * The key colours of a cart as on the cartwall: { bg: [r, g, b], text: 'white' | 'black' }, or null
 * for an empty cart (the button keeps its own style). Before 3.3.0 the app sent no colour: grey.
 */
function cartKeyColors(cart) {
	if (!cart || !cart.title) return null
	const palette = CART_PALETTE[cart.color] || CART_PALETTE.grey
	return cart.playing ? { bg: palette.playing, text: 'black' } : { bg: palette.ready, text: 'white' }
}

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

const pad2 = (n) => String(n).padStart(2, '0')

/** { h, m, s } of a Date in this process's time zone. */
function timeOf(date) {
	return { h: date.getHours(), m: date.getMinutes(), s: date.getSeconds() }
}

/**
 * { h, m, s } from Companion's own clock, $(internal:time_hms) ("19:38:18"); null when it is not
 * one. Companion may start modules without the computer's time zone (they then run on UTC), its
 * own variables have the right local time.
 */
function parseClock(text) {
	const match = /^\s*(\d{1,2}):(\d{2}):(\d{2})\s*$/.exec(String(text || ''))
	if (!match) return null
	const [h, m, s] = match.slice(1).map(Number)
	return h < 24 && m < 60 && s < 60 ? { h, m, s } : null
}

/** Seconds until the next whole hour, 0 at the hour itself (then 3599, 3598, ...). */
function secondsToHour({ m, s }) {
	return (3600 - (m * 60 + s)) % 3600
}

/** Time of day and the countdown to the next hour. */
function clockValues(time) {
	const left = secondsToHour(time)
	return {
		clock_time: `${pad2(time.h)}:${pad2(time.m)}:${pad2(time.s)}`,
		hour_remaining: `${pad2(Math.floor(left / 60))}:${pad2(left % 60)}`,
		hour_remaining_seconds: String(left),
	}
}

function variableDefinitions(carts) {
	const defs = [
		{ variableId: 'clock_time', name: 'Time of day (HH:MM:SS, Companion\'s clock)' },
		{ variableId: 'hour_remaining', name: 'Time to the next whole hour (MM:SS)' },
		{ variableId: 'hour_remaining_seconds', name: 'Seconds to the next whole hour' },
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
			{ variableId: `cart_${n}_color`, name: `Cart ${n}: colour on the cartwall` },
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
		values[`cart_${n}_color`] = cart ? String(cart.color || 'grey') : ''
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
	CART_PALETTE,
	cartKeyColors,
	muteGroupActive,
	timeOf,
	parseClock,
	secondsToHour,
	clockValues,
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
