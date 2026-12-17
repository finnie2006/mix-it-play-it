const test = require('node:test')
const assert = require('node:assert/strict')
const {
	formatRemaining,
	secondsToHour,
	clockValues,
	parseClock,
	timeOf,
	cartCount,
	deckIds,
	variableDefinitions,
	variableValues,
	changedValues,
	deckEnding,
	cartKeyColors,
	CART_PALETTE,
} = require('../src/state')
const { baseUrl, paths, BridgeClient, ApiError } = require('../src/api')
const { getPresetDefinitions } = require('../src/presets')

const playout = {
	automation: true,
	next: 'B',
	decks: [
		{ id: 'A', status: 'playing', title: 'Song', artist: 'Band', remaining: 187.4, fading: false },
		{ id: 'B', status: 'ready', title: 'Other', artist: '', remaining: 200, fading: false },
		{ id: 'C', status: 'playing', title: 'Stream', artist: '', remaining: null, fading: false },
	],
	carts: [
		{ number: 1, title: 'Jingle', playing: true, remaining: 4 },
		{ number: 2, title: 'Bed', playing: false, remaining: null },
		{ number: 3, title: '', playing: false, remaining: null },
	],
}
const status = {
	mixerConnected: true,
	onAir: true,
	speakerMuted: false,
	silenceAlarm: false,
	sceneNumber: 3,
	sceneName: 'Show',
	muteGroups: [true, false, null, false],
}

test('formatRemaining', () => {
	assert.equal(formatRemaining(187.4), '3:07')
	assert.equal(formatRemaining(0), '0:00')
	assert.equal(formatRemaining(null), '')
})

test('clock counts down to the whole hour', () => {
	assert.equal(secondsToHour({ m: 55, s: 53 }), 247)
	assert.equal(secondsToHour({ m: 0, s: 0 }), 0)
	assert.equal(secondsToHour({ m: 0, s: 1 }), 3599)
	assert.deepEqual(timeOf(new Date(2026, 11, 17, 9, 55, 53)), { h: 9, m: 55, s: 53 })
	assert.deepEqual(clockValues({ h: 9, m: 55, s: 53 }), {
		clock_time: '09:55:53',
		hour_remaining: '04:07',
		hour_remaining_seconds: '247',
	})
	const ids = new Set(variableDefinitions(8).map((d) => d.variableId))
	for (const key of Object.keys(clockValues(timeOf(new Date())))) assert.ok(ids.has(key), key)
})

test('parseClock reads Companion\'s time_hms', () => {
	assert.deepEqual(parseClock('19:38:18'), { h: 19, m: 38, s: 18 })
	assert.deepEqual(parseClock(' 7:05:09 '), { h: 7, m: 5, s: 9 })
	assert.equal(parseClock('$NA'), null)
	assert.equal(parseClock('25:00:00'), null)
	assert.equal(parseClock(undefined), null)
})

test('cartCount and deckIds have sensible minimums', () => {
	assert.equal(cartCount(null), 8)
	assert.equal(cartCount({ carts: [{ number: 12 }] }), 12)
	assert.deepEqual(deckIds(null), ['A', 'B'])
	assert.deepEqual(deckIds(playout), ['A', 'B', 'C'])
})

test('variableValues', () => {
	const values = variableValues(status, playout, 8)
	assert.equal(values.app, '1')
	assert.equal(values.on_air, '1')
	assert.equal(values.scene, 'Show')
	assert.equal(values.scene_number, '3')
	assert.equal(values.mutegroup_1, '1')
	assert.equal(values.mutegroup_2, '0')
	assert.equal(values.mutegroup_3, '')
	assert.equal(values.automation, '1')
	assert.equal(values.next, 'B')
	assert.equal(values.deck_a_status, 'playing')
	assert.equal(values.deck_a_remaining, '3:07')
	assert.equal(values.deck_a_remaining_seconds, '187')
	assert.equal(values.deck_c_remaining, '')
	assert.equal(values.cart_1, 'playing')
	assert.equal(values.cart_2, 'ready')
	assert.equal(values.cart_3, 'empty')
	assert.equal(values.cart_8, 'empty')
	assert.equal(values.deck_a_label, 'Song\nBand')
	assert.equal(values.deck_b_label, 'Other')
	assert.equal(values.cart_1_label, 'Jingle')
	assert.equal(values.cart_3_label, 'Cart 3')
	// Every value has a definition
	const ids = new Set(variableDefinitions(8).map((d) => d.variableId))
	for (const key of Object.keys(values)) assert.ok(ids.has(key), key)
})

