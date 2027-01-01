/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export type WordList = { value: string, word: string }[]

const ENDING = /^(?:n|en|e|er|s|es)?(?![\p{L}])/u

/** @param words comma separated words for every value */
export function toWordList(words: Record<string, string>): WordList {
	return Object.entries(words).flatMap(([value, list]) => list.split(',').map((word) => ({ value, word })))
}

// "Eggs, beaten" and "Flour (or starch)": what it is comes first, the rest is how to prepare or replace it
const NOTES = /\(.*|,.*/u

/**
 * Finds the word a name ends with: "Apfelsaft" is a juice and "Tomatenmark" is not a tomato.
 * In both languages the last word says what it is.
 *
 * @param name item name
 * @param list words to look for
 */
export function findWord(name: string, list: WordList): string | undefined {
	const text = name.toLowerCase()
	return findLast(text.replace(NOTES, ''), list) ?? findLast(text, list)
}

function findLast(text: string, list: WordList): string | undefined {
	let best: { value: string, end: number, length: number } | undefined
	for (const { value, word } of list) {
		for (let start = text.indexOf(word); start !== -1; start = text.indexOf(word, start + 1)) {
			const end = start + word.length
			const startsWord = start === 0 || !/[\p{L}]/u.test(text[start - 1]!)
			// Short words hide in others ("ei" in "Fleisch", "tea" in "steak"), long ones may be the end of a compound
			if (!ENDING.test(text.slice(end)) || (!startsWord && word.length < 4)) {
				continue
			}
			if (!best || end > best.end || (end === best.end && word.length > best.length)) {
				best = { value, end, length: word.length }
			}
		}
	}
	return best?.value
}
