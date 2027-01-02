/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Dish, Item } from '../../src/types.ts'

import { describe, expect, it } from 'vitest'
import { collectDish, dishCollection, dishUses, findCollectedIdeas, findFrequent, findIdeas, findMatches, itemHistory, openKeys, pickIdeas } from '../../src/suggestions.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2027, 0, 1)
let id = 0
const bought = (name: string, daysAgo = 1, fields: Partial<Item> = {}): Item => ({ id: `${++id}`, name, amount: '', categoryId: '', picture: '', done: true, createdAt: NOW - daysAgo * DAY, dishId: '', deleted: true, ...fields })
const dish = (title: string, day: string, fields: Partial<Dish> = {}): Dish => ({ id: `${++id}`, title, day, position: 1, ingredients: '', leftoversOf: '', deleted: false, ...fields })
function best(task: () => unknown) {
	return Math.min(...Array.from({ length: 5 }, () => {
		const start = performance.now()
		task()
		return performance.now() - start
	}))
}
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

const inCollection = (title: string, fields: Partial<Dish> = {}) => dish(title, '', fields)

describe('dishCollection', () => {
	const find = (dishes: Dish[], text: string) => findMatches(dishCollection(dishes), text).map(({ latest }) => [latest.title, latest.ingredients])

	it('suggests what is in the collection, not what was planned', () => {
		const dishes = [inCollection('Lasagne', { ingredients: 'for four' }), dish('lasagne', '2026-12-20', { ingredients: 'for two' }), dish('Lachs', '2026-12-20')]
		expect(find(dishes, 'la')).toEqual([['Lasagne', 'for four']])
		expect(find([inCollection('Lasagne', { deleted: true }), ...dishes.slice(1)], 'la')).toEqual([])
	})

	it('puts often and recently planned first, then by name', () => {
		const dishes = ['Pilzrisotto', 'Pizza', 'Pide', 'Piroggen'].map((title) => inCollection(title))
		expect(find([...dishes, dish('Pizza', '2026-12-20'), dish('Piroggen', '2026-12-20'), dish('Piroggen', '2026-12-10')], 'pi').map(([title]) => title))
			.toEqual(['Piroggen', 'Pizza', 'Pide', 'Pilzrisotto'])
	})
})

describe('collectDish', () => {
	const collect = (planned: Dish, others: Dish[] = [], isNew = true) => collectDish(Object.fromEntries([planned, ...others].map((entry) => [entry.id, entry])), planned, isNew)
	const lasagne = dish('Lasagne', '2027-01-01', { ingredients: '500 g Hack', servings: 4, url: 'https://example.com/' })

	it('adds a new title, and two devices add the same one', () => {
		const [change, ...others] = collect(lasagne)
		expect(others).toEqual([])
		expect(change).toMatchObject({ type: 'dish', fields: { title: 'Lasagne', day: '', ingredients: '500 g Hack', servings: 4, url: 'https://example.com/' } })
		expect(collect(dish('lasagne', '2027-01-05'))[0]!.id).toBe(change!.id)
		// The id belongs to a dish that has another name by now
		expect(collect(lasagne, [inCollection('Moussaka', { id: change!.id })])[0]!.id).not.toBe(change!.id)
	})

	it('leaves what is there, and fills in what is empty', () => {
		expect(collect(lasagne, [inCollection('lasagne', { ingredients: '1 kg Hack', url: 'https://example.org/' })])).toEqual([])
		expect(collect(lasagne, [inCollection('Lasagne', { id: 'c', url: 'https://example.org/' })]))
			.toEqual([{ type: 'dish', id: 'c', fields: { ingredients: '500 g Hack', servings: 4, scaling: '' } }])
	})

	it('brings a removed one back only when it is planned again', () => {
		const removed = inCollection('Lasagne', { id: 'c', deleted: true })
		expect(collect(lasagne, [removed], false)).toEqual([])
		expect(collect(lasagne, [removed])).toMatchObject([{ id: 'c', fields: { deleted: false, ingredients: '500 g Hack' } }])
		expect(collect(lasagne, [removed, inCollection('Lasagne', { ingredients: 'x', url: 'y' })])).toEqual([])
	})

	it('ignores leftovers, removed dishes and the collection itself', () => {
		expect(collect(dish('', '2027-01-01', { leftoversOf: 'x' }))).toEqual([])
		expect(collect({ ...lasagne, deleted: true })).toEqual([])
		expect(collect(inCollection('Lasagne'))).toEqual([])
	})
})

it('dishUses tells when a dish was eaten and when it comes', () => {
	const dishes = [dish('Pizza', '2026-12-01'), dish('pizza', '2026-12-20'), dish('Pizza', '2027-01-09'), dish('Pizza', '2027-01-01'), dish('Suppe', '2026-11-01'), dish('', '2026-12-02', { leftoversOf: 'x' })]
	expect([...dishUses(dishes, '2027-01-01')]).toEqual([
		['pizza', { count: 2, last: '2026-12-20', next: '2027-01-01' }],
		['suppe', { count: 1, last: '2026-11-01' }],
	])
})

