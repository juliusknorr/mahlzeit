/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Change, Dish, Shop, SyncResponse } from '../../src/types.ts'

import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { memoryDatabase, openDatabase } from '../../src/db.ts'
import { createStore, TABLES } from '../../src/store.ts'

type Row = Record<string, unknown> & { id: string, revision: number }

/** Does what lib/Service/SyncService.php does, as far as the devices can tell */
class FakeServer {
	household = '1'
	revision = 1
	rows = Object.fromEntries(Object.keys(TABLES).map((type) => [type, new Map<string, Row>()])) as Record<Change['type'], Map<string, Row>>
	/** Types an older version does not know */
	skips: Change['type'][] = []
	requests: number[] = []
	/** Throws before or after saving */
	failure?: { when: 'before' | 'after', error: unknown }

	send = async (body: { household: string | null, since: number, changes: Change[] }): Promise<SyncResponse> => {
		await Promise.resolve()
		const { failure } = this
		if (failure?.when === 'before') {
			throw failure.error
		}
		this.requests.push(body.changes.length)
		let { since, changes } = body
		if (body.household !== null && body.household !== this.household) {
			since = 0
			changes = []
		}
		if (changes.length > 0) {
			this.revision++
		}
		for (const { type, id, fields } of changes) {
			if (this.skips.includes(type)) {
				continue
			}
			const empty = type === 'shop' ? { name: '', order: [], off: [], deleted: false } : type === 'dish' ? { day: '', position: 0, title: '', ingredients: '', leftoversOf: '', deleted: false } : type === 'item' ? { name: '', amount: '', categoryId: '', done: false, createdAt: 0, deleted: false } : type === 'category' ? { name: '', position: 0, deleted: false } : { deleted: false }
			this.rows[type].set(id, { ...empty, ...this.rows[type].get(id), ...fields, id, revision: this.revision })
		}
		if (failure?.when === 'after') {
			throw failure.error
		}
		const newer = (type: Change['type']) => [...this.rows[type].values()].filter(({ revision }) => revision > since)
		return { household: this.household, revision: this.revision, reset: since === 0, ...Object.fromEntries((Object.keys(TABLES) as Change['type'][]).filter((type) => !this.skips.includes(type)).map((type) => [TABLES[type], newer(type)])) } as unknown as SyncResponse
	}
}

const offline = new Error('Network Error')
const add = (id: string, name = id): Change => ({ type: 'item', id, fields: { name, createdAt: 1 } })

