/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Change } from '../../src/types.ts'

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDatabase } from '../../src/db.ts'
import { readCode, usePantry } from '../../src/pantry.ts'
import { onlyNew } from '../../src/scanner.ts'
import { createStore } from '../../src/store.ts'

vi.mock('zxing-wasm/reader/zxing_reader.wasm?url', () => ({ default: 'reader.wasm' }))

const product = (id: string, fields: object = {}): Change => ({ type: 'product', id, fields: { name: id, categoryId: 'pantry', ...fields } })

describe('pantry', () => {
	let store: ReturnType<typeof createStore>
	let pantry: ReturnType<typeof usePantry>
	const get = (name: string) => pantry.findProduct(name)!
	const list = () => store.items.value.filter(({ done }) => !done).map(({ name }) => name)
	const addItem = (id: string, name: string, done = false) => store.change({ type: 'item', id, fields: { name, done, createdAt: 1 } })

	beforeEach(() => {
		// Never connected, so this is also how it works offline
		store = createStore({ db: memoryDatabase(), send: () => Promise.reject(new Error('Network Error')) })
		pantry = usePantry(store)
		pantry.turn(true)
		store.change(product('Rice'), product('Milk'))
	})

	it('is off until somebody wants it, and keeps everything when it is switched off', () => {
		const other = createStore({ db: memoryDatabase(), send: () => Promise.reject(new Error('Network Error')) })
		expect(usePantry(other).on.value).toBe(false)
		expect(pantry.places.value.map(({ id }) => id)).toEqual(['kitchen', 'cellar', 'freezer'])
		store.change({ type: 'place', id: 'kitchen', fields: { name: 'Shelf' } })
		pantry.turn(false)
		expect(pantry.describeStock('Rice')).toBeUndefined()
		pantry.turn(true)
		expect(pantry.places.value.map(({ name }) => name)).toEqual(['Shelf', 'Cellar', 'Freezer'])
	})

	it('puts the last pack on the list, and undo takes both back', () => {
		pantry.set(get('Rice'), 'kitchen', 2)
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual([])
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual(['Rice'])
		expect(store.items.value[0]!.categoryId).toBe('pantry')
		pantry.undo()
		expect(list()).toEqual([])
		expect(pantry.amount('Rice', 'kitchen')).toBe(1)
	})

	it('looks at all places before something is empty', () => {
		pantry.set(get('Rice'), 'kitchen', 1)
		pantry.set(get('Rice'), 'cellar', 3)
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual([])
		expect(pantry.total('Rice')).toBe(3)
		expect(pantry.describeStock('rice')).toBe('3 left: Cellar')
	})

	it('does not add what is on the list', () => {
		addItem('a', 'rice')
		pantry.take(get('Rice'))
		expect(list()).toEqual(['rice'])
		expect(pantry.message.value!.undo).toBeUndefined()
	})

	it('asks first if the household wants that', () => {
		pantry.setEmptyRule('ask')
		pantry.set(get('Rice'), 'kitchen', 1)
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual([])
		expect(pantry.message.value!.ask!.name).toBe('Rice')
		pantry.answer(true)
		expect(list()).toEqual(['Rice'])
		pantry.undo()
		expect(list()).toEqual([])
		expect(pantry.amount('Rice', 'kitchen')).toBe(1)
	})

	it('knows a minimum', () => {
		pantry.setEmptyRule('minimum')
		store.change(product('Rice', { minimum: 3 }))
		pantry.set(get('Rice'), 'kitchen', 4)
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual([])
		pantry.take(get('Rice'), 'kitchen')
		expect(list()).toEqual(['Rice'])
	})

	it('works without counting, and packs survive a change of mind', () => {
		pantry.set(get('Rice'), 'kitchen', 3)
		pantry.setCounting(false)
		expect(pantry.amount('Rice', 'kitchen')).toBe(2)
		pantry.setEmptyRule('minimum')
		pantry.set(get('Rice'), 'kitchen', 1)
		expect(list()).toEqual(['Rice'])
		pantry.setCounting(true)
		expect(pantry.amount('Rice', 'kitchen')).toBe(3)
		pantry.setCounting(false)
		pantry.take(get('Rice'), 'kitchen')
		pantry.setCounting(true)
		expect(pantry.amount('Rice', 'kitchen')).toBe(0)
	})

	it('takes what was bought off the list and out of the trolley', () => {
		addItem('a', 'milk')
		addItem('b', 'Milk', true)
		pantry.buy(get('Milk'), 'cellar')
		expect(store.items.value).toEqual([])
		// Bought, so it is suggested again
		expect(store.allItems.value.every(({ done }) => done)).toBe(true)
		expect(get('Milk').placeId).toBe('cellar')
		pantry.undo()
		expect(list()).toEqual(['milk'])
		expect(store.items.value).toHaveLength(2)
		expect(pantry.total('Milk')).toBe(0)
	})

	it('remembers a new barcode, also a second one', () => {
		const first = pantry.prepare('Chickpeas', '4009999000011')
		pantry.buy(first.product, 'cellar', first.changes)
		const second = pantry.prepare('chickpeas', '40099996')
		expect(second.product.id).toBe(first.product.id)
		pantry.buy(second.product, 'cellar', second.changes)
		expect(pantry.findCode('40099996')!.name).toBe('Chickpeas')
		expect(pantry.total(first.product.id)).toBe(2)
		store.change({ type: 'product', id: first.product.id, fields: { deleted: true } })
		expect(pantry.findCode('4009999000011')).toBeUndefined()
	})

	describe('several packs with one scan', () => {
		const packs = () => pantry.message.value!.packs!

		it('buys them, and undo takes all of it back', () => {
			addItem('a', 'Beans')
			const { product, changes } = pantry.prepare('Beans', '40099996')
			pantry.buy(product, 'cellar', changes)
			packs().change(6)
			packs().change(5)
			expect(pantry.total(product.id)).toBe(5)
			expect(packs().count).toBe(5)
			expect(pantry.findCode('40099996')!.name).toBe('Beans')
			expect(list()).toEqual([])
			pantry.undo()
			expect(get('Beans')).toBeUndefined()
			expect(list()).toEqual(['Beans'])
		})

		it('takes them, not more than there are, and the list follows', () => {
			pantry.set(get('Rice'), 'cellar', 3)
			pantry.take(get('Rice'), 'cellar')
			expect(packs().max).toBe(3)
			packs().change(4)
			expect(pantry.total('Rice')).toBe(2)
			packs().change(3)
			expect(list()).toEqual(['Rice'])
			packs().change(2)
			expect([pantry.total('Rice'), list()]).toEqual([1, []])
			pantry.undo()
			expect(pantry.total('Rice')).toBe(3)
		})

		it('counts them on top of what was counted', () => {
			pantry.noteOne(get('Rice'), 'cellar')
			pantry.noteOne(get('Rice'), 'cellar')
			packs().change(4)
			expect(pantry.noted('Rice', 'cellar')).toBe(5)
			pantry.undo()
			expect(pantry.noted('Rice', 'cellar')).toBe(1)
		})

		it.each([0, -1, 1.5, Number.NaN, 1000])('ignores %s', (count) => {
			pantry.buy(get('Rice'), 'cellar')
			packs().change(count)
			expect(pantry.total('Rice')).toBe(1)
		})

		it('does not count twice when somebody else has changed the stock', () => {
			pantry.buy(get('Rice'), 'cellar')
			const { change } = packs()
			usePantry(store).set(get('Rice'), 'cellar', 8)
			change(3)
			expect(pantry.total('Rice')).toBe(8)
		})

		it('does not overwrite what was changed about a new product', () => {
			const { product, changes } = pantry.prepare('Beans', '40099996')
			pantry.buy(product, 'cellar', changes)
			const { change, isCurrent } = packs()
			expect(isCurrent()).toBe(true)
			store.change({ type: 'product', id: product.id, fields: { name: 'White beans' } })
			expect(isCurrent()).toBe(false)
			change(2)
			expect(pantry.total(get('White beans').id)).toBe(1)
		})

		it('ends when the household stops counting', () => {
			pantry.set(get('Rice'), 'cellar', 3)
			pantry.take(get('Rice'), 'cellar')
			const { change } = packs()
			pantry.setCounting(false)
			change(2)
			expect(list()).toEqual([])
			expect(pantry.amount('Rice', 'cellar')).toBe(2)
		})

		it('has nothing to offer without packs', () => {
			pantry.setCounting(false)
			pantry.buy(get('Rice'), 'cellar')
			expect(packs()).toBeUndefined()
		})
	})

	describe('stocktaking', () => {
		beforeEach(() => {
			pantry.set(get('Rice'), 'cellar', 3)
			pantry.set(get('Milk'), 'cellar', 2)
			pantry.set(get('Milk'), 'kitchen', 1)
		})
		const changes = (isAll: boolean) => pantry.findDifferences('cellar', isAll).map(({ product, old, value }) => [product.name, old, value])

		it('changes nothing before it is finished', () => {
			pantry.note('Rice', 'cellar', 1)
			expect(pantry.amount('Rice', 'cellar')).toBe(3)
			expect(changes(false)).toEqual([['Rice', 3, 1]])
			expect(changes(true)).toEqual([['Milk', 2, 0], ['Rice', 3, 1]])
			expect(pantry.noted('Rice', 'kitchen')).toBeUndefined()
			pantry.forgetNotes('cellar')
			expect(changes(false)).toEqual([])
		})

		it('leaves what was not counted, and undo takes everything back', () => {
			pantry.note('Rice', 'cellar', 0)
			pantry.finishStocktaking('cellar', false, true)
			expect([pantry.total('Rice'), pantry.total('Milk')]).toEqual([0, 3])
			expect(list()).toEqual(['Rice'])
			expect(pantry.noted('Rice', 'cellar')).toBeUndefined()
			pantry.undo()
			expect(pantry.amount('Rice', 'cellar')).toBe(3)
			expect(list()).toEqual([])
		})

		it('brings the notes back too, so nothing has to be counted again', () => {
			pantry.note('Rice', 'cellar', 1)
			pantry.finishStocktaking('cellar', false, false)
			pantry.undo()
			expect(changes(false)).toEqual([['Rice', 3, 1]])
		})

		it('does not overwrite what has changed since it was counted', () => {
			pantry.note('Rice', 'cellar', 5)
			pantry.take(get('Rice'), 'cellar')
			expect(pantry.isOutdated('Rice', 'cellar')).toBe(true)
			expect(changes(false)).toEqual([])
			// It was there, so it is not gone
			expect(changes(true)).toEqual([['Milk', 2, 0]])
			pantry.noteOne(get('Rice'), 'cellar')
			expect(pantry.message.value!.text).toContain('the count starts again')
			pantry.note('Rice', 'cellar', 4)
			expect(changes(false)).toEqual([['Rice', 2, 4]])
		})

		it('has no undo that takes later counts away', () => {
			pantry.noteOne(get('Rice'), 'cellar')
			pantry.note('Rice', 'cellar', 2)
			expect(pantry.message.value).toBeUndefined()
			pantry.noteOne(get('Rice'), 'cellar')
			pantry.forgetNotes('cellar')
			expect(pantry.message.value).toBeUndefined()
		})

		it('does not put something on the list twice', () => {
			addItem('a', 'rice')
			pantry.note('Rice', 'cellar', 0)
			pantry.finishStocktaking('cellar', false, true)
			expect(list()).toEqual(['rice'])
		})

		it('only lists what is missing everywhere, and only if that is wanted', () => {
			pantry.finishStocktaking('cellar', true, true)
			expect(pantry.total('Milk')).toBe(1)
			expect(list()).toEqual(['Rice'])
			pantry.undo()
			pantry.finishStocktaking('cellar', true, false)
			expect(list()).toEqual([])
		})

		it('counts packs from the scanner, also of something new', () => {
			pantry.noteOne(get('Rice'), 'cellar')
			pantry.noteOne(get('Rice'), 'cellar')
			expect(pantry.noted('Rice', 'cellar')).toBe(2)
			pantry.undo()
			expect(pantry.noted('Rice', 'cellar')).toBe(1)
			const { product, changes: before } = pantry.prepare('Beans', '40099996')
			pantry.noteOne(product, 'cellar', before)
			expect(changes(false)).toEqual([['Beans', 0, 1], ['Rice', 3, 1]])
			pantry.undo()
			expect(get('Beans')).toBeUndefined()
			expect(changes(false)).toEqual([['Rice', 3, 1]])
		})

		it('does not take packs for levels', () => {
			pantry.note('Rice', 'cellar', 1)
			pantry.setCounting(false)
			expect(pantry.noted('Rice', 'cellar')).toBeUndefined()
			pantry.note('Rice', 'cellar', 0)
			pantry.finishStocktaking('cellar', false, false)
			expect(pantry.amount('Rice', 'cellar')).toBe(0)
			pantry.undo()
			pantry.setCounting(true)
			expect(pantry.noted('Rice', 'cellar')).toBe(1)
		})
	})

	it('takes back only its own changes', () => {
		const other = usePantry(store)
		pantry.set(get('Rice'), 'kitchen', 50)
		pantry.take(get('Rice'), 'kitchen')
		other.set(get('Rice'), 'kitchen', 40)
		pantry.undo()
		expect(pantry.amount('Rice', 'kitchen')).toBe(40)

		const { product, changes } = pantry.prepare('Beans', '40099996')
		pantry.buy(product, 'kitchen', changes)
		other.set(get('Beans'), 'cellar', 7)
		pantry.undo()
		expect(pantry.total(get('Beans').id)).toBe(7)
	})

	it('can take back a removed product', () => {
		pantry.set(get('Rice'), 'kitchen', 2)
		pantry.remove(get('Rice'))
		expect(get('Rice')).toBeUndefined()
		pantry.undo()
		expect(pantry.total('Rice')).toBe(2)
	})

	it('shows a removed place while there is something in it', () => {
		store.change({ type: 'place', id: 'cellar', fields: { deleted: true } })
		expect(pantry.places.value).toHaveLength(2)
		store.change({ type: 'stock', id: 's', fields: { productId: 'Rice', placeId: 'cellar', count: 5, level: 2 } })
		expect(pantry.total('Rice')).toBe(5)
		pantry.set(get('Rice'), 'cellar', 0)
		expect(pantry.places.value).toHaveLength(2)
	})

	it('puts the trolley away', () => {
		addItem('a', 'Milk', true)
		addItem('b', 'milk', true)
		addItem('c', 'Flowers', true)
		addItem('d', 'Potatoes', true)
		addItem('e', 'Milk')
		const [milk, more, flowers, potatoes] = store.items.value
		pantry.unpack([
			{ item: milk!, placeId: 'kitchen', packs: 2 },
			{ item: more!, placeId: 'kitchen', packs: 1 },
			{ item: flowers!, placeId: '', packs: 1 },
			{ item: potatoes!, placeId: 'cellar', packs: 1 },
		])
		expect(pantry.amount('Milk', 'kitchen')).toBe(3)
		expect(pantry.findProduct('Flowers')).toBeUndefined()
		expect(pantry.total(get('Potatoes').id)).toBe(1)
		// Still needed
		expect(store.items.value.map(({ id }) => id)).toEqual(['e'])
		pantry.undo()
		expect(store.items.value).toHaveLength(5)
		expect(pantry.amount('Milk', 'kitchen')).toBe(0)
		expect(pantry.findProduct('Potatoes')).toBeUndefined()
	})
})

describe('barcodes', () => {
	it.each([
		['4062139009954', '4062139009954'],
		[' 4062139 009954 ', '4062139009954'],
		['40099996', '40099996'],
		// The same pack, with and without the zero
		['036000291452', '0036000291452'],
		['0036000291452', '0036000291452'],
		['4062139009955', ''],
		['406213900995', ''],
		['hello', ''],
		['', ''],
	])('reads "%s" as "%s"', (text, code) => {
		expect(readCode(text)).toBe(code)
	})

	it('counts a pack once while it is in the picture', () => {
		const codes: string[] = []
		const see = onlyNew((code) => codes.push(code))
		see('a', 0)
		see('a', 100)
		see(undefined, 200)
		see('a', 1000)
		expect(codes).toEqual(['a'])
		see('b', 1100)
		see(undefined, 2000)
		see('b', 2700)
		expect(codes).toEqual(['a', 'b', 'b'])
	})

	it('counts two packs in the picture once each', () => {
		const codes: string[] = []
		const see = onlyNew((code) => codes.push(code))
		for (let now = 0; now < 5000; now += 100) {
			see(now % 1000 < 500 ? 'a' : 'b', now)
		}
		expect(codes).toEqual(['a', 'b'])
	})
})
