/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest'
import { splitAmount } from '../../src/amount.ts'
import { readScaling, readServings, scaleIngredients, writeScaling } from '../../src/servings.ts'

const scale = (line: string, from: number, to: number, language = 'de') => scaleIngredients(line, from, to, [], language)[0]!

describe('scaleIngredients', () => {
	// The last column is the calculated amount, shown when the kitchen amount is clearly different
	it.each<[string, number, number, string, string?]>([
		// g and ml
		['500 g Hackfleisch, gemischtes', 4, 2, '250 g Hackfleisch, gemischtes'],
		['500g mehl', 4, 3, '375g mehl'],
		['1000 g Kartoffeln', 3, 1, '335 g Kartoffeln'],
		['1000 g Kartoffeln', 3, 4, '1330 g Kartoffeln'],
		['250 ml Sahne', 4, 3, '190 ml Sahne'],
		['7 g Trockenhefe', 4, 2, '3,5 g Trockenhefe'],
		['0.5 g saffron', 4, 2, '0.25 g saffron'],
		['ca. 200 ml Wasser', 4, 6, 'ca. 300 ml Wasser'],
		['250 g Mehl (Type 405)', 4, 2, '125 g Mehl (Type 405)'],
		['1 g Safran', 99, 1, '0,05 g Safran', '0,01'],
		// Thousands and decimals
		['1.000 g Kartoffeln', 4, 2, '500 g Kartoffeln'],
		['1.000 g Kartoffeln', 4, 6, '1.500 g Kartoffeln'],
		['800 g Kartoffeln', 4, 8, '1600 g Kartoffeln'],
		['1,000 g potatoes', 4, 8, '2,000 g potatoes'],
		['1.500 ml Brühe', 4, 2, '750 ml Brühe'],
		['1.5 kg potatoes', 4, 2, '0.75 kg potatoes'],
		['1,5 kg Kartoffeln', 4, 6, '2,25 kg Kartoffeln'],
		['0.125 l milk', 4, 8, '0.25 l milk'],
		['1 kg Kartoffeln', 3, 1, '0,335 kg Kartoffeln'],
		['1 l Milch', 4, 2, '0,5 l Milch'],
		['1/8 l Milch', 4, 8, '1/4 l Milch'],
		['½ l Brühe', 4, 3, '3/8 l Brühe'],
		['1/8 l Milch', 4, 2, '0,065 l Milch'],
		['1 dl Rahm', 4, 2, '0,5 dl Rahm'],
		// Spoons
		['1 EL Öl', 4, 2, '½ EL Öl'],
		['3 EL Olivenöl', 4, 2, '1 ½ EL Olivenöl'],
		['3 EL Olivenöl', 4, 3, '2 ½ EL Olivenöl', '2 ¼'],
		['1 ½ TL Salz', 4, 2, '¾ TL Salz'],
		['1½ TL Salz', 3, 5, '2½ TL Salz'],
		['1/2 tsp salt', 4, 2, '1/4 tsp salt'],
		['1 1/2 tbsp sesame oil', 4, 8, '3 tbsp sesame oil'],
		['3 tbsp sesame oil', 4, 2, '1 ½ tbsp sesame oil'],
		['1 1⁄2 tsp cumin', 4, 2, '3⁄4 tsp cumin'],
		['0,5 TL Kurkuma', 4, 2, '0,25 TL Kurkuma'],
		['¼ TL Muskat', 4, 2, '⅛ TL Muskat'],
		['2 TL, gestr. Zimt', 4, 2, '1 TL, gestr. Zimt'],
		['2 bis 3 EL Essig', 4, 2, '1 bis 1 ½ EL Essig'],
		// Cups, pounds and ounces
		['1 cup sugar', 3, 1, '⅓ cup sugar'],
		['1/3 cup sugar', 4, 8, '2/3 cup sugar'],
		['3/4 cup flour', 4, 2, '1/3 cup flour', '3/8'],
		['2 1/2 cups flour', 4, 2, '1 1/4 cups flour'],
		['0.5 cups oats', 3, 2, '0.25 cups oats', '0.33'],
		['8 oz cream cheese', 4, 3, '6 oz cream cheese'],
		['1 Pfund Hackfleisch', 4, 2, '½ Pfund Hackfleisch'],
		// Whole pieces
		['3 Eier', 4, 2, '2 Eier', '1 ½'],
		['3 Ei(er) (Größe M)', 4, 1, '1 Ei(er) (Größe M)', '¾'],
		['2 large eggs, beaten', 4, 2, '1 large eggs, beaten'],
		['13 Eier', 5, 4, '10 Eier', '10,4'],
		['2 egg yolks', 4, 5, '3 egg yolks', '2 ½'],
		['3 cloves garlic, minced', 4, 2, '2 cloves garlic, minced', '1 ½'],
		['1 Knoblauchzehe(n)', 4, 2, '1 Knoblauchzehe(n)', '½'],
		['6 Lorbeerblätter', 4, 3, '5 Lorbeerblätter', '4 ½'],
		['1 Dose Mais', 4, 2, '1 Dose Mais', '½'],
		['½ Dose Mais', 4, 2, '¼ Dose Mais'],
		['2 tins tomatoes', 4, 2, '1 tins tomatoes'],
		// Can be cut
		['1 große Zwiebel', 4, 2, '½ große Zwiebel'],
		['1 Zwiebel(n)', 4, 3, '1 Zwiebel(n)', '¾'],
		['5 Möhren', 4, 2, '2 ½ Möhren'],
		['7 Möhren', 4, 2, '4 Möhren', '3 ½'],
		['2-3 Möhren', 4, 8, '4-6 Möhren'],
		['2 - 3 Möhren', 4, 6, '3 - 5 Möhren', '3-4 ½'],
		['1 Bund Petersilie', 4, 2, '½ Bund Petersilie'],
		['1 Pck. Backpulver', 4, 3, '¾ Pck. Backpulver'],
		['1 stick butter', 4, 2, '½ stick butter'],
		// A pinch is a pinch
		['1 Prise Zucker', 4, 2, '1 Prise Zucker'],
		['1-2 Prisen Zucker', 4, 2, '1 Prisen Zucker'],
		// Packed and given twice
		['2 x 400 g Tomaten', 4, 2, '1 x 400 g Tomaten'],
		['2 x 400g cans lentils', 4, 6, '3 x 400g cans lentils'],
		['2x Brot', 4, 8, '4x Brot'],
		['1 Dose (400 g) Bohnen', 4, 8, '2 Dose (400 g) Bohnen'],
		['2 Dosen (à 400 g) Bohnen', 4, 2, '1 Dosen (à 400 g) Bohnen'],
		['1 (14 oz) can coconut milk', 4, 2, '1 (14 oz) can coconut milk', '½'],
		['4 Filets (à 150 g)', 4, 2, '2 Filets (à 150 g)'],
		['1/2 cup (125 ml) white wine', 4, 2, '1/4 cup (65 ml) white wine'],
		['1 lb / 500g minced turkey', 4, 2, '½ lb / 250g minced turkey'],
	])('%s from %i to %i', (line, from, to, text, exact) => {
		const result = scale(line, from, to)
		expect(result.text).toBe(text)
		expect(result.exact).toBe(exact)
		expect(result.unsure).toBe(false)
		// The item on the list is found by its name
		expect(splitAmount(text).name).toBe(splitAmount(line).name)
	})

	it.each([
		// 1.5 kg or a typing mistake
		['1.500 kg Mehl', true],
		['1.000 Mandeln', true],
		['1.234,5 g Mehl', true],
		// One and a half
		['1-1/2 cups water', true],
		// Three to four
		['3/4 Möhren', true],
		['5/2 Zwiebeln', true],
		['0 Eier', true],
		['4711 Seife', true],
		['1 28-ounce can tomatoes', true],
		['400g can kidney beans, drained', true],
		['800g / 28 oz can tomatoes', true],
		// Together or each
		['2 Dosen (400 g) Bohnen', true],
		['Saft von 2 Zitronen', true],
		['- 500 g Mehl', true],
		['eine Dose Mais', true],
		['half an onion', true],
		['eine Prise Salz', false],
		['a pinch of salt', false],
		['etwas Öl', false],
		['ein paar Blätter Basilikum', false],
		['a few sprigs of thyme', false],
		['n. B. Chili', false],
		['Salz und Pfeffer', false],
		['salt, to taste', false],
		['Für den Teig:', false],
		['Mehl Type 405', false],
		['', false],
		['  ', false],
	])('leaves "%s" as it is, to check: %s', (line, unsure) => {
		expect(scale(line, 4, 2)).toEqual({ text: line, original: line, from: 4, unsure })
	})

	it('says when there are more numbers in a line', () => {
		expect(scale('2 EL Öl + 1 EL für die Form', 4, 2)).toMatchObject({ text: '1 EL Öl + 1 EL für die Form', unsure: true })
		expect(scale('2 Zwiebeln (ca. 200 g)', 4, 2)).toMatchObject({ text: '1 Zwiebeln (ca. 200 g)', unsure: true })
		expect(scale('200 g Joghurt (3,5 % Fett)', 4, 2)).toMatchObject({ text: '100 g Joghurt (3,5 % Fett)', unsure: false })
	})

	it('never makes zero or less than nothing of anything', () => {
		for (const unit of ['g', 'kg', 'ml', 'l', 'EL', 'cups', 'Dosen', 'Bund', 'Prisen', '']) {
			for (const number of ['1', '0,5', '1/2', '¼']) {
				for (const to of [1, 2, 3, 50]) {
					const line = `${number} ${unit} Dings`.replace('  ', ' ')
					const { text } = scale(line, 99, to)
					expect(splitAmount(text).amount, `${line}: ${text}`).toMatch(/[1-9½¼¾⅓⅔⅛]/)
				}
			}
		}
	})

	it('writes decimals like the rest of the text, else like the language', () => {
		const texts = (text: string, language: string) => scaleIngredients(text, 4, 2, [], language).map((line) => line.text)
		expect(texts('1 l milk\n1.5 kg potatoes', 'de')).toEqual(['0.5 l milk', '0.75 kg potatoes'])
		expect(texts('1 l Milch\n1.000 g Mehl', 'en')).toEqual(['0,5 l Milch', '500 g Mehl'])
		expect(texts('1 l milk', 'de-DE')).toEqual(['0,5 l milk'])
		expect(texts('1 tsp salt\n1/2 cup sugar', 'en')).toEqual(['1/2 tsp salt', '1/4 cup sugar'])
	})
})

