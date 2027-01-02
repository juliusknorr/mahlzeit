/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Store } from './store.ts'
import type { Change, Item, Place, Product, Stock } from './types.ts'

import { n, t } from '@nextcloud/l10n'
import { computed, ref } from 'vue'
import { findCategory } from './categories.ts'
import { createId, deriveId } from './id.ts'
import { TABLES } from './store.ts'
import { openKeys } from './suggestions.ts'

/** Also in lib/Service/SyncService.php */
export const MAX_PACKS = 999

/** What happens when something runs out. The first one counts until something else is chosen. */
const EMPTY_RULES = ['list', 'ask', 'minimum'] as const
export type EmptyRule = typeof EMPTY_RULES[number]

export interface Message {
	text: string
	undo?(): void
	/** Waits for an answer: should it go on the list? */
	ask?: Product
	/** How many packs it was about, to change it right after a scan */
	packs?: { count: number, max: number, isCurrent(): boolean, change(count: number): void }
}

export interface Difference {
	product: Product
	old: number
	value: number
}

const keyOf = (productId: string, placeId: string) => `${productId}\n${placeId}`
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** @param level 0 to 2 */
export function levelName(level: number): string {
	return [t('mahlzeit', 'Empty'), t('mahlzeit', 'Low'), t('mahlzeit', 'In stock')][level]!
}

/**
 * The number below the bars, always with 13 or 8 digits. Empty if the last digit, which is a checksum, does not fit.
 *
 * @param text as scanned or typed
 */
export function readCode(text: string): string {
	const digits = text.replace(/\s/g, '')
	// American packs leave out the zero at the start
	const code = digits.length === 12 ? `0${digits}` : digits
	const sum = [...code].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0)
	return /^(?:\d{8}|\d{13})$/.test(code) && sum % 10 === 0 ? code : ''
}

/**
 * What the household has at home. Like everywhere in the sync, devices send the new number and never "one less".
 *
 * @param store list with its products and places
 */
