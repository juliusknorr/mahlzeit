/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const UNITS = [
	// Metric, also without a space: "500g"
	'kg',
	'g',
	'mg',
	'l',
	'ml',
	'cl',
	'dl',
	// German
	'el',
	'tl',
	'stk\\.?',
	'stück',
	'pck\\.?',
	'pkg\\.?',
	'packung(?:en)?',
	'päckchen',
	'dosen?',
	'glas',
	'gläser',
	'flaschen?',
	'bund',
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
	'tbsp',
	'tsp',
	'cups?',
	'oz',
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
const NUMBER = '(?:\\d+(?:[.,/]\\d+)*\\s*[½¼¾]?|[½¼¾])'
const AMOUNT = new RegExp(`^(${NUMBER}(?:\\s*[-–]\\s*${NUMBER})?(?:\\s*(?:${UNITS})(?=\\s)|\\s?x(?=\\s))?)\\s+(?:of\\s+)?(\\S.*)$`, 'iu')

/**
 * "500 g flour" becomes name and amount. The amount stays text, nothing is ever calculated with it.
 *
 * @param text one line as typed
 */
export function splitAmount(text: string): { name: string, amount: string } {
	const line = text.trim().replace(/\s+/g, ' ')
	const match = AMOUNT.exec(line)
	const name = match ? match[2]! : line
	return { name: name.charAt(0).toUpperCase() + name.slice(1), amount: match ? match[1]! : '' }
}