describe('several steps', () => {
	const TEXT = '  500 g  Hackfleisch\n\n3 Eier\n1 ½ TL Salz\n1/3 cup sugar\n333 g Reis\nSaft von 2 Zitronen\n2-3 Möhren\n1.000 ml Brühe\n'
	const join = (lines: { text: string }[]) => lines.map(({ text }) => text).join('\n')

	it('gives the old text on the way back', () => {
		let lines = scaleIngredients(TEXT, 4, 3, [], 'de')
		expect(join(lines)).not.toBe(TEXT)
		lines = scaleIngredients(join(lines), 3, 4, lines, 'de')
		expect(join(lines)).toBe(TEXT)
		let servings = 4
		for (const to of [3, 2, 1, 7, 99, 5, 4]) {
			lines = scaleIngredients(join(lines), servings, to, lines, 'de')
			servings = to
			// Rounding does not add up
			expect(join(lines)).toBe(join(scaleIngredients(TEXT, 4, to, [], 'de')))
		}
		expect(join(lines)).toBe(TEXT)
	})

	it('starts anew from a line changed by hand', () => {
		const half = scaleIngredients('500 g Mehl\n3 Eier\n1 Zwiebel', 4, 2, [], 'de')
		expect(join(half)).toBe('250 g Mehl\n2 Eier\n½ Zwiebel')
		// One changed, one removed, one new, another order
		const back = scaleIngredients('2 Eier\n300 g Mehl\n100 g Käse', 2, 4, half, 'de')
		expect(join(back)).toBe('3 Eier\n600 g Mehl\n200 g Käse')
		expect(join(scaleIngredients(join(back), 4, 2, back, 'de'))).toBe('2 Eier\n300 g Mehl\n100 g Käse')
	})

	it('tells lines apart that look the same after rounding', () => {
		const half = scaleIngredients('3 Eier\n4 Eier', 4, 2, [], 'de')
		expect(join(half)).toBe('2 Eier\n2 Eier')
		expect(join(scaleIngredients(join(half), 2, 4, half, 'de'))).toBe('3 Eier\n4 Eier')
		// Nobody knows which one was removed
		expect(join(scaleIngredients('2 Eier', 2, 4, half, 'de'))).toBe('4 Eier')
	})
})

