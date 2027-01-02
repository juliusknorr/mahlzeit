/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Database } from './db.ts'
import type { Barcode, Base, Category, Change, Dish, Item, Note, Place, Product, Queued, Setting, Shop, Stock, SyncResponse, Tables } from './types.ts'

import { computed, ref, shallowRef } from 'vue'
import { emptyBase } from './db.ts'

/** Also in lib/Controller/SyncController.php */
const MAX_CHANGES = 200
/** What is not in a change yet */
const EMPTY = {
	item: { id: '', name: '', amount: '', categoryId: '', dishId: '', done: false, picture: '', createdAt: 0, deleted: false } satisfies Item,
	category: { id: '', name: '', position: 0, deleted: false } satisfies Category,
	dish: { id: '', day: '', position: 0, title: '', ingredients: '', servings: 0, scaling: '', url: '', leftoversOf: '', deleted: false } satisfies Dish,
	shop: { id: '', name: '', order: [], off: [], deleted: false } satisfies Shop,
	place: { id: '', name: '', position: 0, deleted: false } satisfies Place,
	product: { id: '', name: '', categoryId: '', placeId: '', minimum: 1, deleted: false } satisfies Product,
	barcode: { id: '', productId: '', deleted: false } satisfies Barcode,
	stock: { id: '', productId: '', placeId: '', count: 0, level: 0, deleted: false } satisfies Stock,
	setting: { id: '', value: '', deleted: false } satisfies Setting,
}
/** Where the answer of the server and the view have the entries of a type */
export const TABLES = {
	item: 'items',
	category: 'categories',
	dish: 'dishes',
	shop: 'shops',
	place: 'places',
	product: 'products',
	barcode: 'barcodes',
	stock: 'stock',
	setting: 'settings',
} as const satisfies Record<Change['type'], keyof Tables>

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
	const tables = Object.fromEntries(Object.values(TABLES).map((table) => [
		table,
		{ ...start[table], ...Object.fromEntries((response[table] ?? []).map((row) => [row.id, row])) },
	])) as unknown as Tables
	return { household: response.household, revision: response.revision, ...tables }
}

/**
 * What the user sees: the confirmed state with all waiting changes on top
 *
 * @param base confirmed state
 * @param queue waiting changes
 */
export function project(base: Base, queue: Queued[]): Tables {
	const view: Record<string, Record<string, object>> = Object.fromEntries(Object.values(TABLES).map((table) => [table, { ...base[table] }]))
	for (const { type, id, fields } of queue) {
		const rows = view[TABLES[type]]!
		rows[id] = { ...(rows[id] ?? EMPTY[type]), ...fields, id }
	}
	return view as unknown as Tables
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
	const notes = shallowRef<Record<string, Note | undefined>>({})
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
		const savedBefore = saving
		await savedBefore
		const before = queue.value
		const stored = await db.load()
		if (saving === savedBefore) {
			notes.value = stored.notes
		}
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

	/**
	 * Stays on this device, the server never sees it
	 *
	 * @param changes undefined removes a note
	 */
	function note(changes: Record<string, Note | undefined>) {
		notes.value = { ...notes.value, ...changes }
		saving = saving.then(() => db.note(changes)).then(announce)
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
			// An older server skips what it does not know, it waits until it is updated
			const sent = batch.filter(({ type }) => response[TABLES[type]]).map(({ key }) => key)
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

	return { view, notes, note, allItems, items, categories, allDishes, dishes, shops, pending, status, ready, load, change, sync }
}

export type Store = ReturnType<typeof createStore>