export function usePantry(store: Pick<Store, 'view' | 'allItems' | 'items' | 'categories' | 'change' | 'notes' | 'note'>) {
	const message = ref<Message>()

	const setting = (id: string) => store.view.value.settings[id]?.value
	const on = computed(() => setting('pantry') === 'on')
	/** Packs, or only in stock, low and empty */
	const counting = computed(() => setting('stock') !== 'level')
	/** Suggest names for new barcodes. Sends their number to Open Food Facts. */
	const suggesting = computed(() => setting('names') !== 'off')
	const emptyRule = computed<EmptyRule>(() => EMPTY_RULES.find((rule) => rule === setting('empty')) ?? EMPTY_RULES[0])

	const products = computed<Product[]>(() => Object.values(store.view.value.products)
		.filter(({ name, deleted }) => name !== '' && !deleted)
		.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)))
	const byName = computed(() => new Map(products.value.map((product) => [product.name.toLowerCase(), product])))
	const stock = computed(() => new Map<string, Stock>(Object.values(store.view.value.stock)
		.filter(({ deleted }) => !deleted)
		.map((row) => [keyOf(row.productId, row.placeId), row])))

	/** Also removed ones, as long as another phone has put something there in the meantime */
	const places = computed<Place[]>(() => {
		const known = new Set(products.value.map(({ id }) => id))
		const used = new Set([...stock.value.values()].filter(({ productId, count, level }) => (count > 0 || level > 0) && known.has(productId)).map(({ placeId }) => placeId))
		return Object.values(store.view.value.places)
			.filter(({ id, name, deleted }) => name !== '' && (!deleted || used.has(id)))
			.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
	})

	/** Packs or level, whatever the household uses */
	function amount(productId: string, placeId: string): number {
		const row = stock.value.get(keyOf(productId, placeId))
		return (counting.value ? row?.count : row?.level) ?? 0
	}
	function total(productId: string, except?: string): number {
		const amounts = places.value.filter(({ id }) => id !== except).map(({ id }) => amount(productId, id))
		return counting.value ? amounts.reduce((sum, value) => sum + value, 0) : Math.max(0, ...amounts)
	}
	const placesOf = (productId: string) => places.value.filter(({ id }) => amount(productId, id) > 0)
	const findProduct = (name: string) => byName.value.get(name.trim().toLowerCase())

	function findCode(code: string): Product | undefined {
		const barcode = store.view.value.barcodes[code]
		return barcode && !barcode.deleted ? products.value.find(({ id }) => id === barcode.productId) : undefined
	}

	/**
	 * Saves and returns what takes it back. What somebody else has changed since then stays.
	 *
	 * @param changes what to save
	 */
	function apply(...changes: Change[]): () => void {
		const before = store.view.value
		const row = (view: typeof before, { type, id }: Change) => view[TABLES[type]][id] as unknown as Record<string, unknown> | undefined
		const written = new Map<string, Record<string, unknown>>()
		for (const { type, id, fields } of changes) {
			written.set(`${type} ${id}`, { ...written.get(`${type} ${id}`), ...fields })
		}
		store.change(...changes)
		return () => {
			// All at once, there can be a thousand
			const view = store.view.value
			const back: Change[] = []
			for (const change of [...changes].reverse()) {
				const old = row(before, change)
				const now = row(view, change)
				const ours = written.get(`${change.type} ${change.id}`)!
				const isSame = Object.keys(change.fields).every((key) => now?.[key] === ours[key])
				// Somebody has put the new product somewhere else too
				const isUsed = change.type === 'product' && !old && Object.values(view.stock).some(({ id, productId, count, level, deleted }) => productId === change.id
					&& !deleted && (count > 0 || level > 0) && !back.some((other) => other.type === 'stock' && other.id === id))
				if (isSame && !isUsed) {
					back.push({ ...change, fields: old ? Object.fromEntries(Object.keys(change.fields).map((key) => [key, old[key]])) : { deleted: true } } as Change)
				}
			}
			if (back.length > 0) {
				store.change(...back)
			}
		}
	}

	function toStock(productId: string, placeId: string, value: number): Change {
		const row = stock.value.get(keyOf(productId, placeId))
		const numbers = counting.value
			? { count: value, level: value > 0 ? 2 : 0 }
			: { level: value, count: value > 0 ? Math.max(1, row?.count ?? 0) : 0 }
		return {
			type: 'stock',
			// Two phones that put the same thing in the same place mean the same row
			id: row?.id ?? deriveId(keyOf(productId, placeId)),
			fields: { productId, placeId, ...numbers, deleted: false },
		}
	}

	const toItem = ({ name, categoryId }: Product): Change => ({
		type: 'item',
		id: createId(),
		fields: { name, amount: '', categoryId, done: false, createdAt: Date.now() },
	})

	// How much is left counts for all places
	const isLow = (product: Product, left: number) => emptyRule.value !== 'minimum' ? left === 0 : left < (counting.value ? product.minimum : 2)
	const isListed = (product: Product) => openKeys(store.items.value).has(product.name.toLowerCase())
	/** In all places, if it was this much in one of them */
	function totalWith(productId: string, placeId: string, value: number): number {
		const others = total(productId, placeId)
		return counting.value ? others + value : Math.max(others, value)
	}

	/**
	 * Something was taken out. Decides if it has to go on the list.
	 *
	 * @param text what has happened
	 * @param product what was taken
	 * @param left how much there is now in all places
	 * @param changes what to save in any case
	 */
	function runOut(text: string, product: Product, left: number, changes: Change[]) {
		const low = isLow(product, left)
		const listed = isListed(product)
		const ask = low && !listed && emptyRule.value === 'ask'
		const add = low && !listed && !ask
		const undo = apply(...changes, ...(add ? [toItem(product)] : []))
		message.value = {
			text: low && !ask ? `${text} · ${listed ? t('mahlzeit', 'Already on the list') : t('mahlzeit', 'Now on the list')}` : text,
			undo: changes.length > 0 || add ? undo : undefined,
			ask: ask ? product : undefined,
		}
	}

	function describe(name: string, placeId: string, value: number): string {
		const place = places.value.find(({ id }) => id === placeId)?.name ?? ''
		return counting.value
			? t('mahlzeit', '{name}: {count} in {place}', { name, count: value, place }, { escape: false })
			: t('mahlzeit', '{name}: {level} in {place}', { name, level: levelName(value), place }, { escape: false })
	}

	function set(product: Product, placeId: string, next: number, before: Change[] = []) {
		const value = Math.min(MAX_PACKS, Math.max(0, next))
		const old = amount(product.id, placeId)
		const text = describe(product.name, placeId, value)
		const changes = [...before, toStock(product.id, placeId, value)]
		if (value < old) {
			runOut(text, product, totalWith(product.id, placeId, value), changes)
		} else {
			message.value = { text, undo: apply(...changes) }
		}
	}

	function putIn(product: Product, placeId: string, packs: number, items: Item[], before: Change[] = []) {
		const value = counting.value ? Math.min(MAX_PACKS, amount(product.id, placeId) + packs) : 2
		const undo = apply(
			...before,
			toStock(product.id, placeId, value),
			{ type: 'product', id: product.id, fields: { placeId } },
			// Bought, so it counts for the suggestions
			...items.map(({ id }): Change => ({ type: 'item', id, fields: { done: true, deleted: true } })),
		)
		return { undo, value }
	}

	/**
	 * Scanned once, but there are more of them. Takes the scan back and does it again with another number.
	 *
	 * @param count packs so far
	 * @param max most that make sense
	 * @param current the number that the scan has changed
	 * @param before what had to be saved first
	 * @param again does it for a number of packs
	 */
	function offerPacks(count: number, max: number, current: () => number, before: Change[], again: (count: number) => void) {
		const done = message.value
		if (!counting.value || !done || max < 2) {
			return
		}
		const after = current()
		// Not any more when the stock or the new product was changed since, doing it again would overwrite that
		const isCurrent = () => counting.value && current() === after && before.every(({ type, id, fields }) => {
			const now = store.view.value[TABLES[type]][id] as unknown as Record<string, unknown> | undefined
			// Putting it somewhere sets the place
			return Object.entries(fields).every(([key, value]) => key === 'placeId' || now?.[key] === value)
		})
		message.value = { ...done, packs: { count, max, isCurrent, change(next) {
			if (Number.isInteger(next) && next >= 1 && next <= max && next !== count && isCurrent()) {
				done.undo?.()
				again(next)
			}
		} } }
	}

	/** Packs and levels are different numbers, so each has its own notes */
	const noteKey = (productId: string, placeId: string) => `${counting.value ? 'count' : 'level'}\n${keyOf(productId, placeId)}`
	/** Counted before the stock has changed: what is right now? Nobody knows, so it counts as not counted. */
	function isOutdated(productId: string, placeId: string): boolean {
		const note = store.notes.value[noteKey(productId, placeId)]
		return note !== undefined && note.seen !== amount(productId, placeId)
	}
	function noted(productId: string, placeId: string): number | undefined {
		return isOutdated(productId, placeId) ? undefined : store.notes.value[noteKey(productId, placeId)]?.value
	}

	/**
	 * Counted, but not saved for the household yet
	 *
	 * @param productId what was counted
	 * @param placeId where
	 * @param value how much there is
	 */
	function note(productId: string, placeId: string, value: number) {
		// Undo of an earlier scan would take this away too
		message.value = undefined
		store.note({ [noteKey(productId, placeId)]: { value: Math.min(MAX_PACKS, Math.max(0, value)), seen: amount(productId, placeId) } })
	}
	/**
	 * Returns what brings them back
	 *
	 * @param placeId where
	 */
	function forgetNotes(placeId: string): () => void {
		const keys = products.value.map(({ id }) => noteKey(id, placeId)).filter((key) => store.notes.value[key])
		const before = Object.fromEntries(keys.map((key) => [key, store.notes.value[key]]))
		message.value = undefined
		store.note(Object.fromEntries(keys.map((key) => [key, undefined])))
		return () => store.note(before)
	}

	/**
	 * What stocktaking would change in a place
	 *
	 * @param placeId where
	 * @param isAll what was not counted is not there any more. Something outdated was there when it was counted, it stays.
	 */
	const findDifferences = (placeId: string, isAll: boolean): Difference[] => products.value
		.map((product) => {
			const old = amount(product.id, placeId)
			return { product, old, value: noted(product.id, placeId) ?? (isAll && !isOutdated(product.id, placeId) ? 0 : old) }
		})
		.filter(({ old, value }) => old !== value)

	return {
		on,
		counting,
		suggesting,
		emptyRule,
		places,
		products,
		message,
		amount,
		total,
		placesOf,
		findProduct,
		findCode,
		set,
		codesOf: (productId: string) => Object.values(store.view.value.barcodes).filter((barcode) => !barcode.deleted && barcode.productId === productId),
		isUsed: (placeId: string) => products.value.some(({ id }) => amount(id, placeId) > 0),

		/**
		 * The product with this name, a new one if there is none
		 *
		 * @param name what it is called
		 * @param code barcode that belongs to it from now on
		 * @return with what has to be saved first
		 */
		prepare(name: string, code?: string): { product: Product, changes: Change[] } {
			const known = findProduct(name)
			const product = known ?? {
				// Not derived from the name: products get renamed, and then two of them would share an id
				id: createId(),
				name: name.trim(),
				categoryId: findCategory({ name, amount: '' }, store.allItems.value, store.categories.value),
				placeId: '',
				minimum: 1,
				deleted: false,
			}
			const { id, ...fields } = product
			return { product, changes: [
				...(known ? [] : [{ type: 'product' as const, id, fields }]),
				...(code ? [{ type: 'barcode' as const, id: code, fields: { productId: id, deleted: false } }] : []),
			] }
		},

		noted,
		isOutdated,
		note,
		forgetNotes,
		findDifferences,

		/**
		 * Counts one more pack. Without counting packs it is just there.
		 *
		 * @param product what it is
		 * @param placeId where
		 * @param before what has to be saved first
		 * @param packs how many
		 */
		noteOne(product: Product, placeId: string, before: Change[] = [], packs = 1) {
			const undo = apply(...before)
			const value = counting.value ? Math.min(MAX_PACKS, (noted(product.id, placeId) ?? 0) + packs) : 2
			const key = noteKey(product.id, placeId)
			const old = store.notes.value[key]
			const startsAgain = isOutdated(product.id, placeId)
			note(product.id, placeId, value)
			const text = counting.value
				? t('mahlzeit', '{name}: {count} counted', { name: product.name, count: value }, { escape: false })
				: `${product.name}: ${levelName(value)}`
			message.value = {
				text: startsAgain ? `${text} · ${t('mahlzeit', 'The stock has changed, the count starts again')}` : text,
				undo() {
					store.note({ [key]: old })
					undo()
				},
			}
			offerPacks(packs, MAX_PACKS, () => noted(product.id, placeId) ?? 0, before, (next) => this.noteOne(product, placeId, before, next))
		},

		/**
		 * Saves what was counted in a place
		 *
		 * @param placeId where
		 * @param isAll what was not counted is not there any more
		 * @param toList put what is missing now on the list
		 */
		finishStocktaking(placeId: string, isAll: boolean, toList: boolean) {
			const differences = findDifferences(placeId, isAll)
			const missing = toList
				? differences.filter(({ product, old, value }) => value < old && isLow(product, totalWith(product.id, placeId, value)) && !isListed(product))
				: []
			const undo = apply(
				...differences.map(({ product, value }) => toStock(product.id, placeId, value)),
				...missing.map(({ product }) => toItem(product)),
			)
			const bringBack = forgetNotes(placeId)
			message.value = {
				text: differences.length === 0 ? t('mahlzeit', 'Everything was right') : n('mahlzeit', '%n product corrected', '%n products corrected', differences.length),
				undo: differences.length === 0
					? undefined
					: () => {
							undo()
							bringBack()
						},
			}
		},

		/**
		 * One pack is empty
		 *
		 * @param product what it was
		 * @param placeId where it was, undefined if there is none left anywhere
		 * @param before what has to be saved first
		 * @param packs how many
		 */
		take(product: Product, placeId?: string, before: Change[] = [], packs = 1) {
			if (placeId === undefined) {
				runOut(t('mahlzeit', '{name} was already empty', { name: product.name }, { escape: false }), product, 0, before)
			} else {
				const old = amount(product.id, placeId)
				set(product, placeId, counting.value ? old - packs : 0, before)
				offerPacks(packs, old, () => amount(product.id, placeId), before, (next) => this.take(product, placeId, before, next))
			}
		},

		/**
		 * One pack was bought. Takes it off the list, also out of the trolley.
		 *
		 * @param product what it is
		 * @param placeId where it goes
		 * @param before what has to be saved first
		 * @param packs how many
		 */
		buy(product: Product, placeId: string, before: Change[] = [], packs = 1) {
			const items = store.items.value.filter(({ name }) => sameName(name, product.name))
			const { undo, value } = putIn(product, placeId, packs, items, before)
			const text = describe(product.name, placeId, value)
			message.value = { text: items.length > 0 ? `${text} · ${t('mahlzeit', 'Taken off the list')}` : text, undo }
			offerPacks(packs, MAX_PACKS, () => amount(product.id, placeId), before, (next) => this.buy(product, placeId, before, next))
		},

		/**
		 * Empties the trolley
		 *
		 * @param rows items with their place, which is empty for what does not belong into the pantry
		 */
		unpack(rows: { item: Item, placeId: string, packs: number }[]) {
			const undos = rows.map(({ item, placeId, packs }) => {
				if (placeId === '') {
					return apply({ type: 'item', id: item.id, fields: { deleted: true } })
				}
				const { product, changes } = this.prepare(item.name)
				return putIn(changes.length > 0 ? { ...product, categoryId: item.categoryId } : product, placeId, packs, [item], changes).undo
			})
			message.value = {
				text: n('mahlzeit', '%n item put away', '%n items put away', rows.filter(({ placeId }) => placeId !== '').length),
				undo: () => undos.reverse().forEach((undo) => undo()),
			}
		},

		answer(yes: boolean) {
			const product = message.value?.ask
			const undo = message.value?.undo
			message.value = undefined
			if (product && yes) {
				const takeOff = apply(toItem(product))
				message.value = {
					text: `${product.name} · ${t('mahlzeit', 'Now on the list')}`,
					undo() {
						takeOff()
						undo?.()
					},
				}
			}
		},

		remove(product: Product) {
			message.value = {
				text: t('mahlzeit', '{name} removed from the pantry', { name: product.name }, { escape: false }),
				undo: apply({ type: 'product', id: product.id, fields: { deleted: true } }),
			}
		},

		forgetMessage() {
			message.value = undefined
		},

		undo() {
			const undo = message.value?.undo
			message.value = undefined
			undo?.()
		},

		/** @param value false hides the pantry, everything in it stays */
		turn(value: boolean) {
			const starters = [['kitchen', t('mahlzeit', 'Kitchen')], ['cellar', t('mahlzeit', 'Cellar')], ['freezer', t('mahlzeit', 'Freezer')]] as const
			store.change(
				{ type: 'setting', id: 'pantry', fields: { value: value ? 'on' : 'off' } },
				...(value && places.value.length === 0
					? starters.map(([id, name], index): Change => ({ type: 'place', id, fields: { name, position: index + 1, deleted: false } }))
					: []),
			)
		},
		setCounting(value: boolean) {
			store.change({ type: 'setting', id: 'stock', fields: { value: value ? 'count' : 'level' } })
		},
		setSuggesting(value: boolean) {
			store.change({ type: 'setting', id: 'names', fields: { value: value ? 'on' : 'off' } })
		},
		setEmptyRule(value: EmptyRule) {
			store.change({ type: 'setting', id: 'empty', fields: { value } })
		},

		/**
		 * For the list: what is still there
		 *
		 * @param name name of an item
		 */
		describeStock(name: string): string | undefined {
			const product = on.value ? findProduct(name) : undefined
			const left = product ? total(product.id) : 0
			if (!product || left === 0) {
				return undefined
			}
			const where = placesOf(product.id).map((place) => place.name).join(', ')
			return counting.value
				? t('mahlzeit', '{count} left: {places}', { count: left, places: where }, { escape: false })
				: `${levelName(left)}: ${where}`
		},
	}
}

export type Pantry = ReturnType<typeof usePantry>
