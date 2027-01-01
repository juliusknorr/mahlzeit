/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Item } from '../../src/types.ts'

import { describe, expect, it } from 'vitest'
import { splitAmount } from '../../src/amount.ts'
import { findCategory } from '../../src/categories.ts'
import { itemEmoji } from '../../src/icons.ts'

describe('splitAmount', () => {
	it.each([
		['500 g Mehl', '500 g', 'Mehl'],
		['500g mehl', '500g', 'Mehl'],
		['1.000 g Mehl', '1.000 g', 'Mehl'],
		['2 Eier', '2', 'Eier'],
		['1,5 l Milch', '1,5 l', 'Milch'],
		['3-4 Möhren', '3-4', 'Möhren'],
		['1 ½ TL Salz', '1 ½ TL', 'Salz'],
		['½ Gurke', '½', 'Gurke'],
		['2 Dosen Tomaten', '2 Dosen', 'Tomaten'],
		['2x Brot', '2x', 'Brot'],
		['1 Glas Gurken', '1 Glas', 'Gurken'],
		['2 Glasnudeln', '2', 'Glasnudeln'],
		['1 bunch of parsley', '1 bunch', 'Parsley'],
		['2 tins tomatoes', '2 tins', 'Tomatoes'],
		['Milch', '', 'Milch'],
		['  salz,   pfeffer ', '', 'Salz, pfeffer'],
		['7', '', '7'],
		['4711 Seife', '4711', 'Seife'],
		['Cola 1 l', '', 'Cola 1 l'],
	])('%s', (text, amount, name) => {
		expect(splitAmount(text)).toEqual({ amount, name })
	})
})

const categories: Category[] = ['produce', 'bread', 'meat', 'dairy', 'pantry', 'frozen', 'drinks', 'household']
	.map((id, position) => ({ id, name: id, position, deleted: false }))

describe('findCategory', () => {
	it.each([
		['Tomaten', 'produce'],
		['Tomatenmark', 'pantry'],
		['Apfelsaft', 'drinks'],
		['Äpfel', 'produce'],
		['Kirschtomaten', 'produce'],
		['Milch', 'dairy'],
		['Kokosmilch', 'pantry'],
		['Milchreis', 'pantry'],
		['Eier', 'dairy'],
		['Ei', 'dairy'],
		['Reis', 'pantry'],
		['Eis', 'frozen'],
		['Eisbergsalat', 'produce'],
		['Hähnchenbrust', 'meat'],
		['Hackfleisch', 'meat'],
		['Weißbrot', 'bread'],
		['TK Erbsen', 'frozen'],
		['Klopapier', 'household'],
		['Zahnpasta', 'household'],
		['Kartoffelchips', 'pantry'],
		['Rotwein', 'drinks'],
		['Olivenöl', 'pantry'],
		['Bohnen', 'produce'],
		['Kaffeebohnen', 'drinks'],
		['Zwiebeln', 'produce'],
		['Mineralwasser', 'drinks'],
		['Minced meat', 'meat'],
		['Coconut milk', 'pantry'],
		['Ice cream', 'frozen'],
		['Cheese', 'dairy'],
		['Steak', 'meat'],
		['Toothpaste', 'household'],
		['Schraubenzieher', ''],
		['Teig', ''],
	])('%s', (name, expected) => {
		expect(findCategory({ name, amount: '' }, [], categories)).toBe(expected)
	})

	it('puts tins next to tins', () => {
		expect(findCategory({ name: 'Tomaten', amount: '2 Dosen' }, [], categories)).toBe('pantry')
		expect(findCategory({ name: 'Cola', amount: '2 Dosen' }, [], categories)).toBe('drinks')
	})

	const item = (fields: Partial<Item>): Item => ({ id: 'x', name: 'Hefe', amount: '', categoryId: 'bread', dishId: '', done: false, createdAt: 1, deleted: true, ...fields })

	it('prefers what was chosen last, also from removed items', () => {
		expect(findCategory({ name: 'hefe', amount: '' }, [item({ createdAt: 2 }), item({ categoryId: 'pantry' })], categories)).toBe('bread')
	})

	it('ignores categories that are gone', () => {
		expect(findCategory({ name: 'Hefe', amount: '' }, [item({ categoryId: 'gone' })], categories)).toBe('dairy')
		expect(findCategory({ name: 'Milch', amount: '' }, [], [])).toBe('')
	})
})

describe('itemEmoji', () => {
	it.each([
		['Kartoffeln', '🥔'],
		['Kirschtomaten', '🍅'],
		['Apfelsaft', '🧃'],
		['Kokosmilch', '🥥'],
		['Hackfleisch', '🥩'],
		['Eier', '🥚'],
		['Reis', '🍚'],
		['Eis', '🍨'],
		['Kaffeebohnen', '☕'],
		['Zahnpasta', '🪥'],
		['Strawberries', '🍓'],
		['Schrauben', undefined],
	])('%s', (name, emoji) => {
		expect(itemEmoji(name)).toBe(emoji)
	})
})
