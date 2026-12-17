const { InstanceBase, InstanceStatus, Regex, runEntrypoint } = require('@companion-module/base')
const { ApiError, BridgeClient } = require('./api')
const { getActionDefinitions } = require('./actions')
const { getFeedbackDefinitions } = require('./feedbacks')
const { getPresetDefinitions } = require('./presets')
const {
	cartCount,
	changedValues,
	clockValues,
	deckIds,
	parseClock,
	secondsToHour,
	timeOf,
	variableDefinitions,
	variableValues,
} = require('./state')

const DEFAULT_POLL_MS = 500
/** Named scenes change rarely: read them again this often. */
const SCENES_EVERY_MS = 30000

class MixItPlayItInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		this.state = { status: null, playout: null }
		this.values = {}
		this.layout = '' // decks, carts and scenes the presets and variables were made for
		this.scenes = []
		this.scenesReadAt = 0
		this.timer = null
		this.clockTimer = null
		this.clock = {} // clock values Companion has
		this.hourLeft = null // seconds to the whole hour, for the feedback
		this.ticking = false
		this.polling = false
		this.lastProblem = ''
	}

	async init(config) {
		this.config = config
		this.setActionDefinitions(getActionDefinitions(this))
		this.setFeedbackDefinitions(getFeedbackDefinitions(this))
		this.start()
	}

	async configUpdated(config) {
		this.config = config
		this.layout = '' // the label may have changed: the presets name it
		this.start()
	}

	async destroy() {
		this.stop()
	}

	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Mix It Play It',
				value:
					'On the studio computer itself: host 127.0.0.1, no token. From another computer: turn on ' +
					'Advanced → Network Access in Mix It Play It and copy its token here. The port is shown in the app under ' +
					'Settings → Companion (8080, or 8082-8090 when 8080 is taken).',
			},
			{ type: 'textinput', id: 'host', label: 'Host', width: 6, default: '127.0.0.1', regex: Regex.SOMETHING },
			{ type: 'number', id: 'port', label: 'Port', width: 3, default: 8080, min: 1, max: 65535 },
			{ type: 'textinput', id: 'token', label: 'Access token (only from another computer)', width: 12, default: '' },
			{
				type: 'number',
				id: 'pollInterval',
				label: 'Refresh every (ms)',
				width: 4,
				default: DEFAULT_POLL_MS,
				min: 200,
				max: 5000,
			},
		]
	}

	start() {
		this.stop()
		this.client = new BridgeClient(this.config || {})
		this.lastProblem = ''
		this.scenesReadAt = 0
		this.updateStatus(InstanceStatus.Connecting)
		const interval = Math.max(200, Number(this.config && this.config.pollInterval) || DEFAULT_POLL_MS)
		this.timer = setInterval(() => this.poll(), interval)
		// The clock runs on its own, also while the app cannot be reached
		this.clockTimer = setInterval(() => this.tickClock(), 200)
		this.poll()
	}

	stop() {
		if (this.timer) clearInterval(this.timer)
		if (this.clockTimer) clearInterval(this.clockTimer)
		this.timer = null
		this.clockTimer = null
	}

	/** Reads the bridge and the app's playout, and updates variables and feedbacks. */
	async poll() {
		if (this.polling) return
		this.polling = true
		const client = this.client
		try {
			const status = await client.get('/api/status')
			let playout = null
			let appProblem = ''
			try {
				playout = await client.get('/api/playout')
			} catch (error) {
				// 503: the bridge runs, the app (or its playout) does not
				if (!(error instanceof ApiError) || error.status !== 503) throw error
				appProblem = error.message
			}
			if (client !== this.client) return // settings changed meanwhile
			await this.readScenes(status)
			this.apply(status, playout)
			if (appProblem) this.problem(InstanceStatus.UnknownWarning, `Bridge reached, but: ${appProblem}`)
			else this.problem(InstanceStatus.Ok, '')
		} catch (error) {
			if (client !== this.client) return
			this.apply(null, null)
			if (error instanceof ApiError && error.status === 403) {
				this.problem(
					InstanceStatus.AuthenticationFailure,
					'Access denied: from another computer, turn on Network Access in the app and enter its token',
				)
			} else if (error instanceof ApiError) {
				this.problem(InstanceStatus.UnknownError, error.message)
			} else {
				this.problem(InstanceStatus.ConnectionFailure, `Cannot reach ${client.base}: ${error.cause?.code || error.message}`)
			}
		} finally {
			this.polling = false
		}
	}

	/** Time of day and the countdown to the hour, sent when the second changes. */
	async tickClock() {
		if (!this.layout || this.ticking) return // variables not defined yet, or still busy
		this.ticking = true
		try {
			// Companion's own clock: this process may run on UTC (see parseClock)
			let time = null
			try {
				time = parseClock(await this.parseVariablesInString('$(internal:time_hms)'))
			} catch {
				time = null
			}
			time = time || timeOf(new Date())
			const changed = changedValues(this.clock, clockValues(time))
			this.hourLeft = secondsToHour(time)
			if (Object.keys(changed).length === 0) return
			this.clock = { ...this.clock, ...changed }
			this.setVariableValues(changed)
			this.checkFeedbacks('hour_ending')
		} finally {
			this.ticking = false
		}
	}

	/** Status and log line, only when they change (the poll runs twice a second). */
	problem(status, message) {
		const key = `${status}:${message}`
		if (key === this.lastProblem) return
		this.lastProblem = key
		this.updateStatus(status, message || null)
		if (message) this.log(status === InstanceStatus.Ok ? 'info' : 'warn', message)
		else this.log('info', `Connected to Mix It Play It at ${this.client.base}`)
	}

	async readScenes(status) {
		if (!status || !status.mixerConnected) return
		if (Date.now() - this.scenesReadAt < SCENES_EVERY_MS) return
		this.scenesReadAt = Date.now()
		try {
			const body = await this.client.get('/api/scenes')
			this.scenes = Array.isArray(body && body.scenes) ? body.scenes : []
		} catch {
			// Keep the last list; tried again next time
		}
	}

	apply(status, playout) {
		const before = JSON.stringify(this.state)
		this.state = { status, playout }
		const carts = cartCount(playout)
		const decks = deckIds(playout)
		const layout = JSON.stringify([this.label, decks, carts, this.scenes])
		if (layout !== this.layout) {
			this.layout = layout
			this.setVariableDefinitions(variableDefinitions(carts))
			this.setPresetDefinitions(getPresetDefinitions(this.label, { decks, carts, scenes: this.scenes }))
			this.values = {} // new definitions: send every value again
			this.clock = {}
		}
		const values = variableValues(status, playout, carts)
		const changed = changedValues(this.values, values)
		if (Object.keys(changed).length > 0) {
			this.values = values
			this.setVariableValues(changed)
		}
		if (JSON.stringify(this.state) !== before) this.checkFeedbacks()
	}

	/** A button: posts it, logs a refusal ("Nothing is loaded in player B"), then refreshes at once. */
	async send(path) {
		try {
			await this.client.post(path)
		} catch (error) {
			this.log('warn', `${path}: ${error.message}`)
		}
		this.poll()
	}
}

runEntrypoint(MixItPlayItInstance, [])