describe('saved originals', () => {
	const text = '500 g Mehl\n3 Eier'
	const join = (lines: { text: string }[]) => lines.map((line) => line.text).join('\n')

	it('lead back to the old text later', () => {
		const half = scaleIngredients(text, 4, 2, [], 'de')
		const saved = writeScaling(half, join(half), 2)
		expect(join(half)).toBe('250 g Mehl\n2 Eier')
		expect(join(scaleIngredients(join(half), 2, 4, [], 'de'))).toBe('500 g Mehl\n4 Eier')
		expect(join(scaleIngredients(join(half), 2, 4, readScaling(saved), 'de'))).toBe(text)
	})

	it('do not count for lines changed by hand', () => {
		const half = scaleIngredients(text, 4, 2, [], 'de')
		const saved = writeScaling(half, '250 g Mehl\n1 Ei', 2)
		expect(readScaling(saved)).toEqual([{ text: '250 g Mehl', original: '500 g Mehl', from: 4 }])
	})

	it('are empty if the text is the original, or too long', () => {
		expect(writeScaling(scaleIngredients(text, 4, 4, [], 'de'), text, 4)).toBe('')
		const long = 'x'.repeat(4000)
		const line = { text: long, original: '"'.repeat(4000), from: 4 }
		expect(writeScaling([line], long, 2)).toBe('')
	})

	it.each([undefined, '', '{', 'null', '{"a":1}', '[1,null]', '[["a","b",0]]', '[["a","b","4"]]', '[["a",1,4]]'])('ignore %s', (saved) => {
		expect(readScaling(saved)).toEqual([])
	})
})

describe('readServings', () => {
	it.each([
		['4', 4],
		['4 Portionen', 4],
		['4 Portion(en)', 4],
		['Für 4 Personen', 4],
		['serves 4-6', 4],
		['Serves 10 to 12 people', 10],
		['4–6 Personen', 4],
		['Servings: 8', 8],
		['1 loaf (12 servings)', 12],
		['Makes 24, serves 12', 12],
		['1 Blech', 0],
		['12 muffins', 0],
		['2 loaves serving 8', 0],
		['1.5 servings', 0],
		['1 1/2 servings', 0],
		['120 servings', 0],
		['0', 0],
		['', 0],
	])('%s', (text, servings) => {
		expect(readServings(text)).toBe(servings)
	})
})
