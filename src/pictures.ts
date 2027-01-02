/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Item } from './types.ts'

import { getLanguage } from '@nextcloud/l10n'
import { imagePath } from '@nextcloud/router'
import sheet from './pictures.json' with { type: 'json' }
import { DISH_WORDS, PICTURE_WORDS } from './pictureWords.ts'
import { findWord, toWordList } from './words.ts'

/** Chosen on purpose: no picture, only the icon of the category */
export const NO_PICTURE = 'none'

const POSITIONS = new Map(sheet.names.map((name, index) => [name, index]))
const toList = (words: Record<string, string>) => toWordList(Object.fromEntries(Object.entries(words).map(([name, list]) => [name, list.replace('|', ',')])))
const LIST = toList(PICTURE_WORDS)
const DISH_LIST = toList(DISH_WORDS)

/** All pictures are in one file, the hash makes browsers fetch a new version */
export function pictureSheet(): string {
	return `${imagePath('mahlzeit', 'pictures.webp')}?v=${sheet.hash}`
}

/** @param name item name */
export function findPicture(name: string): string | undefined {
	return findWord(name, LIST)
}

/** @param title title of a dish */
export function findDishPicture(title: string): string | undefined {
	return findWord(title, DISH_LIST) ?? findPicture(title)
}

/**
 * Pictures that were chosen by hand. They count for every item with the same name.
 *
 * @param items all known items, also removed ones
 */
export function chosenPictures(items: Item[]): Map<string, string> {
	return new Map(items.filter(({ picture }) => picture).map(({ name, picture }) => [name.toLowerCase(), picture]))
}

/**
 * Where a picture is in the file, as CSS
 *
 * @param picture name of the picture
 */
export function pictureStyle(picture: string): Record<string, string> | undefined {
	const index = POSITIONS.get(picture)
	if (index === undefined) {
		return undefined
	}
	const { columns, rows } = sheet
	return {
		backgroundImage: `url("${pictureSheet()}")`,
		backgroundSize: `${columns * 100}% ${rows * 100}%`,
		backgroundPosition: `${(index % columns) / (columns - 1) * 100}% ${Math.floor(index / columns) / (rows - 1) * 100}%`,
	}
}

/** Everything there is to choose from, with its name in the language of the account */
export function allPictures(): { picture: string, label: string, words: string }[] {
	const german = getLanguage().startsWith('de')
	return Object.entries(PICTURE_WORDS).map(([picture, words]) => {
		const label = words.split('|')[german ? 0 : 1]!.split(',')[0]!
		return { picture, label: label.charAt(0).toUpperCase() + label.slice(1), words }
	})
}
