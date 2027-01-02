/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Item } from '../../src/types.ts'

import { describe, expect, it, vi } from 'vitest'
import { splitAmount } from '../../src/amount.ts'
import { findCategory } from '../../src/categories.ts'
import sheet from '../../src/pictures.json' with { type: 'json' }
import { chosenPictures, findDishPicture, findPicture, NO_PICTURE, pictureStyle } from '../../src/pictures.ts'
import { DISH_WORDS, PICTURE_WORDS } from '../../src/pictureWords.ts'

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
		// As recipe pages write it
		['250 g Mehl (Type 405)', '250 g', 'Mehl (Type 405)'],
		['1 EL Olivenöl', '1 EL', 'Olivenöl'],
		['3 Zehe/n Knoblauch', '3 Zehe/n', 'Knoblauch'],
		['3 Zehe(n) Knoblauch', '3 Zehe(n)', 'Knoblauch'],
		['2 Knoblauchzehe(n)', '2', 'Knoblauchzehe(n)'],
		['etwas Salz', 'etwas', 'Salz'],
		['n. B. Pfeffer', 'n. B.', 'Pfeffer'],
		['0.5 Liter Milch', '0.5 Liter', 'Milch'],
		['1 Kilogramm Karotten, geschält', '1 Kilogramm', 'Karotten, geschält'],
		['1 Msp. Muskat', '1 Msp.', 'Muskat'],
		['1 Pck. Backpulver', '1 Pck.', 'Backpulver'],
		['2 TL, gestr. Zimt', '2 TL, gestr.', 'Zimt'],
		['2 gehäufte EL Kakao', '2 gehäufte EL', 'Kakao'],
		['1 kleine Dose Mais', '1 kleine Dose', 'Mais'],
		['1 große Zwiebel', '1', 'Große Zwiebel'],
		['1 - 2 TL Zucker', '1 - 2 TL', 'Zucker'],
		['2 bis 3 EL Essig', '2 bis 3 EL', 'Essig'],
		['ca. 200 ml Wasser', 'ca. 200 ml', 'Wasser'],
		['1 Dose (400 g) Bohnen', '1 Dose (400 g)', 'Bohnen'],
		['3 Stiele krause Minze', '3 Stiele', 'Krause Minze'],
		['eine Prise Salz', 'eine Prise', 'Salz'],
		['Eine Zitrone', '', 'Eine Zitrone'],
		['4 Stk Filets (à 160 g, ohne Haut)', '4 Stk', 'Filets (à 160 g, ohne Haut)'],
		['Salz und Pfeffer', '', 'Salz und Pfeffer'],
		['1/2 tsp salt', '1/2 tsp', 'Salt'],
		['1 1/2 tbsp sesame oil', '1 1/2 tbsp', 'Sesame oil'],
		['1 1⁄2 cups oats', '1 1⁄2 cups', 'Oats'],
		['2 large eggs, beaten', '2', 'Large eggs, beaten'],
		['100g plain flour', '100g', 'Plain flour'],
		['400g can kidney beans, drained', '400g can', 'Kidney beans, drained'],
		['2 x 400g cans lentils', '2 x 400g cans', 'Lentils'],
		['1 (14 oz) can coconut milk', '1 (14 oz) can', 'Coconut milk'],
		['1 (14-ounce) can corn', '1 (14-ounce) can', 'Corn'],
		['1 lb / 500g minced turkey', '1 lb / 500g', 'Minced turkey'],
		['800g / 28 oz can tomatoes', '800g / 28 oz can', 'Tomatoes'],
		['1/2 cup (125 ml) white wine', '1/2 cup (125 ml)', 'White wine'],
		['2 to 3 sprigs of rosemary', '2 to 3 sprigs', 'Rosemary'],
		['a pinch of nutmeg', 'a pinch', 'Nutmeg'],
		['3 cloves garlic, minced', '3 cloves', 'Garlic, minced'],
		['2 tablespoons butter', '2 tablespoons', 'Butter'],
		['2 garlic cloves', '2', 'Garlic cloves'],
		['salt, to taste', '', 'Salt, to taste'],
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
		// As recipe pages write it
		['Zwiebel(n)', 'produce'],
		['Knoblauchzehe(n)', 'produce'],
		['Mehl (Type 405)', 'pantry'],
		['Rotwein (oder Brühe)', 'drinks'],
		['Tomaten, geschälte (1 große Dose)', 'pantry'],
		['Hackfleisch, gemischtes', 'meat'],
		['Butterschmalz (oder neutrales Öl)', 'dairy'],
		['Schwarzer Pfeffer', 'pantry'],
		['Paprika edelsüß', 'pantry'],
		['Zitronensaft', 'produce'],
		['Large eggs, beaten', 'dairy'],
		['Garlic cloves, finely chopped', 'produce'],
		['Black pepper', 'pantry'],
		['Garlic powder', 'pantry'],
		['Red pepper, sliced', 'produce'],
		['Onion (brown or white)', 'produce'],
		['Salt and pepper', 'pantry'],
		['Lemon juice', 'produce'],
		['Frozen peas', 'frozen'],
		['Butternut squash', 'produce'],
	])('%s', (name, expected) => {
		expect(findCategory({ name, amount: '' }, [], categories)).toBe(expected)
	})

	it('puts pets and home under household in lists that do not have them', () => {
		const more = [...categories, { id: 'pets', name: 'pets', position: 9, deleted: false }]
		expect(findCategory({ name: 'Katzenfutter', amount: '' }, [], categories)).toBe('household')
		expect(findCategory({ name: 'Katzenfutter', amount: '' }, [], more)).toBe('pets')
		expect(findCategory({ name: 'Schrauben', amount: '' }, [], more)).toBe('household')
	})

	it.each([
		['Spülmaschinensalz', 'household'],
		['Babyöl', 'household'],
		['Zewa', 'household'],
		['Hipp Gläschen', 'pantry'],
		['Olivenöl', 'pantry'],
	])('knows baby and cleaning things: %s', (name, expected) => {
		expect(findCategory({ name, amount: '' }, [], categories)).toBe(expected)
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
		['Tomatenmark', 'tomato-paste'],
		['Apfelsaft', 'juice'],
		['Kokosmilch', 'coconut-milk'],
		['Hackfleisch', 'minced-meat'],
		['Eier', 'egg'],
		['Reis', 'rice'],
		['Eis', 'ice-cream'],
		['Kaffeebohnen', 'coffee-beans'],
		['Strawberries', 'strawberry'],
		['Zahnpasta', 'toothpaste'],
		['Katzenfutter', 'cat-face'],
		['Schrauben', 'nut-and-bolt'],
		['Schraubenzieher', 'screwdriver'],
		['Knoblauchzehe(n)', 'garlic'],
		['Black pepper', 'pepper-mill'],
		['Eggs, beaten with milk', 'egg'],
		['Rote Bete', 'root-vegetable'],
		['Grüne Äpfel', 'green-apple'],
		['Gewürzgurken', 'pickle'],
		['Reiswaffeln', 'rice-cracker'],
		['Austernpilze', 'mushroom'],
		['Handschuhe', 'gloves'],
		['Turkey', 'turkey'],
		['Alufolie', 'aluminium-foil'],
		['Gummihandschuhe', 'rubber-gloves'],
		['Rubber gloves', 'rubber-gloves'],
		['Mullbinden', 'adhesive-bandage'],
		['Thunfisch', 'canned-tuna'],
		['Shrimp cocktail', 'shrimp'],
		['Mundspülung', 'lotion-bottle'],
		['Lauch', 'leek'],
		['Knoblauch', 'garlic'],
		['Rote Zwiebeln', 'red-onion'],
		['Haselnüsse', 'hazelnut'],
		['Hazelnuts', 'hazelnut'],
		['Peanuts', 'peanut'],
		['Donuts', 'donut'],
		['Cashewnüsse', 'cashew'],
		['Granatäpfel', 'pomegranate'],
		['Kürbis', 'squash'],
		['Salz und Pfeffer', 'salt'],
		['Paprika', 'bell-pepper'],
		['Joghurt Vanille', 'yogurt'],
		['Feta cheese', 'feta'],
		['Baking soda', 'baking-powder'],
		['Chocolate chips', 'chocolate'],
		['Toilet roll', 'roll-of-paper'],
		['Zewa', 'paper-towels'],
		['Feuchte Tücher', 'wet-wipes'],
		['Hipp Brei', 'baby-porridge'],
		['Kartoffelbrei', undefined],
		['Spülmaschinen Tabs', 'dishwasher-tablet'],
		['Waschtabs', 'laundry-pods'],
		['Brausetabs', 'pill'],
		['Body wash', 'shampoo'],
		['Spülmaschinensalz', 'dishwasher-salt'],
		['Klarsichthülle', undefined],
	])('%s', (name, picture) => {
		expect(findPicture(name)).toBe(picture)
	})

	it.each([
		['Lasagne', 'lasagna'],
		['Pizza mit Salami', 'pizza'],
		['Spaghetti Bolognese', 'spaghetti'],
		['Kartoffelsuppe', 'soup'],
		['Chicken curry', 'curry'],
		['Curry', 'curry'],
		['Lachs', 'salmon'],
		['Gegrillter Thunfisch', 'tuna'],
		['Pizza Thunfisch', 'pizza'],
		['Egg and chips', 'fries'],
		['Nudeln mit Thunfisch', 'pasta'],
		['Pad Thai', 'pad-thai'],
		['Käsekuchen', 'cheesecake'],
		['Griechischer Salat', 'salad'],
		['Omas Geheimrezept', undefined],
	])('dish %s', (title, picture) => {
		expect(findDishPicture(title)).toBe(picture)
	})

	it('has a place in the file for every picture, in the same order', () => {
		expect(sheet.names).toEqual(Object.keys({ ...PICTURE_WORDS, ...DISH_WORDS }))
		expect(pictureStyle('apple')!.backgroundPosition).toBe('0% 0%')
		expect(pictureStyle('unknown')).toBeUndefined()
		expect(pictureStyle(NO_PICTURE)).toBeUndefined()
	})

	it.each([PICTURE_WORDS, DISH_WORDS])('has a name in both languages and no word twice', (list) => {
		const all: string[] = []
		for (const words of Object.values(list)) {
			const languages = words.split('|').map((part) => part.split(','))
			expect(languages.map((part) => part[0]!.length > 0)).toEqual([true, true])
			all.push(...new Set(languages.flat()))
		}
		expect(all.filter((word, index) => all.indexOf(word) !== index)).toEqual([])
	})

	it('uses a picture chosen by hand for every item with that name', () => {
		const chosen = chosenPictures([item({ name: 'Lauch', picture: 'broccoli' }), item({ name: 'Milch' })])
		expect([...chosen]).toEqual([['lauch', 'broccoli']])
	})
})
