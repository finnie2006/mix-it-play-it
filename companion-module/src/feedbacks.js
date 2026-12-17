const { combineRgb } = require('@companion-module/base')
const {
	DECK_IDS,
	DECK_STATUSES,
	MAX_CARTS,
	MUTE_GROUPS,
	findDeck,
	findCart,
	cartStatus,
	deckEnding,
	muteGroupActive,
} = require('./state')

const colors = {
	white: combineRgb(255, 255, 255),
	black: combineRgb(0, 0, 0),
	red: combineRgb(200, 0, 0),
	orange: combineRgb(230, 120, 0),
	yellow: combineRgb(230, 200, 0),
	green: combineRgb(0, 150, 60),
	blue: combineRgb(0, 90, 200),
	grey: combineRgb(60, 60, 60),
}

const deckOption = {
	type: 'dropdown',
	id: 'deck',
	label: 'Player',
	default: 'A',
	choices: DECK_IDS.map((id) => ({ id, label: `Player ${id}` })),
}

const cartOption = { type: 'number', id: 'number', label: 'Cart number', default: 1, min: 1, max: MAX_CARTS }

function getFeedbackDefinitions(self) {
	const playout = () => self.state.playout
	const status = () => self.state.status || {}
	return {
		deck_status: {
			type: 'boolean',
			name: 'Player: status',
			description: 'Playing, paused, ready (loaded), empty or error',
			defaultStyle: { bgcolor: colors.red, color: colors.white },
			options: [
				deckOption,
				{
					type: 'dropdown',
					id: 'status',
					label: 'Status',
					default: 'playing',
					choices: DECK_STATUSES.map((id) => ({ id, label: id })),
				},
			],
			callback: (fb) => {
				const deck = findDeck(playout(), fb.options.deck)
				return !!deck && deck.status === fb.options.status
			},
		},
		deck_ending: {
			type: 'boolean',
			name: 'Player: ending soon',
			description: 'The player plays and has at most this many seconds left',
			defaultStyle: { bgcolor: colors.yellow, color: colors.black },
			options: [deckOption, { type: 'number', id: 'seconds', label: 'Seconds left', default: 10, min: 1, max: 600 }],
			callback: (fb) => deckEnding(playout(), fb.options.deck, fb.options.seconds),
		},
		deck_fading: {
			type: 'boolean',
			name: 'Player: fading out',
			defaultStyle: { bgcolor: colors.orange, color: colors.white },
			options: [deckOption],
			callback: (fb) => !!findDeck(playout(), fb.options.deck)?.fading,
		},
		deck_next: {
			type: 'boolean',
			name: 'Player: Next starts this player',
			defaultStyle: { bgcolor: colors.blue, color: colors.white },
			options: [deckOption],
			callback: (fb) => String(playout()?.next || '').toUpperCase() === fb.options.deck,
		},
		cart_status: {
			type: 'boolean',
			name: 'Cart: status',
			defaultStyle: { bgcolor: colors.orange, color: colors.white },
			options: [
				cartOption,
				{
					type: 'dropdown',
					id: 'status',
					label: 'Status',
					default: 'playing',
					choices: [
						{ id: 'playing', label: 'playing' },
						{ id: 'ready', label: 'ready (loaded)' },
						{ id: 'empty', label: 'empty' },
					],
				},
			],
			callback: (fb) => !!playout() && cartStatus(findCart(playout(), fb.options.number)) === fb.options.status,
		},
		automation: {
			type: 'boolean',
			name: 'Automation: on',
			defaultStyle: { bgcolor: colors.green, color: colors.white },
			options: [],
			callback: () => !!playout()?.automation,
		},
		on_air: {
			type: 'boolean',
			name: 'Studio: on air (a microphone is open)',
			defaultStyle: { bgcolor: colors.red, color: colors.white },
			options: [],
			callback: () => !!status().onAir,
		},
		speakers_muted: {
			type: 'boolean',
			name: 'Studio: speakers muted',
			defaultStyle: { bgcolor: colors.orange, color: colors.white },
			options: [],
			callback: () => !!status().speakerMuted,
		},
		silence: {
			type: 'boolean',
			name: 'Studio: silence alarm',
			defaultStyle: { bgcolor: colors.red, color: colors.white },
			options: [],
			callback: () => !!status().silenceAlarm,
		},
		mixer: {
			type: 'boolean',
			name: 'Mixer: connected',
			defaultStyle: { bgcolor: colors.green, color: colors.white },
			options: [],
			callback: () => !!status().mixerConnected,
		},
		scene: {
			type: 'boolean',
			name: 'Mixer: scene is loaded',
			defaultStyle: { bgcolor: colors.green, color: colors.white },
			options: [{ type: 'number', id: 'number', label: 'Scene number', default: 1, min: 1, max: 64 }],
			callback: (fb) => status().sceneNumber === fb.options.number,
		},
		mute_group: {
			type: 'boolean',
			name: 'Mixer: mute group active',
			defaultStyle: { bgcolor: colors.red, color: colors.white },
			options: [
				{
					type: 'dropdown',
					id: 'group',
					label: 'Mute group',
					default: 1,
					choices: Array.from({ length: MUTE_GROUPS }, (_, i) => ({ id: i + 1, label: `Mute group ${i + 1}` })),
				},
			],
			callback: (fb) => muteGroupActive(status(), Number(fb.options.group)) === true,
		},
		app: {
			type: 'boolean',
			name: 'App: running',
			description: 'Mix It Play It is open and its playout answers',
			defaultStyle: { bgcolor: colors.green, color: colors.white },
			options: [],
			callback: () => !!playout(),
		},
	}
}

module.exports = { getFeedbackDefinitions, colors }
