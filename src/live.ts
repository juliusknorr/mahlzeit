/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Options, Store } from './store.ts'

import { listen } from '@nextcloud/notify_push'

/** Also in lib/Service/PushService.php */
const SYNC_EVENT = 'mahlzeit_sync'
const PEOPLE_EVENT = 'mahlzeit_people'
const POLL_INTERVAL = 20_000
/** With push, in case a signal got lost */
const SLOW_POLL_INTERVAL = 300_000
/** How long after an answer the signal of the same change may still arrive */
const ECHO_TIME = 2000

declare global {
	/**
	 * State of `@nextcloud/notify_push`, which all apps on the page share. It offers no other way to see
	 * whether the connection works. If these ever go away, the app polls as if there was no push.
	 */
	interface Window {
		_notify_push_ws?: WebSocket | boolean | null
		_notify_push_ready?: boolean
		_notify_push_error_count?: number
		_notify_push_listeners?: Record<string, unknown>
	}
}

/**
 * Every saved request causes one signal, also for the device that sent it. That one has the answer
 * already. Signals are counted, not matched: when somebody else saves at the same moment there is
 * one more than expected, and that one counts.
 *
 * @param send sends one request
 */
export function countEchoes(send: Options['send']) {
	let expected = 0
	let until = 0
	return {
		async send(body: Parameters<Options['send']>[0]) {
			if (body.changes.length === 0) {
				return send(body)
			}
			expected = Date.now() > until ? 1 : expected + 1
			until = Infinity
			try {
				return await send(body)
			} catch (error) {
				expected = 0
				throw error
			} finally {
				until = Date.now() + ECHO_TIME
			}
		},
		/** Whether the signal that just came in belongs to a change of this tab */
		isEcho() {
			if (expected === 0 || Date.now() > until) {
				return false
			}
			expected--
			return true
		},
	}
}

/**
 * Syncs on every signal of the server. Without a working push connection it asks every 20 seconds.
 * Hidden tabs stay quiet: they get the news from the visible tab, and sync when they are shown.
 *
 * @param store store to keep up to date
 * @param isEcho tells whether a signal belongs to an own change
 * @param onPeople called when members or invitations have changed
 */
export function keepFresh(store: Pick<Store, 'sync' | 'status'>, isEcho: () => boolean, onPeople?: () => void) {
	let listening = false
	let connection: unknown
	let nextPoll = 0
	let attempt: number | undefined

	const connected = () => window._notify_push_ready ? window._notify_push_ws : undefined

	async function sync() {
		// Signals only count from the moment we listen, so the first connection gets a sync too
		connection = listening ? connected() : undefined
		nextPoll = Date.now() + SLOW_POLL_INTERVAL
		await store.sync()
		// Not earlier: without a connection or session the library fails and never tries again
		if (!listening && store.status.value === 'ok') {
			listening = true
			listenToAll()
		}
	}

	function syncIfVisible() {
		if (document.visibilityState === 'visible') {
			sync()
		}
	}

	function listenToAll() {
		if (onPeople) {
			listen(PEOPLE_EVENT, onPeople)
		}
		listen(SYNC_EVENT, onSignal)
	}

	function onSignal() {
		if (!isEcho()) {
			syncIfVisible()
		}
	}

	/**
	 * When the page started offline, another app on it may have run into that failure. The library
	 * then waits forever ("true" instead of a socket), so start it again.
	 */
	function unblock() {
		const waiting = window._notify_push_ws === true ? window._notify_push_error_count : undefined
		if (waiting !== undefined && waiting === attempt) {
			window._notify_push_ws = null
			delete window._notify_push_listeners?.[SYNC_EVENT]
			delete window._notify_push_listeners?.[PEOPLE_EVENT]
			listenToAll()
			attempt = undefined
		} else {
			attempt = waiting
		}
	}

	function check() {
		if (document.visibilityState !== 'visible') {
			return
		}
		if (listening && store.status.value === 'ok') {
			unblock()
		}
		// A new connection: signals may have been lost in between
		if (!connected() || connected() !== connection || store.status.value !== 'ok' || Date.now() >= nextPoll) {
			sync()
		}
	}

	window.addEventListener('online', syncIfVisible)
	document.addEventListener('visibilitychange', syncIfVisible)
	setInterval(check, POLL_INTERVAL)
	return sync()
}
