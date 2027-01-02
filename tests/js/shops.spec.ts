/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Change } from '../../src/types.ts'

import { beforeEach, describe, expect, it } from 'vitest'
import { memoryDatabase } from '../../src/db.ts'
import { useShops } from '../../src/shops.ts'
import { createStore } from '../../src/store.ts'

const category = (id: string, position: number): Change => ({ type: 'category', id, fields: { name: id, position } })

describe('shops', () => {
	let store: ReturnType<typeof createStore>
	let shops: ReturnType<typeof useShops>
	const order = () => shops.categories.value.map(({ id }) => id)
	const names = () => shops.list.value.map(({ name }) => name)

	beforeEach(() => {
		// Never connected, so this is also how it works offline
		store = createStore({ db: memoryDatabase(), send: () => Promise.reject(new Error('Network Error')) })
		store.change(category('fruit', 1), category('bread', 2), category('soap', 3))
		shops = useShops(store)
	})

	it('has no shops at the start and moves the positions like before', () => {
		expect(shops.list.value).toEqual([])
		expect(shops.current.value).toBeUndefined()
		shops.move(1, 0)
		expect(order()).toEqual(['bread', 'fruit', 'soap'])
		expect(store.categories.value.map(({ id, position }) => [id, position])).toEqual([['bread', 1], ['fruit', 2], ['soap', 3]])
		expect(store.shops.value).toEqual([])
	})

	it('starts a shop with the order on the screen, then each has its own', () => {
		shops.move(1, 0)
		shops.add('Drugstore', 'Supermarket')
		expect(names()).toEqual(['Supermarket', 'Drugstore'])
		expect(shops.current.value!.name).toBe('Drugstore')
		expect(order()).toEqual(['bread', 'fruit', 'soap'])

		shops.move(2, 0)
		expect(order()).toEqual(['soap', 'bread', 'fruit'])
		shops.choose(shops.list.value[0]!.id)
		expect(order()).toEqual(['bread', 'fruit', 'soap'])
	})

	it('shows categories the shop does not know at the end, also after they were moved elsewhere', () => {
		shops.add('Drugstore', 'Supermarket')
		shops.move(2, 0)
		store.change(category('pets', 0), category('books', 4))
		expect(order()).toEqual(['soap', 'fruit', 'bread', 'pets', 'books'])
		store.change({ type: 'category', id: 'fruit', fields: { deleted: true } })
		expect(order()).toEqual(['soap', 'bread', 'pets', 'books'])
	})

	it('switches a category off for one shop, and its place stays', () => {
		shops.add('Drugstore', 'Supermarket')
		const [fruit] = shops.categories.value
		shops.toggle(shops.current.value!, fruit!)
		expect([...shops.off.value]).toEqual(['fruit'])
		shops.choose(shops.list.value[0]!.id)
		expect([...shops.off.value]).toEqual([])
		shops.choose(shops.list.value[1]!.id)
		shops.toggle(shops.current.value!, fruit!)
		expect([...shops.off.value]).toEqual([])
		expect(order()).toEqual(['fruit', 'bread', 'soap'])
	})

	it('falls back to the first shop when the chosen one is gone', () => {
		shops.add('Bakery', 'Supermarket')
		shops.add('Drugstore', 'Supermarket')
		expect(names()).toEqual(['Supermarket', 'Bakery', 'Drugstore'])
		store.change({ type: 'shop', id: shops.current.value!.id, fields: { deleted: true } })
		expect(shops.current.value!.name).toBe('Supermarket')
	})

	it('has nothing to choose when one is left, and nothing is switched off', () => {
		shops.add('Drugstore', 'Supermarket')
		shops.choose(shops.list.value[0]!.id)
		shops.toggle(shops.current.value!, shops.categories.value[0]!)
		shops.remove(shops.list.value[1]!)
		expect(shops.list.value).toEqual([])
		expect([...shops.off.value]).toEqual([])
		expect(order()).toEqual(['fruit', 'bread', 'soap'])
	})

	it('keeps the other shop as it is when the first one is removed', () => {
		shops.add('Drugstore', 'Supermarket')
		shops.move(2, 0)
		shops.toggle(shops.current.value!, shops.categories.value[1]!)
		shops.add('Bakery', 'Supermarket')
		shops.remove(shops.list.value.find(({ name }) => name === 'Bakery')!)
		expect(shops.current.value!.name).toBe('Supermarket')
		shops.add('Market', 'Supermarket')
		shops.remove(shops.list.value[0]!)
		// By name: Drugstore moves up, Market stays
		expect(names()).toEqual(['Drugstore', 'Market'])
		shops.choose(shops.list.value[0]!.id)
		expect(order()).toEqual(['soap', 'fruit', 'bread'])
		expect([...shops.off.value]).toEqual(['fruit'])

		shops.remove(shops.list.value[1]!)
		expect(order()).toEqual(['soap', 'fruit', 'bread'])
		shops.add('Market', 'Supermarket')
		expect(names()).toEqual(['Drugstore', 'Market'])
	})
})
