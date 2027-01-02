/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Database } from './db.ts'
import type { Base, Category, Change, Dish, Item, Queued, Shop, SyncResponse } from './types.ts'

import { computed, ref, shallowRef } from 'vue'
import { emptyBase } from './db.ts'

/** Also in lib/Controller/SyncController.php */
const MAX_CHANGES = 200
const NEW_ITEM: Item = { id: '', name: '', amount: '', categoryId: '', dishId: '', done: false, picture: '', createdAt: 0, deleted: false }
const NEW_CATEGORY: Category = { id: '', name: '', position: 0, deleted: false }
const NEW_DISH: Dish = { id: '', day: '', position: 0, title: '', ingredients: '', servings: 0, scaling: '', url: '', leftoversOf: '', deleted: false }
const NEW_SHOP: Shop = { id: '', name: '', order: [], off: [], deleted: false }
/** Where the answer of the server has the entries of a type */
const ANSWERS = { item: 'items', category: 'categories', dish: 'dishes', shop: 'shops' } as const

export type Status = 'ok' | 'offline' | 'signedOut' | 'error'

export interface Options {
	db: Database
	/** Sends one request. Rejects with { response: { status } } when the server answered with an error. */
	send(body: { household: string | null, since: number, changes: Change[] }): Promise<SyncResponse>
	/** Runs one sync at a time over all tabs */
	lock?(task: () => Promise<void>): Promise<void>
	/** Tells other tabs that the stored data has changed */
	announce?(): void
}

/**
 * The confirmed state plus the answer of the server
 *
 * @param base confirmed so far
 * @param response answer of the server
 */
export function applyResponse(base: Base, response: SyncResponse): Base {
	const start = response.reset || base.household !== response.household ? emptyBase() : base
	return {
		household: response.household,
		revision: response.revision,
		items: { ...start.items, ...Object.fromEntries(response.items.map((item) => [item.id, item])) },
		categories: { ...start.categories, ...Object.fromEntries(response.categories.map((category) => [category.id, category])) },
		dishes: { ...start.dishes, ...Object.fromEntries((response.dishes ?? []).map((dish) => [dish.id, dish])) },
		shops: { ...start.shops, ...Object.fromEntries((response.shops ?? []).map((shop) => [shop.id, shop])) },
	}
}

/**
 * What the user sees: the confirmed state with all waiting changes on top
 *
 * @param base confirmed state
 * @param queue waiting changes
 */
export function project(base: Base, queue: Queued[]): Pick<Base, 'items' | 'categories' | 'dishes' | 'shops'> {
	const items = { ...base.items }
	const categories = { ...base.categories }
	const dishes = { ...base.dishes }
	const shops = { ...base.shops }
	for (const change of queue) {
		if (change.type === 'item') {
			items[change.id] = { ...(items[change.id] ?? NEW_ITEM), ...change.fields, id: change.id }
		} else if (change.type === 'dish') {
			dishes[change.id] = { ...(dishes[change.id] ?? NEW_DISH), ...change.fields, id: change.id }
		} else if (change.type === 'shop') {
			shops[change.id] = { ...(shops[change.id] ?? NEW_SHOP), ...change.fields, id: change.id }
		} else {
			categories[change.id] = { ...(categories[change.id] ?? NEW_CATEGORY), ...change.fields, id: change.id }
		}
	}
	return { items, categories, dishes, shops }
}

/**
 * Every change is shown at once, saved on the device, then sent. Nothing waits for the network.
 *
 * @param options storage and connection
 */
export function createStore(options: Options) {
	const { db, send, lock = (task) => task(), announce = () => {} } = options
	const base = shallowRef(emptyBase())
	const queue = shallowRef<Queued[]>([])
	const status = ref<Status>('ok')
	const ready = ref(false)
	let lastKey = 0
	let saving: Promise<unknown> = Promise.resolve()
	let running: Promise<void> | undefined
	let again = false

	const view = computed(() => project(base.value, queue.value))
	/** Also removed items: they remember the category of a name */
	const allItems = computed<Item[]>(() => Object.values(view.value.items).filter(({ name }) => name !== ''))
	const items = computed(() => allItems.value.filter(({ deleted }) => !deleted)
		.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)))
	const categories = computed<Category[]>(() => Object.values(view.value.categories)
		.filter(({ name, deleted }) => name !== '' && !deleted)
		.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)))
	/** Also removed dishes: their items stay on the list and still show what they are for */
	const allDishes = computed(() => view.value.dishes)
	/** Leftovers go with the original. The server does the same, here it also works offline. */
	const dishes = computed<Dish[]>(() => Object.values(allDishes.value)
		.filter(({ day, deleted, leftoversOf }) => day !== '' && !deleted && (leftoversOf === '' || allDishes.value[leftoversOf]?.deleted === false))
		.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)))
	const shops = computed<Shop[]>(() => Object.values(view.value.shops).filter(({ name, deleted }) => name !== '' && !deleted))
	const pending = computed(() => queue.value.length)

	/** Reads what this or another tab has stored */
	async function load() {
		await saving
		const before = queue.value
		const stored = await db.load()
		// Keep what has happened here in the meantime
		if (stored.base.household !== base.value.household || stored.base.revision >= base.value.revision) {
			base.value = stored.base
		}
		queue.value = [...stored.queue, ...queue.value.filter((change) => !before.includes(change))]
		ready.value = ready.value || stored.base.household !== null
	}

	function change(...changes: Change[]) {
		const queued = changes.map((entry) => {
			// Random last digits, so two tabs never use the same key
			lastKey = Math.max(lastKey + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000))
			return { ...entry, key: lastKey }
		})
		queue.value = [...queue.value, ...queued]
		saving = saving.then(() => db.add(queued)).then(announce)
		return sync()
	}

	async function exchange() {
		let left: boolean
		do {
			await saving
			const stored = await db.load()
			const batch = stored.queue.slice(0, MAX_CHANGES)
			const response = await send({
				household: stored.base.household,
				since: stored.base.revision,
				changes: batch.map(({ type, id, fields }) => ({ type, id, fields }) as Change),
			})
			// An older server skips dishes or shops, they wait until it is updated
			const sent = batch.filter(({ type }) => response[ANSWERS[type]]).map(({ key }) => key)
			const confirmed = applyResponse(stored.base, response)
			await db.commit(confirmed, sent)
			base.value = confirmed
			queue.value = queue.value.filter(({ key }) => !sent.includes(key))
			ready.value = true
			announce()
			left = stored.queue.length > MAX_CHANGES && sent.length > 0
		} while (left)
	}

	/** Sends and fetches. Calls while it runs are combined into one more round. */
	function sync(): Promise<void> {
		if (running) {
			again = true
			return running
		}
		running = (async () => {
			try {
				do {
					again = false
					await lock(exchange)
				} while (again)
				status.value = 'ok'
			} catch (error) {
				const code = (error as { response?: { status?: number } }).response?.status
				status.value = code === undefined ? 'offline' : code === 401 ? 'signedOut' : 'error'
			} finally {
				running = undefined
			}
		})()
		return running
	}

	return { allItems, items, categories, allDishes, dishes, shops, pending, status, ready, load, change, sync }
}

export type Store = ReturnType<typeof createStore>
