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
export function usePantry(store: Pick<Store, 'view' | 'allItems' | 'items' | 'categories' | 'change'>) {
	const message = ref<Message>()

	const setting = (id: string) => store.view.value.settings[id]?.value
	const on = computed(() => setting('pantry') === 'on')
	/** Packs, or only in stock, low and empty */
	const counting = computed(() => setting('stock') !== 'level')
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
			for (const change of [...changes].reverse()) {
				const old = row(before, change)
				const now = row(store.view.value, change)
				const ours = written.get(`${change.type} ${change.id}`)!
				const isSame = Object.keys(change.fields).every((key) => now?.[key] === ours[key])
				// Somebody has put the new product somewhere else too
				const isUsed = change.type === 'product' && !old && placesOf(change.id).length > 0
				if (isSame && !isUsed) {
					store.change({ ...change, fields: old ? Object.fromEntries(Object.keys(change.fields).map((key) => [key, old[key]])) : { deleted: true } } as Change)
				}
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

	/**
	 * Something was taken out. Decides if it has to go on the list.
	 *
	 * @param text what has happened
	 * @param product what was taken
	 * @param left how much there is now in all places
	 * @param changes what to save in any case
	 */
	function runOut(text: string, product: Product, left: number, changes: Change[]) {
		const isLow = emptyRule.value !== 'minimum' ? left === 0 : left < (counting.value ? product.minimum : 2)
		const listed = openKeys(store.items.value).has(product.name.toLowerCase())
		const ask = isLow && !listed && emptyRule.value === 'ask'
		const add = isLow && !listed && !ask
		const undo = apply(...changes, ...(add ? [toItem(product)] : []))
		message.value = {
			text: isLow && !ask ? `${text} · ${listed ? t('mahlzeit', 'Already on the list') : t('mahlzeit', 'Now on the list')}` : text,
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
			const others = total(product.id, placeId)
			runOut(text, product, counting.value ? others + value : Math.max(others, value), changes)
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

	return {
		on,
		counting,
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

		/**
		 * One pack is empty
		 *
		 * @param product what it was
		 * @param placeId where it was, undefined if there is none left anywhere
		 * @param before what has to be saved first
		 */
		take(product: Product, placeId?: string, before: Change[] = []) {
			if (placeId === undefined) {
				runOut(t('mahlzeit', '{name} was already empty', { name: product.name }, { escape: false }), product, 0, before)
			} else {
				set(product, placeId, counting.value ? amount(product.id, placeId) - 1 : 0, before)
			}
		},

		/**
		 * One pack was bought. Takes it off the list, also out of the trolley.
		 *
		 * @param product what it is
		 * @param placeId where it goes
		 * @param before what has to be saved first
		 */
		buy(product: Product, placeId: string, before: Change[] = []) {
			const items = store.items.value.filter(({ name }) => sameName(name, product.name))
			const { undo, value } = putIn(product, placeId, 1, items, before)
			const text = describe(product.name, placeId, value)
			message.value = { text: items.length > 0 ? `${text} · ${t('mahlzeit', 'Taken off the list')}` : text, undo }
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
