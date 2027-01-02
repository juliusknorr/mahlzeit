/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const UNITS = [
	// Metric, also without a space: "500g"
	'kg',
	'kilogramm',
	'g',
	'gramm',
	'grams?',
	'mg',
	'l',
	'lit(?:er|res?|ers)',
	'ml',
	'cl',
	'dl',
	'cm',
	// German
	'el',
	'tl',
	'esslöffel',
	'teelöffel',
	'msp',
	'messerspitzen?',
	'stk',
	'stücke?',
	'pck',
	'pkg',
	'packung(?:en)?',
	'päckchen',
	'dosen?',
	'glas',
	'gläser',
	'flaschen?',
	'bund',
	'stangen?',
	'zweige?',
	'stiele?',
	'blatt',
	'blätter',
	'knollen?',
	'kugeln?',
	'tassen?',
	'schalen?',
	'handvoll',
	'schuss',
	'spritzer',
	'becher',
	'beutel',
	'tüten?',
	'tafeln?',
	'prisen?',
	'zehen?',
	'scheiben?',
	'köpfe',
	'kopf',
	'kästen',
	'kasten',
	'netz',
	'rollen?',
	'würfel',
	'tuben?',
	// English
	'tbsps?',
	'tsps?',
	'tablespoons?',
	'teaspoons?',
	'cups?',
	'oz',
	'ounces?',
	'pounds?',
	'pints?',
	'sticks?',
	'sprigs?',
	'stalks?',
	'heads?',
	'handfuls?',
	'pinch(?:es)?',
	'dash(?:es)?',
	'lbs?',
	'tins?',
	'cans?',
	'jars?',
	'packs?',
	'packets?',
	'bottles?',
	'bags?',
	'bunch(?:es)?',
	'pieces?',
	'slices?',
	'cloves?',
	'boxe?s?',
	'rolls?',
].join('|')
// Recipe pages write "Zehe(n)", "Zehe/n", "Pck." and "2 TL, gestr. Backpulver"
const LEVEL = '(?:gestr(?:\\.|ichene?[rn]?)|geh(?:\\.|äufte?[rn]?)|heaped|level)'
const SIZE = '(?:kleine?[rns]?|große?[rns]?|small|large)'
export const UNIT = `(?:(?:${LEVEL}|${SIZE})\\s+)?(?:${UNITS})(?:\\.|\\(\\p{L}{1,2}\\)|/\\p{L}{1,2})?(?:,?\\s${LEVEL})?(?=[\\s)])`
export const NUMBER = '(?:\\d+(?:[.,/⁄]\\d+)*(?:\\s+\\d+[/⁄]\\d+(?!\\d)|\\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])'
export const RANGE = `${NUMBER}(?:\\s*(?:[-–]|bis\\s|to\\s)\\s*${NUMBER})?`
export const MEASURE = `${RANGE}[\\s-]*${UNIT}`
const AMOUNT = new RegExp('^('
	+ '(?:(?:ca\\.?|circa|etwa|about)\\s+)?'
	// "500 g", "2 x 400 g"
	+ `${RANGE}(?:\\s?x(?=\\s)(?:\\s+${MEASURE})?|\\s*${UNIT})?`
	// The same once more: "1 (14 oz) can", "1 lb / 500 g", "800 g / 28 oz can"
	+ `(?:\\s*\\((?:à\\s+|ca\\.\\s+)?${MEASURE}\\)|\\s*/\\s*${MEASURE})?(?:\\s+${UNIT})?`
	+ `|(?:eine?|an?)\\s+${UNIT}`
	+ '|etwas|einige|ein paar|ein wenig|some|a few|n\\.\\s?B\\.|nach Belieben'
	+ ')\\s+(?:of\\s+)?(\\S.*)$', 'iu')

/**
 * "500 g flour" becomes name and amount. The amount stays text. Only src/servings.ts calculates
 * with it, where it is sure what the number means.
 *
 * @param text one line as typed
 */
export function splitAmount(text: string): { name: string, amount: string } {
	const line = text.trim().replace(/\s+/g, ' ')
	const match = AMOUNT.exec(line)
	const name = match ? match[2]! : line
	return { name: name.charAt(0).toUpperCase() + name.slice(1), amount: match ? match[1]! : '' }
}