describe('store', () => {
	let server: FakeServer
	const device = (db = memoryDatabase()) => createStore({ db, send: server.send })
	const names = (store: ReturnType<typeof device>) => store.items.value.map(({ name }) => name)

	beforeEach(() => {
		server = new FakeServer()
	})

	it('shows a change before the server answers', () => {
		const store = device()
		store.change(add('milk'))
		expect(names(store)).toEqual(['milk'])
		expect(store.pending.value).toBe(1)
	})

	it('brings changes to the other device', async () => {
		const [a, b] = [device(), device()]
		await a.change(add('milk'))
		await b.sync()
		expect(names(b)).toEqual(['milk'])
		await b.change({ type: 'item', id: 'milk', fields: { done: true } })
		await a.sync()
		expect(a.items.value[0]!.done).toBe(true)
		expect(a.pending.value).toBe(0)
	})

	it('keeps changes while offline and sends them later in order', async () => {
		const store = device()
		server.failure = { when: 'before', error: offline }
		await store.change(add('milk'))
		await store.change({ type: 'item', id: 'milk', fields: { name: 'oat milk' } })
		expect(store.status.value).toBe('offline')
		expect(names(store)).toEqual(['oat milk'])
		expect(store.pending.value).toBe(2)

		server.failure = undefined
		await store.sync()
		expect(store.status.value).toBe('ok')
		expect(store.pending.value).toBe(0)
		expect(server.rows.item.get('milk')!.name).toBe('oat milk')
	})

	it('does no harm when the answer gets lost and the change is sent again', async () => {
		const store = device()
		server.failure = { when: 'after', error: offline }
		await store.change(add('milk'))
		expect(store.pending.value).toBe(1)
		server.failure = undefined
		await store.sync()
		expect(names(store)).toEqual(['milk'])
		expect(server.rows.item.size).toBe(1)
	})

	it('merges different fields changed on two devices', async () => {
		const [a, b] = [device(), device()]
		await a.change(add('milk'))
		await b.sync()
		server.failure = { when: 'before', error: offline }
		await a.change({ type: 'item', id: 'milk', fields: { amount: '2 l' } })
		await b.change({ type: 'item', id: 'milk', fields: { done: true } })
		server.failure = undefined
		await a.sync()
		await b.sync()
		await a.sync()
		expect(a.items.value[0]).toMatchObject({ amount: '2 l', done: true })
		expect(b.items.value[0]).toMatchObject({ amount: '2 l', done: true })
	})

	it.each([[401, 'signedOut'], [500, 'error'], [429, 'error']])('status %i means %s, changes stay', async (status, expected) => {
		const store = device()
		server.failure = { when: 'before', error: { response: { status } } }
		await store.change(add('milk'))
		expect(store.status.value).toBe(expected)
		expect(store.pending.value).toBe(1)
	})

	it('sends a long queue in parts', async () => {
		const store = device()
		server.failure = { when: 'before', error: offline }
		await store.change(...Array.from({ length: 450 }, (_, i) => add(`item-${i}`)))
		server.failure = undefined
		await store.sync()
		expect(server.requests).toEqual([200, 200, 50])
		expect(store.items.value).toHaveLength(450)
	})

	it('sends changes made during a running sync', async () => {
		const store = device()
		const first = store.change(add('milk'))
		store.change(add('bread'))
		await first
		expect([...server.rows.item.keys()]).toEqual(['milk', 'bread'])
		expect(store.pending.value).toBe(0)
	})

	it('starts again when the account is in another household', async () => {
		const store = device()
		await store.change(add('milk'))
		server.household = '2'
		server.rows.item.clear()
		await store.sync()
		expect(names(store)).toEqual([])
	})

	it('hides removed items but remembers them', async () => {
		const store = device()
		await store.change(add('milk'))
		await store.change({ type: 'item', id: 'milk', fields: { deleted: true } })
		expect(names(store)).toEqual([])
		expect(store.allItems.value).toHaveLength(1)
	})

	describe('dishes', () => {
		const dish = (id: string, fields: Partial<Dish> = {}): Change => ({ type: 'dish', id, fields: { day: '2027-01-01', position: 1, title: id, ...fields } })
		const ids = (store: ReturnType<typeof device>) => store.dishes.value.map(({ id }) => id)

		it('brings dishes to the other device, sorted', async () => {
			const [a, b] = [device(), device()]
			await a.change(dish('soup', { position: 2 }), dish('pizza'))
			await b.sync()
			expect(ids(b)).toEqual(['pizza', 'soup'])
		})

		it('hides leftovers at once when the original is removed, also offline', async () => {
			const store = device()
			await store.change(dish('pizza'), dish('rest', { title: '', leftoversOf: 'pizza' }), dish('lost', { leftoversOf: 'unknown' }))
			expect(ids(store)).toEqual(['pizza', 'rest'])
			server.failure = { when: 'before', error: offline }
			await store.change({ type: 'dish', id: 'pizza', fields: { deleted: true } })
			expect(ids(store)).toEqual([])
			expect(store.allDishes.value.pizza!.title).toBe('pizza')
		})

		it('keeps dishes waiting while the server has the previous version', async () => {
			const store = device()
			server.skips = ['dish', 'shop']
			await store.change(add('milk'), dish('pizza'))
			expect(names(store)).toEqual(['milk'])
			expect(ids(store)).toEqual(['pizza'])
			expect(store.status.value).toBe('ok')
			expect(store.pending.value).toBe(1)
			await store.change(...Array.from({ length: 250 }, (_, i) => dish(`dish-${i}`)))

			server.skips = []
			await store.sync()
			expect(store.pending.value).toBe(0)
			expect(server.rows.dish.size).toBe(251)
		})
	})

	describe('shops', () => {
		const shop = (id: string, fields: Partial<Shop> = {}): Change => ({ type: 'shop', id, fields: { name: id, ...fields } })

		it('brings shops to the other device, the last order wins as a whole', async () => {
			const [a, b] = [device(), device()]
			await a.change(shop('drugstore', { order: ['soap', 'fruit'] }))
			await b.sync()
			await b.change({ type: 'shop', id: 'drugstore', fields: { order: ['fruit', 'soap'] } })
			await a.change({ type: 'shop', id: 'drugstore', fields: { off: ['fruit'] } })
			expect(a.shops.value).toMatchObject([{ name: 'drugstore', order: ['fruit', 'soap'], off: ['fruit'] }])
			await b.change({ type: 'shop', id: 'drugstore', fields: { deleted: true } })
			await a.sync()
			expect(a.shops.value).toEqual([])
		})

		it('keeps shops waiting while the server has the previous version', async () => {
			const store = device()
			server.skips = ['shop']
			await store.change(shop('drugstore'), { type: 'dish', id: 'pizza', fields: { day: '2027-01-01', title: 'pizza' } })
			expect(store.shops.value).toHaveLength(1)
			expect(store.status.value).toBe('ok')
			expect(store.pending.value).toBe(1)
			server.skips = []
			await store.sync()
			expect(store.pending.value).toBe(0)
			expect(server.rows.shop.size).toBe(1)
		})
	})

	it('keeps the pantry waiting while the server has the previous version', async () => {
		const store = device()
		server.skips = ['place', 'product', 'barcode', 'stock', 'setting']
		await store.change(add('milk'), { type: 'product', id: 'rice', fields: { name: 'rice' } }, { type: 'stock', id: 'rice-1', fields: { productId: 'rice', placeId: 'kitchen', count: 2 } })
		expect(store.status.value).toBe('ok')
		expect(store.pending.value).toBe(2)
		expect(store.view.value.stock['rice-1']).toMatchObject({ count: 2, level: 0 })
		server.skips = []
		await store.sync()
		expect(store.pending.value).toBe(0)
		expect(server.rows.stock.size).toBe(1)
	})

	describe('on the device', () => {
		beforeEach(() => {
			globalThis.indexedDB = new IDBFactory()
		})

		it('survives a restart while offline', async () => {
			const store = device(await openDatabase('anna'))
			await store.change(add('milk'))
			server.failure = { when: 'before', error: offline }
			await store.change(add('bread'))

			const restarted = device(await openDatabase('anna'))
			await restarted.load()
			expect(names(restarted)).toEqual(['bread', 'milk'])
			expect(restarted.ready.value).toBe(true)
			server.failure = undefined
			await restarted.sync()
			expect(server.rows.item.has('bread')).toBe(true)
			expect((await (await openDatabase('anna')).load()).queue).toEqual([])
		})

		it('keeps notes of all tabs, and a sync does not touch them', async () => {
			const [one, two] = [device(await openDatabase('anna')), device(await openDatabase('anna'))]
			one.note({ rice: { value: 1, seen: 2 }, milk: { value: 3, seen: 3 } })
			two.note({ salt: { value: 2, seen: 2 } })
			await two.load()
			one.note({ milk: undefined })
			await one.change(add('bread'))
			const restarted = device(await openDatabase('anna'))
			await restarted.load()
			expect(restarted.notes.value).toEqual({ rice: { value: 1, seen: 2 }, salt: { value: 2, seen: 2 } })
			const other = device(await openDatabase('ben'))
			await other.load()
			expect(other.notes.value).toEqual({})
		})

		it('keeps a note made while it loads', async () => {
			const store = device(await openDatabase('anna'))
			store.note({ rice: { value: 1, seen: 2 } })
			const loading = store.load()
			store.note({ milk: { value: 3, seen: 3 } })
			await loading
			expect(Object.keys(store.notes.value)).toEqual(['rice', 'milk'])
		})

		it('keeps accounts apart', async () => {
			await device(await openDatabase('anna')).change(add('milk'))
			const other = device(await openDatabase('ben'))
			await other.load()
			expect(names(other)).toEqual([])
		})

		it.each([[['stock', 'settings']], [['shops']], [['dishes', 'shops']]])('fetches the %s that an earlier version has skipped', async (skipped) => {
			const db = await openDatabase('anna')
			await device(db).change(add('milk'), { type: 'dish', id: 'pizza', fields: { day: '2027-01-01', title: 'pizza' } }, { type: 'shop', id: 'drugstore', fields: { name: 'drugstore' } })
			const { base } = await db.load()
			await db.commit(Object.fromEntries(Object.entries(base).filter(([key]) => !skipped.includes(key))) as unknown as typeof base, [])

			const store = device(await openDatabase('anna'))
			await store.load()
			expect(names(store)).toEqual(['milk'])
			expect(store.ready.value).toBe(true)
			await store.sync()
			expect(store.dishes.value).toHaveLength(1)
			expect(store.shops.value).toHaveLength(1)
		})

		it('sends what another tab has left behind', async () => {
			server.failure = { when: 'before', error: offline }
			await device(await openDatabase('anna')).change(add('milk'))
			server.failure = undefined
			const tab = device(await openDatabase('anna'))
			await tab.sync()
			expect(names(tab)).toEqual(['milk'])
		})
	})
})