test('variableValues without the app', () => {
	const values = variableValues(null, null, 8)
	assert.equal(values.app, '0')
	assert.equal(values.deck_a_status, '')
	assert.equal(values.cart_1, '')
	assert.equal(values.mutegroup_1, '')
	assert.equal(values.deck_a_label, 'A: app closed')
	assert.equal(values.cart_1_label, 'Cart 1')
})

test('cart keys take the cartwall colour', () => {
	assert.deepEqual(cartKeyColors({ title: 'Jingle', color: 'teal', playing: false }), { bg: CART_PALETTE.teal.ready, text: 'white' })
	assert.deepEqual(cartKeyColors({ title: 'Jingle', color: 'teal', playing: true }), { bg: CART_PALETTE.teal.playing, text: 'black' })
	// An app before 3.3.0 sends no colour; an unknown one falls back to grey too
	assert.deepEqual(cartKeyColors({ title: 'Bed', playing: false }), { bg: CART_PALETTE.grey.ready, text: 'white' })
	assert.deepEqual(cartKeyColors({ title: 'Bed', color: 'pink', playing: true }), { bg: CART_PALETTE.grey.playing, text: 'black' })
	assert.equal(cartKeyColors({ title: '', color: 'red', playing: false }), null)
	assert.equal(cartKeyColors(null), null)
})

test('changedValues', () => {
	assert.deepEqual(changedValues({ a: '1', b: '2' }, { a: '1', b: '3', c: '' }), { b: '3', c: '' })
})

test('deckEnding ignores streams and stopped players', () => {
	assert.equal(deckEnding(playout, 'A', 200), true)
	assert.equal(deckEnding(playout, 'A', 10), false)
	assert.equal(deckEnding(playout, 'B', 300), false)
	assert.equal(deckEnding(playout, 'C', 300), false)
})

test('paths match the bridge routes', () => {
	assert.equal(baseUrl('192.168.1.147', 8082), 'http://192.168.1.147:8082')
	assert.equal(baseUrl('::1', 8080), 'http://[::1]:8080')
	assert.equal(baseUrl('[::1]:9000', 8080), 'http://[::1]:8080')
	assert.equal(baseUrl('http://192.168.1.147', 8082), 'http://192.168.1.147:8082')
	assert.equal(baseUrl(' https://192.168.1.147:8082/api/?token=x ', 8082), 'http://192.168.1.147:8082')
	assert.equal(baseUrl('studio-pc.local', 8082), 'http://studio-pc.local:8082')
	assert.equal(baseUrl('', 8082), 'http://127.0.0.1:8082')
	assert.equal(paths.deck('A', 'toggle'), '/api/playout/deck/a/toggle')
	assert.equal(paths.cart(5), '/api/playout/cart/5')
	assert.equal(paths.muteGroup(2, 'toggle'), '/api/mutegroup/2/toggle')
	assert.equal(paths.radioCommand('PLAYER 1-1 START'), '/api/radio/command?command=PLAYER%201-1%20START')
})

test('BridgeClient sends the token and reports refusals', async () => {
	const calls = []
	const fetch = async (url, init) => {
		calls.push({ url, init })
		return { ok: false, status: 409, json: async () => ({ ok: false, error: 'Nothing is loaded in player B' }) }
	}
	const client = new BridgeClient({ host: '10.0.0.2', port: 8082, token: ' secret ' }, fetch)
	await assert.rejects(client.post('/api/playout/deck/b/play'), (error) => {
		assert.ok(error instanceof ApiError)
		assert.equal(error.status, 409)
		assert.equal(error.message, 'Nothing is loaded in player B')
		return true
	})
	assert.equal(calls[0].url, 'http://10.0.0.2:8082/api/playout/deck/b/play')
	assert.equal(calls[0].init.method, 'POST')
	assert.equal(calls[0].init.headers['X-Bridge-Token'], 'secret')
})

test('presets only use known actions and feedbacks', () => {
	const { getActionDefinitions } = require('../src/actions')
	const { getFeedbackDefinitions } = require('../src/feedbacks')
	const self = { state: {}, send() {}, log() {} }
	const actions = getActionDefinitions(self)
	const feedbacks = getFeedbackDefinitions(self)
	const presets = getPresetDefinitions('mixitplayit', { decks: ['A', 'B'], carts: 8, scenes: [{ number: 2, name: 'Live' }] })
	assert.ok(presets.deck_a_toggle.style.text.includes('$(mixitplayit:deck_a_remaining)'))
	assert.ok(presets.cart_8)
	assert.equal(presets.scene_2.style.text, 'Live')
	for (const preset of Object.values(presets)) {
		for (const step of preset.steps) for (const action of step.down) assert.ok(actions[action.actionId], action.actionId)
		for (const fb of preset.feedbacks) assert.ok(feedbacks[fb.feedbackId], fb.feedbackId)
	}
})