describe('findIdeas', () => {
	const TODAY = '2027-01-10'
	const ideas = (dishes: Dish[], day = TODAY) => findIdeas(Object.fromEntries(dishes.map((entry) => [entry.id, entry])), day, TODAY).map(({ latest }) => latest.title)
	const many = Array.from({ length: 30 }, (_, index) => dish(`Gericht ${index}`, '2026-11-01'))

	it('has nothing without a history', () => {
		expect(ideas([])).toEqual([])
		expect(ideas([dish('Pizza', TODAY), dish('Suppe', '2027-01-12')])).toEqual([])
	})

	it('waits two weeks, counted from the chosen day', () => {
		const dishes = [dish('Pizza', '2026-12-27')]
		expect(ideas(dishes, '2027-01-10')).toEqual(['Pizza'])
		expect(ideas(dishes, '2027-01-09')).toEqual([])
		// The last time counts, in any spelling
		expect(ideas([dish('Pizza', '2026-10-01'), dish('pizza', '2027-01-05')])).toEqual([])
		expect(ideas([dish('Pizza', '2026-10-01'), dish('pizza', '2027-01-05')], '2027-01-19')).toEqual(['pizza'])
	})

	it('leaves out what is planned from today on, no matter how far away', () => {
		expect(ideas([dish('Pizza', '2026-10-01'), dish('Pizza', TODAY)], '2027-01-31')).toEqual([])
		expect(ideas([dish('Pizza', '2026-10-01'), dish('Pizza', '2027-01-23')])).toEqual([])
	})

	it('does not count removed dishes as eaten or planned', () => {
		expect(ideas([dish('Pizza', '2026-10-01', { deleted: true })])).toEqual([])
		expect(ideas([dish('Pizza', '2026-10-01'), dish('Pizza', '2027-01-08', { deleted: true }), dish('Pizza', '2027-01-12', { deleted: true })])).toEqual(['Pizza'])
	})

	it('takes leftovers for the original, never for a dish', () => {
		const pizza = dish('Pizza', '2026-10-01')
		expect(ideas([pizza, dish('', '2026-10-02', { leftoversOf: pizza.id })])).toEqual(['Pizza'])
		expect(ideas([pizza, dish('', '2027-01-12', { leftoversOf: pizza.id })])).toEqual([])
	})

	it('is the same on every device, but not on every day', () => {
		const first = ideas(many)
		expect(ideas([...many].reverse())).toEqual(first)
		expect(pickIdeas(ideas(many, '2027-01-11'), 0)).not.toEqual(pickIdeas(first, 0))
		// The others stay in order when one is planned
		expect(ideas([...many, dish(first[0]!, '2027-01-12')])).toEqual(first.slice(1))
	})

	it('prefers what was eaten often, without always showing the same', () => {
		const dishes = [...many, ...Array.from({ length: 9 }, () => dish('Pizza', '2026-11-02'))]
		const shown = Array.from({ length: 28 }, (_, index) => pickIdeas(ideas(dishes, `2027-02-${String(index + 1).padStart(2, '0')}`), 0)).flat()
		const times = (title: string) => shown.filter((name) => name === title).length
		expect(times('Pizza')).toBeGreaterThan(14)
		expect(Math.max(...many.map(({ title }) => times(title)))).toBeLessThan(times('Pizza'))
		expect(new Set(shown).size).toBeGreaterThan(20)
	})

	it('shows five at a time and starts again at the end', () => {
		expect(pickIdeas([1, 2, 3], 0)).toEqual([1, 2, 3])
		expect(pickIdeas([1, 2, 3, 4, 5, 6, 7], 0)).toEqual([1, 2, 3, 4, 5])
		expect(pickIdeas([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([6, 7, 1, 2, 3])
	})

	it('stays fast with 2000 old dishes', () => {
		const old = Object.fromEntries(Array.from({ length: 2000 }, (_, index) => dish(`Gericht Nummer ${index}`, `2026-${String(index % 11 + 1).padStart(2, '0')}-15`)).map((entry) => [entry.id, entry]))
		expect(findIdeas(old, TODAY, TODAY)).toHaveLength(2000)
		const time = best(() => findIdeas(old, TODAY, TODAY))
		expect(time).toBeLessThan(50)
	})
})

describe('findCollectedIdeas', () => {
	const ideas = (dishes: Dish[]) => findCollectedIdeas(Object.fromEntries(dishes.map((entry) => [entry.id, entry])), '2027-01-10', '2027-01-10')

	it('takes a dish as it is in the collection, and none that was removed there', () => {
		const pizza = dish('Pizza', '', { ingredients: 'flour' })
		const dishes = [dish('pizza', '2026-11-01'), pizza, dish('Soup', '2026-11-01'), dish('Soup', '', { deleted: true }), dish('Curry', '2026-11-01')]
		expect(ideas(dishes).map(({ latest }) => latest)).toEqual([pizza])
	})

	it('stays fast with ten years of dishes', () => {
		const titles = Array.from({ length: 500 }, (_, index) => `Gericht ${index}`)
		const dishes = [...titles.map((title) => dish(title, '')), ...Array.from({ length: 4000 }, (_, index) => dish(titles[index % 500]!, '2026-11-01'))]
		expect(ideas(dishes)).toHaveLength(500)
		const time = best(() => ideas(dishes))
		expect(time).toBeLessThan(50)
	})
})

it('stays fast with 5000 old items', () => {
	const items = Array.from({ length: 5000 }, (_, index) => bought(`Artikel Nummer ${index % 2500}`, index % 700))
	const history = itemHistory(items)
	const times = { change: best(() => [itemHistory(items), openKeys(items)]), key: best(() => findMatches(history, 'nummer 24')) }
	expect(findMatches(history, 'nummer 24')).toHaveLength(5)
	// Takes about 2 ms and 0.5 ms on a computer
	expect(times.change).toBeLessThan(50)
	expect(times.key).toBeLessThan(16)
})
