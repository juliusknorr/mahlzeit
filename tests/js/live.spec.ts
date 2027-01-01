/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Status } from '../../src/store.ts'
import type { Change, SyncResponse } from '../../src/types.ts'

import { listen } from '@nextcloud/notify_push'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { memoryDatabase } from '../../src/db.ts'
import { countEchoes, keepFresh } from '../../src/live.ts'
import { createStore } from '../../src/store.ts'

vi.mock('@nextcloud/notify_push', () => ({ listen: vi.fn() }))

const MINUTE = 60_000
const milk: Change = { type: 'item', id: 'milk', fields: { name: 'Milk' } }

describe('live updates', () => {
	let page: EventTarget & Partial<Pick<Window, '_notify_push_ws' | '_notify_push_listeners'>>
	let doc: EventTarget & { visibilityState: string }

	/** What notify_push does when a signal arrives */
	const signal = () => vi.mocked(listen).mock.lastCall![1]('mahlzeit_sync', null)
	const connect = () => Object.assign(page, { _notify_push_ws: {}, _notify_push_ready: true })
	const disconnect = () => Object.assign(page, { _notify_push_ws: null, _notify_push_ready: false })

	beforeEach(() => {
		vi.useFakeTimers()
		vi.mocked(listen).mockReset()
		page = new EventTarget()
		doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
		vi.stubGlobal('window', page)
		vi.stubGlobal('document', doc)
	})
	afterEach(() => {
		vi.useRealTimers()
		vi.unstubAllGlobals()
	})

	describe('keepFresh', () => {
		const status = ref<Status>('ok')
		const sync = vi.fn(async () => {})
		const start = () => keepFresh({ sync, status }, () => false)

		beforeEach(() => {
			sync.mockClear()
			status.value = 'ok'
		})

		it('asks every 20 seconds without push', async () => {
			await start()
			await vi.advanceTimersByTimeAsync(MINUTE)
			expect(sync).toHaveBeenCalledTimes(1 + 3)
			expect(listen).toHaveBeenCalledTimes(1)
		})

		it('syncs on a signal and rarely asks with push', async () => {
			await start()
			connect()
			await vi.advanceTimersByTimeAsync(MINUTE)
			// Once for the new connection
			expect(sync).toHaveBeenCalledTimes(2)
			signal()
			expect(sync).toHaveBeenCalledTimes(3)
			await vi.advanceTimersByTimeAsync(10 * MINUTE)
			expect(sync).toHaveBeenCalledTimes(3 + 2)
		})

		it('asks again when the connection breaks, and once when it is back', async () => {
			connect()
			await start()
			await vi.advanceTimersByTimeAsync(MINUTE)
			sync.mockClear()
			disconnect()
			await vi.advanceTimersByTimeAsync(MINUTE)
			expect(sync).toHaveBeenCalledTimes(3)
			connect()
			await vi.advanceTimersByTimeAsync(2 * MINUTE)
			expect(sync).toHaveBeenCalledTimes(4)
			// Broken and back between two looks
			connect()
			await vi.advanceTimersByTimeAsync(2 * MINUTE)
			expect(sync).toHaveBeenCalledTimes(5)
		})

		it('tells about members and invitations, without a sync', async () => {
			const onPeople = vi.fn()
			await keepFresh({ sync, status }, () => false, onPeople)
			sync.mockClear()
			vi.mocked(listen).mock.calls.find(([event]) => event === 'mahlzeit_people')![1]('mahlzeit_people', null)
			expect(onPeople).toHaveBeenCalledTimes(1)
			expect(sync).not.toHaveBeenCalled()
		})

		it('keeps trying after a failure, also with push', async () => {
			connect()
			await start()
			await vi.advanceTimersByTimeAsync(MINUTE)
			sync.mockClear()
			status.value = 'error'
			await vi.advanceTimersByTimeAsync(MINUTE)
			expect(sync).toHaveBeenCalledTimes(3)
		})

		it('leaves it to the visible tab, and syncs once when shown', async () => {
			connect()
			await start()
			doc.visibilityState = 'hidden'
			signal()
			await vi.advanceTimersByTimeAsync(10 * MINUTE)
			expect(sync).toHaveBeenCalledTimes(1)
			doc.visibilityState = 'visible'
			doc.dispatchEvent(new Event('visibilitychange'))
			expect(sync).toHaveBeenCalledTimes(2)
		})

		it.each<Status>(['offline', 'signedOut', 'error'])('does not connect while %s', async (value) => {
			status.value = value
			await start()
			await vi.advanceTimersByTimeAsync(MINUTE)
			expect(listen).not.toHaveBeenCalled()
			status.value = 'ok'
			page.dispatchEvent(new Event('online'))
			await vi.advanceTimersByTimeAsync(0)
			expect(listen).toHaveBeenCalledTimes(1)
		})

		it('starts a connection again that hangs since an offline start', async () => {
			Object.assign(page, { _notify_push_ws: true, _notify_push_error_count: 0, _notify_push_listeners: { mahlzeit_sync: [], notify_file: [] } })
			await start()
			await vi.advanceTimersByTimeAsync(MINUTE - 1)
			expect(listen).toHaveBeenCalledTimes(2)
			expect(page._notify_push_ws).toBe(null)
			expect(page._notify_push_listeners).toEqual({ notify_file: [] })
		})
	})

	describe('signals of own changes', () => {
		let revision: number
		let requests: number
		let onSave: () => void
		let failure: Error | undefined

		beforeEach(() => {
			revision = 1
			requests = 0
			onSave = () => signal()
			failure = undefined
		})

		async function device() {
			const { send, isEcho } = countEchoes(async ({ changes }) => {
				requests++
				await Promise.resolve()
				if (changes.length > 0) {
					revision++
					onSave()
				}
				if (failure) {
					throw failure
				}
				return { household: '1', revision, reset: false, items: [], categories: [] } as SyncResponse
			})
			const store = createStore({ db: memoryDatabase(), send })
			connect()
			await keepFresh(store, isEcho)
			requests = 0
			return store
		}

		it('needs one request per change', async () => {
			const store = await device()
			await store.change(milk)
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toBe(1)
		})

		it('also when the signal is slower than the answer', async () => {
			onSave = () => setTimeout(signal, 500)
			const store = await device()
			await store.change(milk)
			await vi.advanceTimersByTimeAsync(1000)
			expect(requests).toBe(1)
		})

		it('does not miss somebody else who saves at the same moment', async () => {
			onSave = () => {
				signal()
				signal()
			}
			const store = await device()
			await store.change(milk)
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toBe(2)
		})

		it('does not ignore later signals when the own one got lost', async () => {
			onSave = () => {}
			const store = await device()
			await store.change(milk)
			await vi.advanceTimersByTimeAsync(3000)
			signal()
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toBe(2)
		})

		it('does not ignore signals after a failed request', async () => {
			onSave = () => {}
			const store = await device()
			failure = new Error('Network Error')
			await store.change(milk)
			failure = undefined
			onSave = () => signal()
			signal()
			await vi.advanceTimersByTimeAsync(0)
			expect(requests).toBe(2)
			expect(store.pending.value).toBe(0)
		})
	})
})
