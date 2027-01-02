/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Base, Note, Queued } from './types.ts'

const PREFIX = 'mahlzeit-'

export interface Stored {
	base: Base
	queue: Queued[]
	/** Only on this device. The keys are made in src/pantry.ts. */
	notes: Record<string, Note>
}

export interface Database {
	load(): Promise<Stored>
	add(changes: Queued[]): Promise<void>
	/** Undefined removes a note */
	note(changes: Record<string, Note | undefined>): Promise<void>
	/** Saves what the server confirmed and removes the sent changes, both or nothing */
	commit(base: Base, sent: number[]): Promise<void>
}

/** A state without anything in it, before the first sync */
export function emptyBase(): Base {
	return { household: null, revision: 0, items: {}, categories: {}, dishes: {}, shops: {}, places: {}, products: {}, barcodes: {}, stock: {}, settings: {} }
}

/**
 * A version that does not know dishes, shops or the pantry stored none, although it has seen their revisions. Everything
 * is fetched again then, and until that has worked the list stays as it is.
 *
 * @param stored what is on the device
 */
function upgradeBase(stored?: Partial<Base>): Base {
	const empty = emptyBase()
	const complete = stored !== undefined && Object.keys(empty).every((key) => key in stored)
	return { ...empty, ...stored, ...(complete ? {} : { revision: 0 }) }
}

function mergeNotes(notes: Record<string, Note>, changes: Record<string, Note | undefined>): Record<string, Note> {
	return Object.fromEntries(Object.entries({ ...notes, ...changes }).filter((entry): entry is [string, Note] => entry[1] !== undefined))
}

/** Used when the browser offers no storage (private window): works, but forgets on reload */
export function memoryDatabase(): Database {
	let base = emptyBase()
	let queue: Queued[] = []
	let notes: Record<string, Note> = {}
	return {
		load: async () => ({ base, queue: [...queue], notes }),
		note: async (changes) => {
			notes = mergeNotes(notes, changes)
		},
		add: async (changes) => {
			queue.push(...changes)
		},
		commit: async (confirmed, sent) => {
			base = confirmed
			queue = queue.filter(({ key }) => !sent.includes(key))
		},
	}
}

function finished(transaction: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve()
		transaction.onabort = () => reject(transaction.error)
	})
}

function open(name: string): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(name, 1)
		request.onupgradeneeded = () => {
			request.result.createObjectStore('base')
			request.result.createObjectStore('queue', { keyPath: 'key' })
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
		// Safari sometimes never answers
		setTimeout(() => reject(new Error('IndexedDB did not answer')), 3000)
	})
}

/**
 * When a session has ended, Nextcloud deletes all databases and the local storage of the browser and opens the
 * login page (wipeBrowserStorages in core/src/utils/xhr-request.js). That would also delete changes that are not
 * sent yet and what src/view.ts remembers, so it does not get to see ours. Signing out on purpose still removes
 * everything.
 */
export function protectStorage() {
	Storage.prototype.clear = function() {
		Object.keys(this).filter((key) => !key.startsWith(PREFIX)).forEach((key) => this.removeItem(key))
	}

	const databases = globalThis.indexedDB?.databases?.bind(indexedDB)
	if (databases) {
		indexedDB.databases = async () => (await databases()).filter(({ name }) => !name?.startsWith(PREFIX))
	}
}

/**
 * Every account has its own database, so nobody sees the list of someone else on a shared device
 *
 * @param userId signed-in account
 */
export async function openDatabase(userId: string): Promise<Database> {
	let db: IDBDatabase
	try {
		db = await open(PREFIX + userId)
	} catch {
		return memoryDatabase()
	}
	return {
		async load() {
			const transaction = db.transaction(['base', 'queue'])
			const base = transaction.objectStore('base').get('base')
			const queue = transaction.objectStore('queue').getAll()
			const notes = transaction.objectStore('base').get('notes')
			await finished(transaction)
			return { base: upgradeBase(base.result), queue: queue.result, notes: notes.result ?? {} }
		},
		async note(changes) {
			// Read again in the same transaction, another tab may have counted too
			const transaction = db.transaction('base', 'readwrite')
			const store = transaction.objectStore('base')
			const notes = store.get('notes')
			notes.onsuccess = () => store.put(mergeNotes(notes.result ?? {}, changes), 'notes')
			await finished(transaction)
		},
		async add(changes) {
			const transaction = db.transaction('queue', 'readwrite')
			changes.forEach((change) => transaction.objectStore('queue').put(change))
			await finished(transaction)
		},
		async commit(base, sent) {
			const transaction = db.transaction(['base', 'queue'], 'readwrite')
			transaction.objectStore('base').put(base, 'base')
			sent.forEach((key) => transaction.objectStore('queue').delete(key))
			await finished(transaction)
		},
	}
}
