const { colors } = require('./feedbacks')

const baseStyle = { size: 'auto', color: colors.white, bgcolor: colors.black }

function button(category, name, text, down, feedbacks = [], style = {}) {
	return {
		type: 'button',
		category,
		name,
		style: { ...baseStyle, text, ...style },
		steps: [{ down, up: [] }],
		feedbacks,
	}
}

/**
 * Ready-made buttons to drag onto a page.
 * label: the connection's label, for the variables on the buttons ($(label:deck_a_remaining)).
 * decks: the players in use; carts: how many carts; scenes: [{ number, name }] with a name.
 */
function getPresetDefinitions(label, { decks, carts, scenes }) {
	const v = (name) => `$(${label}:${name})`
	const presets = {}

	for (const id of decks) {
		const d = id.toLowerCase()
		const deckFeedbacks = [
			{ feedbackId: 'deck_status', options: { deck: id, status: 'ready' }, style: { bgcolor: colors.green } },
			{ feedbackId: 'deck_status', options: { deck: id, status: 'paused' }, style: { bgcolor: colors.orange } },
			{ feedbackId: 'deck_status', options: { deck: id, status: 'playing' }, style: { bgcolor: colors.red } },
			{ feedbackId: 'deck_ending', options: { deck: id, seconds: 10 }, style: { bgcolor: colors.yellow, color: colors.black } },
			{ feedbackId: 'deck_status', options: { deck: id, status: 'error' }, style: { bgcolor: colors.grey } },
		]
		presets[`deck_${d}_toggle`] = button(
			'Players',
			`Player ${id}: play / pause with time left`,
			`${id}\\n${v(`deck_${d}_remaining`)}`,
			[{ actionId: 'deck', options: { deck: id, action: 'toggle' } }],
			deckFeedbacks,
		)
		presets[`deck_${d}_title`] = button(
			'Players',
			`Player ${id}: title and artist`,
			v(`deck_${d}_label`),
			[{ actionId: 'deck', options: { deck: id, action: 'toggle' } }],
			deckFeedbacks,
			{ size: '7' },
		)
		presets[`deck_${d}_fade`] = button(
			'Players',
			`Player ${id}: fade out`,
			`FADE ${id}`,
			[{ actionId: 'deck', options: { deck: id, action: 'fade' } }],
			[{ feedbackId: 'deck_fading', options: { deck: id }, style: { bgcolor: colors.orange } }],
		)
		presets[`deck_${d}_stop`] = button('Players', `Player ${id}: stop`, `STOP ${id}`, [
			{ actionId: 'deck', options: { deck: id, action: 'stop' } },
		])
	}

	presets.next = button(
		'Players',
		'Next: start the next player',
		`NEXT\\n${v('next')}`,
		[{ actionId: 'next', options: {} }],
		[{ feedbackId: 'automation', options: {}, style: { bgcolor: colors.green } }],
		{ bgcolor: colors.blue },
	)
	presets.automation = button(
		'Players',
		'Automation on / off',
		'AUTO',
		[{ actionId: 'automation', options: { mode: 'toggle' } }],
		[{ feedbackId: 'automation', options: {}, style: { bgcolor: colors.green } }],
	)

	for (let n = 1; n <= carts; n++) {
		presets[`cart_${n}`] = button(
			'Carts',
			`Cart ${n}`,
			`${v(`cart_${n}_label`)}\\n${v(`cart_${n}_remaining`)}`,
			[{ actionId: 'cart', options: { number: String(n) } }],
			[{ feedbackId: 'cart_color', options: { number: n } }],
		)
	}
	presets.stop_carts = button('Carts', 'Stop all carts', 'STOP\\nCARTS', [{ actionId: 'stop_carts', options: {} }], [], {
		bgcolor: colors.red,
	})

	presets.on_air = button('Studio', 'On air light', 'ON AIR', [], [
		{ feedbackId: 'on_air', options: {}, style: { bgcolor: colors.red } },
	], { color: colors.grey })
	presets.speakers = button('Studio', 'Speakers muted', 'SPEAKERS', [], [
		{ feedbackId: 'speakers_muted', options: {}, style: { bgcolor: colors.orange, color: colors.white } },
	], { color: colors.grey })
	presets.silence = button('Studio', 'Silence alarm', 'SILENCE', [], [
		{ feedbackId: 'silence', options: {}, style: { bgcolor: colors.red, color: colors.white } },
	], { color: colors.grey })
	presets.top_of_hour = button(
		'Studio',
		'Countdown to the whole hour',
		v('hour_remaining'),
		[],
		[
			{ feedbackId: 'hour_ending', options: { seconds: 60 }, style: { bgcolor: colors.orange } },
			{ feedbackId: 'hour_ending', options: { seconds: 10 }, style: { bgcolor: colors.red } },
		],
	)
	presets.clock = button('Studio', 'Time of day', v('clock_time'), [], [])
	presets.status = button('Studio', 'App and mixer status', `APP ${v('app')}\\nMIXER ${v('mixer')}`, [], [
		{ feedbackId: 'mixer', options: {}, style: { bgcolor: colors.green } },
		{ feedbackId: 'app', options: {}, isInverted: true, style: { bgcolor: colors.red } },
	], { size: '14' })

	for (let n = 1; n <= 4; n++) {
		presets[`mute_group_${n}`] = button(
			'Mute groups',
			`Mute group ${n}`,
			`MUTE\\n${n}`,
			[{ actionId: 'mute_group', options: { group: n, mode: 'toggle' } }],
			[{ feedbackId: 'mute_group', options: { group: n }, style: { bgcolor: colors.red } }],
		)
	}

	const sceneList = scenes.length > 0 ? scenes : Array.from({ length: 8 }, (_, i) => ({ number: i + 1, name: '' }))
	for (const scene of sceneList) {
		presets[`scene_${scene.number}`] = button(
			'Scenes',
			`Scene ${scene.number}${scene.name ? `: ${scene.name}` : ''}`,
			scene.name || `SCENE ${scene.number}`,
			[{ actionId: 'scene', options: { number: String(scene.number) } }],
			[{ feedbackId: 'scene', options: { number: scene.number }, style: { bgcolor: colors.green } }],
		)
	}

	return presets
}

module.exports = { getPresetDefinitions }
