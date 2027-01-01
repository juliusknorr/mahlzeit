/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Item } from '../../src/types.ts'

import { describe, expect, it, vi } from 'vitest'
import { splitAmount } from '../../src/amount.ts'
import { findCategory } from '../../src/categories.ts'
import sheet from '../../src/pictures.json' with { type: 'json' }
import { chosenPictures, findPicture, NO_PICTURE, pictureStyle } from '../../src/pictures.ts'
import { PICTURE_WORDS } from '../../src/pictureWords.ts'

// Needs a page of Nextcloud
vi.mock('@nextcloud/router', () => ({ imagePath: (app: string, file: string) => `/${app}/${file}` }))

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

const item = (fields: Partial<Item>): Item => ({ id: 'x', name: 'Hefe', amount: '', categoryId: 'bread', dishId: '', picture: '', done: false, createdAt: 1, deleted: true, ...fields })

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
		['Schraubenzieher', 'household'],
		['Teig', ''],
	])('%s', (name, expected) => {
		expect(findCategory({ name, amount: '' }, [], categories)).toBe(expected)
	})

	it('puts pets and home under household in lists that do not have them', () => {
		const more = [...categories, { id: 'pets', name: 'pets', position: 9, deleted: false }]
		expect(findCategory({ name: 'Katzenfutter', amount: '' }, [], categories)).toBe('household')
		expect(findCategory({ name: 'Katzenfutter', amount: '' }, [], more)).toBe('pets')
		expect(findCategory({ name: 'Schrauben', amount: '' }, [], more)).toBe('household')
	})

	it('puts tins next to tins', () => {
		expect(findCategory({ name: 'Tomaten', amount: '2 Dosen' }, [], categories)).toBe('pantry')
		expect(findCategory({ name: 'Cola', amount: '2 Dosen' }, [], categories)).toBe('drinks')
	})

	it('prefers what was chosen last, also from removed items', () => {
		expect(findCategory({ name: 'hefe', amount: '' }, [item({ createdAt: 2 }), item({ categoryId: 'pantry' })], categories)).toBe('bread')
	})

	it('ignores categories that are gone', () => {
		expect(findCategory({ name: 'Hefe', amount: '' }, [item({ categoryId: 'gone' })], categories)).toBe('dairy')
		expect(findCategory({ name: 'Milch', amount: '' }, [], [])).toBe('')
	})
})

describe('findPicture', () => {
	it.each([
		['Kartoffeln', 'potato'],
		['Süßkartoffeln', 'roasted-sweet-potato'],
		['Kirschtomaten', 'tomato'],
		['Tomatenmark', 'canned-food'],
		['Apfelsaft', 'juice'],
		['Kokosmilch', 'coconut'],
		['Hackfleisch', 'beef'],
		['Eier', 'egg'],
		['Reis', 'rice'],
		['Eis', 'ice-cream'],
		['Kaffeebohnen', 'coffee'],
		['Strawberries', 'strawberry'],
		['Zahnpasta', 'toothbrush'],
		['Katzenfutter', 'cat-face'],
		['Schrauben', 'nut-and-bolt'],
		['Schraubenzieher', 'screwdriver'],
		['Alufolie', undefined],
	])('%s', (name, picture) => {
		expect(findPicture(name)).toBe(picture)
	})

	it('has a place in the file for every picture, in the same order', () => {
		expect(sheet.names).toEqual(Object.keys(PICTURE_WORDS))
		expect(pictureStyle('apple')!.backgroundPosition).toBe('0% 0%')
		expect(pictureStyle('unknown')).toBeUndefined()
		expect(pictureStyle(NO_PICTURE)).toBeUndefined()
	})

	it('has a name in both languages and no word twice', () => {
		const all: string[] = []
		for (const words of Object.values(PICTURE_WORDS)) {
			const languages = words.split('|').map((list) => list.split(','))
			expect(languages.map((list) => list[0]!.length > 0)).toEqual([true, true])
			all.push(...new Set(languages.flat()))
		}
		expect(all.filter((word, index) => all.indexOf(word) !== index)).toEqual([])
	})

	it('uses a picture chosen by hand for every item with that name', () => {
		const chosen = chosenPictures([item({ name: 'Lauch', picture: 'broccoli' }), item({ name: 'Milch' })])
		expect([...chosen]).toEqual([['lauch', 'broccoli']])
	})
})
