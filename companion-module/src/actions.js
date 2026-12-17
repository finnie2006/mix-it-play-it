const { paths } = require('./api')
const { DECK_IDS, MAX_CARTS, MUTE_GROUPS } = require('./state')

const deckOption = {
	type: 'dropdown',
	id: 'deck',
	label: 'Player',
	default: 'A',
	choices: DECK_IDS.map((id) => ({ id, label: `Player ${id}` })),
}

/** A number typed in a field that may hold variables, e.g. $(internal:...) on a dynamic page. */
async function numberOption(context, value, min, max) {
	const text = await context.parseVariablesInString(String(value ?? ''))
	const number = parseInt(text, 10)
	return Number.isInteger(number) && number >= min && number <= max ? number : null
}

function getActionDefinitions(self) {
	return {
		deck: {
			name: 'Player: play, pause, stop or fade',
			options: [
				deckOption,
				{
					type: 'dropdown',
					id: 'action',
					label: 'Action',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Play / pause' },
						{ id: 'play', label: 'Play' },
						{ id: 'pause', label: 'Pause' },
						{ id: 'stop', label: 'Stop' },
						{ id: 'fade', label: 'Fade out' },
					],
				},
			],
			callback: (event) => self.send(paths.deck(event.options.deck, event.options.action)),
		},
		next: {
			name: 'Next: start the next ready player',
			description: 'What is on air fades out, unless it is already past its start-next point.',
			options: [],
			callback: () => self.send(paths.next()),
		},
		cart: {
			name: 'Cart: start, or stop while it plays',
			options: [
				{
					type: 'textinput',
					id: 'number',
					label: `Cart number (1-${MAX_CARTS}, left to right, row by row)`,
					default: '1',
					useVariables: true,
				},
			],
			callback: async (event, context) => {
				const number = await numberOption(context, event.options.number, 1, MAX_CARTS)
				if (number === null) return self.log('warn', `Not a cart number: ${event.options.number}`)
				return self.send(paths.cart(number))
			},
		},
		stop_carts: {
			name: 'Cart: stop all carts',
			options: [],
			callback: () => self.send(paths.stopCarts()),
		},
		automation: {
			name: 'Automation: on, off or toggle',
			options: [
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Automation',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Toggle' },
						{ id: 'on', label: 'On' },
						{ id: 'off', label: 'Off' },
					],
				},
			],
			callback: (event) => self.send(paths.automation(event.options.mode)),
		},
		scene: {
			name: 'Mixer: load a scene',
			options: [
				{ type: 'textinput', id: 'number', label: 'Scene number (1-64)', default: '1', useVariables: true },
			],
			callback: async (event, context) => {
				const number = await numberOption(context, event.options.number, 1, 64)
				if (number === null) return self.log('warn', `Not a scene number: ${event.options.number}`)
				return self.send(paths.scene(number))
			},
		},
		mute_group: {
			name: 'Mixer: mute group on, off or toggle',
			description: 'The mixer\'s mute groups, for example all microphones at once.',
			options: [
				{
					type: 'dropdown',
					id: 'group',
					label: 'Mute group',
					default: 1,
					choices: Array.from({ length: MUTE_GROUPS }, (_, i) => ({ id: i + 1, label: `Mute group ${i + 1}` })),
				},
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Mute',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Toggle' },
						{ id: 'on', label: 'On (muted)' },
						{ id: 'off', label: 'Off' },
					],
				},
			],
			callback: (event) => self.send(paths.muteGroup(Number(event.options.group), event.options.mode)),
		},
		radio_command: {
			name: 'Radio software: send a command',
			description: 'Sent to the playout software set in the app (mAirList, RadioDJ, custom HTTP).',
			options: [{ type: 'textinput', id: 'command', label: 'Command', default: '', useVariables: true }],
			callback: async (event, context) => {
				const command = (await context.parseVariablesInString(String(event.options.command || ''))).trim()
				if (!command) return self.log('warn', 'No radio command given')
				return self.send(paths.radioCommand(command))
			},
		},
	}
}

module.exports = { getActionDefinitions }
