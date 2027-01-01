/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Dish, Item } from '../../src/types.ts'

import { describe, expect, it } from 'vitest'
import { dishHistory, findFrequent, findMatches, itemHistory, openKeys } from '../../src/suggestions.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2027, 0, 1)
let id = 0
const bought = (name: string, daysAgo = 1, fields: Partial<Item> = {}): Item => ({ id: `${++id}`, name, amount: '', categoryId: '', picture: '', done: true, createdAt: NOW - daysAgo * DAY, dishId: '', deleted: true, ...fields })
const names = (known: { latest: Item }[]) => known.map(({ latest }) => latest.name)
const match = (items: Item[], text: string) => names(findMatches(itemHistory(items), text))
const frequent = (items: Item[]) => names(findFrequent(itemHistory(items), openKeys(items)))

describe('itemHistory', () => {
	it('has every name once, in the newest spelling', () => {
		const [milk, ...others] = itemHistory([bought('Milch', 1), bought('milch', 9), bought('MILCH', 20)])
		expect(others).toEqual([])
		expect(milk).toMatchObject({ key: 'milch', count: 3, latest: { name: 'Milch' } })
	})

	it('leaves out what was removed without being ticked', () => {
		expect(names(itemHistory([bought('Mlich', 1, { done: false }), bought('Milch'), bought('Brot', 1, { done: false, deleted: false })]))).toEqual(['Milch', 'Brot'])
	})
})

describe('findMatches', () => {
	it('prefers names that start with the text over names with a later word', () => {
		const items = [...Array.from({ length: 5 }, () => bought('Passierte Tomaten')), bought('Tomatenmark'), bought('Kirschtomaten')]
		expect(match(items, 'tom')).toEqual(['Tomatenmark', 'Passierte Tomaten'])
	})

	it('finds a later word behind a part of a word, and with umlauts', () => {
		expect(match([bought('Kokosöl Öl')], 'öl')).toEqual(['Kokosöl Öl'])
		expect(match([bought('Kokosöl')], 'öl')).toEqual([])
		expect(match([bought('Bio-Milch')], 'mil')).toEqual(['Bio-Milch'])
	})

	it('puts often and recently used first', () => {
		expect(match([bought('Kaffee', 3), bought('Kartoffeln', 3), bought('Kartoffeln', 10)], 'ka')).toEqual(['Kartoffeln', 'Kaffee'])
		expect(match([bought('Kaffee', 3), bought('Kartoffeln', 4)], 'ka')).toEqual(['Kaffee', 'Kartoffeln'])
		// Three times a year ago is less than once this week
		expect(match([bought('Kaffee', 3), ...[360, 365, 370].map((days) => bought('Kartoffeln', days))], 'ka')).toEqual(['Kaffee', 'Kartoffeln'])
	})

	it('takes the text as it is, and shows at most five', () => {
		expect(match([bought('Milch')], '.*')).toEqual([])
		expect(match([bought('Milch')], '  ')).toEqual([])
		expect(match(Array.from({ length: 9 }, (_, index) => bought(`Tee ${index}`)), 'tee')).toHaveLength(5)
	})
})

describe('findFrequent', () => {
	it('has what was used twice and is not on the list', () => {
		expect(frequent([])).toEqual([])
		expect(frequent([bought('Milch'), bought('milch'), bought('Brot'), bought('Eier'), bought('Eier')])).toEqual(['Milch', 'Eier'])
		expect(frequent([bought('Milch'), bought('Milch'), bought('milch', 0, { done: false, deleted: false })])).toEqual([])
		// In the trolley, so it can be needed again
		expect(frequent([bought('Milch'), bought('Milch', 0, { deleted: false })])).toEqual(['Milch'])
	})

	it('has at most eight', () => {
		expect(frequent(Array.from({ length: 40 }, (_, index) => bought(`Tee ${index % 20}`)))).toHaveLength(8)
	})
})

describe('dishHistory', () => {
	const dish = (title: string, day: string, fields: Partial<Dish> = {}): Dish => ({ id: `${++id}`, title, day, position: 1, ingredients: '', leftoversOf: '', deleted: false, ...fields })
	const find = (dishes: Dish[], text: string, except = '') => findMatches(dishHistory(dishes, except), text).map(({ latest }) => [latest.title, latest.ingredients])

	it('has every dish once, in the newest version', () => {
		expect(find([
			dish('lasagne', '2026-11-03', { ingredients: 'old' }),
			dish('Lasagne', '2026-12-20', { ingredients: 'new' }),
			dish('Lasagne', '2026-12-01', { ingredients: 'older' }),
			dish('Gemüselasagne', '2026-12-01'),
		], 'las')).toEqual([['Lasagne', 'new']])
	})

	it('knows removed dishes, but prefers one that stayed on the same day', () => {
		const removed = dish('Pizza', '2026-12-20', { ingredients: 'removed', deleted: true })
		expect(find([removed], 'pi')).toEqual([['Pizza', 'removed']])
		expect(find([removed, dish('Pizza', '2026-12-20', { ingredients: 'stayed' })], 'pi')).toEqual([['Pizza', 'stayed']])
	})

	it('leaves out leftovers and the dish itself', () => {
		const pizza = dish('Pizza', '2026-12-20')
		expect(find([pizza], 'pi', pizza.id)).toEqual([])
		expect(dishHistory([dish('', '2026-12-21', { leftoversOf: pizza.id })], '')).toEqual([])
	})
})

it('stays fast with 5000 old items', () => {
	const items = Array.from({ length: 5000 }, (_, index) => bought(`Artikel Nummer ${index % 2500}`, index % 700))
	const best = (task: () => unknown) => Math.min(...Array.from({ length: 5 }, () => {
		const start = performance.now()
		task()
		return performance.now() - start
	}))
	const history = itemHistory(items)
	const times = { change: best(() => [itemHistory(items), openKeys(items)]), key: best(() => findMatches(history, 'nummer 24')) }
	expect(findMatches(history, 'nummer 24')).toHaveLength(5)
	// Takes about 2 ms and 0.5 ms on a computer
	expect(times.change).toBeLessThan(50)
	expect(times.key).toBeLessThan(16)
})
