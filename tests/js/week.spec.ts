/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Dish, Item } from '../../src/types.ts'

import { describe, expect, it } from 'vitest'
import { deriveId } from '../../src/id.ts'
import { scaleIngredients } from '../../src/servings.ts'
import { addDays, ingredientsToList, lastPosition, moveDish, nextFreeDay, toDay } from '../../src/week.ts'

const dish = (id: string, position: number, day = '2027-01-01'): Dish => ({ id, day, position, title: id, ingredients: '', leftoversOf: '', deleted: false })

describe('days', () => {
	it('uses the clock of the device', () => {
		expect(toDay(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01')
		expect(toDay(new Date(2027, 0, 1, 23, 59))).toBe('2027-01-01')
	})

	it.each([
		['2027-01-31', 1, '2027-02-01'],
		['2028-02-28', 1, '2028-02-29'],
		['2026-12-31', 1, '2027-01-01'],
		// The clocks change in Europe
		['2027-03-27', 2, '2027-03-29'],
		['2027-10-30', 2, '2027-11-01'],
	])('%s plus %i', (day, count, expected) => {
		expect(addDays(day, count)).toBe(expected)
	})
})

describe('nextFreeDay', () => {
	const days = (count: number, start = '2026-12-30') => Array.from({ length: count }, (_, index) => dish(`d${index}`, 1, addDays(start, index)))

	it.each([
		['nothing planned', [], '2026-12-30'],
		['only another day', [dish('a', 1, '2026-12-31')], '2026-12-30'],
		['the past does not count', days(1, '2026-12-29'), '2026-12-30'],
		['into the next year', days(3), '2027-01-02'],
		['a gap', [...days(1), ...days(3, '2027-01-01')], '2026-12-31'],
		['the last day', days(13), '2027-01-12'],
		['everything full', days(14), '2026-12-30'],
	])('%s', (_, dishes, expected) => {
		expect(nextFreeDay(dishes, '2026-12-30')).toBe(expected)
	})
})

describe('moveDish', () => {
	const dishes = [dish('a', 1), dish('b', 2), dish('c', 3), dish('x', 7, '2027-01-02')]
	/** Applies the changes and returns the order of the day */
	const after = (list: Dish[], ...args: [id: string, day: string, index: number]) => {
		const changes = moveDish(list, ...args)
		return list.map((entry) => ({ ...entry, ...changes.find(({ id }) => id === entry.id)?.fields }) as Dish)
			.filter(({ day }) => day === args[1])
			.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
			.map(({ id }) => id)
			.join('')
	}

	it.each([[0, 'xabc'], [1, 'axbc'], [2, 'abxc'], [3, 'abcx']])('from another day to place %i', (index, expected) => {
		expect(moveDish(dishes, 'x', '2027-01-01', index)).toHaveLength(1)
		expect(after(dishes, 'x', '2027-01-01', index)).toBe(expected)
	})

	it.each([['a', 1, 'bac'], ['a', 2, 'bca'], ['c', 0, 'cab'], ['b', 2, 'acb']])('%s within the day to place %i', (id, index, expected) => {
		expect(after(dishes, id, '2027-01-01', index)).toBe(expected)
	})

	it('to an empty day', () => {
		expect(moveDish(dishes, 'a', '2027-01-05', 0)).toEqual([{ type: 'dish', id: 'a', fields: { day: '2027-01-05', position: 0 } }])
	})

	it('numbers the day again when two dishes have the same position', () => {
		const same = [dish('a', 1), dish('b', 1), dish('x', 1, '2027-01-02')]
		expect(after(same, 'x', '2027-01-01', 1)).toBe('axb')
	})

	it('still works after many moves to the same place', () => {
		let list = dishes
		for (let i = 0; i < 200; i++) {
			const id = i % 2 ? 'b' : 'c'
			const changes = moveDish(list, id, '2027-01-01', 1)
			list = list.map((entry) => ({ ...entry, ...changes.find((change) => change.id === entry.id)?.fields }) as Dish)
				.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
			expect(list.filter(({ day }) => day === '2027-01-01')[1]!.id).toBe(id)
		}
	})

	it('finds the end of a day', () => {
		expect(lastPosition(dishes, '2027-01-01')).toBe(4)
		expect(lastPosition(dishes, '2027-01-09')).toBe(1)
	})
})

describe('deriveId', () => {
	it('never changes', () => {
		expect(deriveId('dish\n500 g flour')).toBe('c64a19c6-ab7c-8f09-8b39-b2cf91904474')
	})

	it('has the shape the server accepts, and no doubles', () => {
		const ids = Array.from({ length: 20_000 }, (_, i) => deriveId(`dish ${i % 100}\n${i} g Möhren`))
		expect(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true)
		expect(new Set(ids).size).toBe(ids.length)
	})
})

describe('ingredientsToList', () => {
	const categories = ['produce', 'meat'].map((id, position) => ({ id, name: id, position, deleted: false }))
	const ingredients = '500 g Hackfleisch\n\n  2 Zwiebeln \nSalz\nSalz\n'

	it('makes one item per line', () => {
		const changes = ingredientsToList({ id: 'd', ingredients }, [], categories)
		expect(new Set(changes.map(({ id }) => id)).size).toBe(4)
		expect(changes.map(({ fields }) => fields)).toMatchObject([
			{ name: 'Hackfleisch', amount: '500 g', categoryId: 'meat', dishId: 'd', done: false, deleted: false },
			{ name: 'Zwiebeln', amount: '2', categoryId: 'produce' },
			{ name: 'Salz', amount: '', categoryId: '' },
			{ name: 'Salz', amount: '' },
		])
	})

	it('gives the same items on two devices, other ones for another dish', () => {
		const ids = (id: string) => ingredientsToList({ id, ingredients }, [], categories).map((change) => change.id)
		expect(ids('d')).toEqual(ids('d'))
		expect(ids('d')).not.toContain(ids('e')[0])
	})

	const listed = (fields: Partial<Item>): Item => ({ id: 'x', name: 'Zwiebeln', amount: '2', categoryId: '', dishId: 'd', picture: '', done: false, createdAt: 1, deleted: false, ...fields })

	it('brings back known items without touching name and category', () => {
		const [first] = ingredientsToList({ id: 'd', ingredients }, [], categories)
		const known = listed({ id: first!.id, name: 'Tofu', amount: '500 g', done: true, deleted: true })
		expect(ingredientsToList({ id: 'd', ingredients }, [known], categories)[0]).toEqual({ type: 'item', id: first!.id, fields: { done: false, deleted: false } })
	})

	it('changes the amount of the item that is there', () => {
		// Also of items from before the ids came from the name
		expect(ingredientsToList({ id: 'd', ingredients: '3 zwiebeln' }, [listed({ id: 'old' })], categories))
			.toEqual([{ type: 'item', id: 'old', fields: { amount: '3', done: false, deleted: false } }])
	})

	it('leaves items of other dishes and typed ones alone', () => {
		const ids = ingredientsToList({ id: 'd', ingredients: '3 Zwiebeln' }, [listed({ id: 'typed', dishId: '' }), listed({ id: 'other', dishId: 'e' })], categories).map(({ id }) => id)
		expect(ids).not.toContain('typed')
		expect(ids).not.toContain('other')
	})

	it('keeps an ingredient that is there twice as two items', () => {
		const dish = { id: 'd', ingredients: '1 EL Öl\n2 EL Öl' }
		const first = ingredientsToList(dish, [], categories)
		const items = first.map(({ id, fields }, index) => listed({ ...fields as Partial<Item>, id, createdAt: index }))
		expect(ingredientsToList(dish, items, categories)).toEqual(first.map(({ id }) => ({ type: 'item', id, fields: { done: false, deleted: false } })))
	})

	it('changes the amounts after scaling, also of ticked items', () => {
		const dish = { id: 'd', ingredients: '500 g Hackfleisch\n3 Eier\nSalz' }
		const first = ingredientsToList(dish, [], categories)
		const items = first.map(({ id, fields }, index) => listed({ ...fields as Partial<Item>, id, createdAt: index, done: index === 0 }))
		const text = scaleIngredients(dish.ingredients, 4, 2, [], 'de').map((line) => line.text).join('\n')
		expect(ingredientsToList({ id: 'd', ingredients: text }, items, categories)).toEqual([
			{ type: 'item', id: first[0]!.id, fields: { amount: '250 g', done: false, deleted: false } },
			{ type: 'item', id: first[1]!.id, fields: { amount: '2', done: false, deleted: false } },
			{ type: 'item', id: first[2]!.id, fields: { done: false, deleted: false } },
		])
	})
})
