/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Store } from './store.ts'
import type { Category, Change, Shop } from './types.ts'

import { computed } from 'vue'
import { createId } from './id.ts'
import { useRemembered } from './view.ts'

/** The shop with the order every household has: the positions of the categories. Versions without shops use it too. */
const FIRST = 'first'

/**
 * Nothing to choose from as long as there is only one
 *
 * @param shops all shops of the household
 */
export function listShops(shops: Shop[]): Shop[] {
	return shops.length < 2
		? []
		: [...shops].sort((a, b) => Number(b.id === FIRST) - Number(a.id === FIRST) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/**
 * Categories the shop does not know yet come last
 *
 * @param categories sorted by position
 * @param shop shop to sort for
 */
export function sortFor(categories: Category[], shop?: Shop): Category[] {
	if (!shop || shop.id === FIRST) {
		return categories
	}
	const places = new Map(shop.order.map((id, index) => [id, index]))
	const place = ({ id }: Category) => places.get(id) ?? places.size
	return [...categories].sort((a, b) => place(a) - place(b))
}

/**
 * The shops of the household and the one this device is in
 *
 * @param store list with its categories and shops
 */
export function useShops(store: Pick<Store, 'categories' | 'shops' | 'change'>) {
	const remembered = useRemembered('shop')
	const list = computed(() => listShops(store.shops.value))
	/** Undefined without a choice of shops. The first one if the chosen one is gone. */
	const current = computed<Shop | undefined>(() => list.value.find(({ id }) => id === remembered.value) ?? list.value[0])
	const categories = computed(() => sortFor(store.categories.value, current.value))
	const off = computed(() => new Set(current.value?.off))

	/**
	 * Numbers all again: two phones may have given two categories the same position
	 *
	 * @param order all categories
	 */
	const toPositions = (order: Category[]): Change[] => order
		.map((category, index) => ({ category, position: index + 1 }))
		.filter(({ category, position }) => category.position !== position)
		.map(({ category, position }) => ({ type: 'category', id: category.id, fields: { position } }))

	return {
		list,
		current,
		categories,
		off,
		choose(id: string) {
			remembered.value = id
		},
		/**
		 * Starts with the order on the screen
		 *
		 * @param name name of the new shop
		 * @param firstName name for the order there was before, if this is the second shop
		 */
		add(name: string, firstName: string) {
			const id = createId()
			const first: Change[] = store.shops.value.some((shop) => shop.id === FIRST)
				? []
				: [{ type: 'shop', id: FIRST, fields: { name: firstName, off: [], deleted: false } }]
			store.change(...first, { type: 'shop', id, fields: { name, order: categories.value.map((category) => category.id) } })
			remembered.value = id
		},
		rename(shop: Shop, name: string) {
			store.change({ type: 'shop', id: shop.id, fields: { name } })
		},
		/**
		 * The next shop moves up when the first one is removed
		 *
		 * @param shop shop to remove
		 */
		remove(shop: Shop) {
			const next = list.value[1]
			if (shop.id === FIRST && next) {
				store.change(
					...toPositions(sortFor(store.categories.value, next)),
					{ type: 'shop', id: FIRST, fields: { name: next.name, off: next.off } },
					{ type: 'shop', id: next.id, fields: { deleted: true } },
				)
			} else {
				store.change({ type: 'shop', id: shop.id, fields: { deleted: true } })
			}
		},
		/**
		 * Moves a category in the current shop only
		 *
		 * @param from index in categories
		 * @param to index in categories
		 */
		move(from: number, to: number) {
			const order = [...categories.value]
			order.splice(to, 0, ...order.splice(from, 1))
			const shop = current.value
			store.change(...(shop && shop.id !== FIRST
				? [{ type: 'shop' as const, id: shop.id, fields: { order: order.map(({ id }) => id) } }]
				: toPositions(order)))
		},
		toggle(shop: Shop, category: Category) {
			const without = shop.off.filter((id) => id !== category.id)
			store.change({ type: 'shop', id: shop.id, fields: { off: without.length < shop.off.length ? without : [...without, category.id] } })
		},
	}
}

export type Shops = ReturnType<typeof useShops>
