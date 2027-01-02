/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Dish, Item } from './types.ts'

import { deriveId } from './id.ts'
import { addDays } from './week.ts'

const HALF_LIFE = 60 * 24 * 60 * 60 * 1000
const MAX_SUGGESTIONS = 5
const MAX_FREQUENT = 8
/** Days before a dish is an idea again */
const PAUSE = 14

/** Something that was used before. Names are the same without regard to upper and lower case. */
export interface Known<T> {
	/** Name in lower case */
	key: string
	count: number
	/** The newest use, its spelling is shown */
	latest: T
}

/**
 * Every name once, the most often and most recently used first
 *
 * @param uses everything that was used, in any order
 * @param name what it is called
 * @param time when it was used, in milliseconds
 */
export function collect<T>(uses: T[], name: (use: T) => string, time: (use: T) => number): Known<T>[] {
	const newest = uses.reduce((max, use) => Math.max(max, time(use)), 0)
	const known = new Map<string, Known<T> & { score: number }>()
	for (const use of uses) {
		const key = name(use).toLowerCase()
		// A use counts half after two months, so old habits fade
		const score = 2 ** ((time(use) - newest) / HALF_LIFE)
		const entry = known.get(key)
		if (!entry) {
			known.set(key, { key, count: 1, latest: use, score })
			continue
		}
		entry.count++
		entry.score += score
		if (time(use) > time(entry.latest)) {
			entry.latest = use
		}
	}
	return [...known.values()].sort((a, b) => b.score - a.score)
}

/**
 * What was bought or is on the list. Removed without being ticked was a mistake or not needed.
 *
 * @param items all known items, also removed ones
 */
export function itemHistory(items: Item[]): Known<Item>[] {
	return collect(items.filter(({ done, deleted }) => done || !deleted), ({ name }) => name, ({ createdAt }) => createdAt)
}

/**
 * Dishes planned before, also past and removed ones. Leftovers have no title and ingredients of their own.
 *
 * @param dishes all known dishes
 * @param except id of the dish that is being edited
 */
export function dishHistory(dishes: Dish[], except: string): Known<Dish>[] {
	return collect(
		dishes.filter(({ id, title, leftoversOf }) => id !== except && title !== '' && leftoversOf === ''),
		({ title }) => title,
		// Planned twice on one day: the one that was not removed
		({ day, deleted }) => Date.parse(day) + (deleted ? 0 : 1),
	)
}

/**
 * Dishes the household has not had for a while, for somebody without an idea. The best first, and the same on every device.
 *
 * A dish was eaten when its day is over and it is still in the plan: past days are not shown, so a removed
 * dish was removed before. Whatever is planned from today on, or was eaten less than two weeks before the
 * chosen day, is no idea. Neither is a dish whose leftovers are planned then.
 *
 * @param all all known dishes by id, also removed ones
 * @param day the day that needs a dish
 * @param today the current day
 */
export function findIdeas(all: Record<string, Dish>, day: string, today: string): Known<Dish>[] {
	const planned = Object.values(all).filter(({ deleted }) => !deleted)
	const pause = addDays(day, -PAUSE)
	const recent = new Set(planned.filter((dish) => dish.day >= today || dish.day > pause)
		.map(({ title, leftoversOf }) => (all[leftoversOf]?.title ?? title).toLowerCase()))
	const eaten = planned.filter(({ title, leftoversOf }) => title !== '' && leftoversOf === '')
	return collect(eaten, ({ title }) => title, (dish) => Date.parse(dish.day))
		.filter(({ key }) => !recent.has(key))
		// A draw with one ticket for each time it was eaten. Day and name decide, so a change to one dish does not mix up the others.
		.map((known) => ({ known, place: -Math.log((parseInt(deriveId(`${day}\n${known.key}`).slice(0, 8), 16) + 1) / 2 ** 32) / known.count }))
		.sort((a, b) => a.place - b.place)
		.map(({ known }) => known)
}

/**
 * As many as fit, starts again at the end. Always the same number, so the list keeps its height.
 *
 * @param ideas best first
 * @param first number of the first one to show
 */
export function pickIdeas<T>(ideas: T[], first: number): T[] {
	return ideas.length <= MAX_SUGGESTIONS
		? ideas
		: Array.from({ length: MAX_SUGGESTIONS }, (_, index) => ideas[(first + index) % ideas.length]!)
}

/** @param items all known items */
export function openKeys(items: Item[]): Set<string> {
	return new Set(items.filter(({ done, deleted }) => !done && !deleted).map(({ name }) => name.toLowerCase()))
}

/**
 * Names that start with the text, then names with a later word that does
 *
 * @param history best first
 * @param text what was typed so far
 */
export function findMatches<T>(history: Known<T>[], text: string): Known<T>[] {
	const query = text.trim().toLowerCase()
	if (query === '') {
		return []
	}
	const inside = (key: string) => {
		let start = key.indexOf(query, 1)
		while (start !== -1 && /[\p{L}\p{N}]/u.test(key[start - 1]!)) {
			start = key.indexOf(query, start + 1)
		}
		return start !== -1
	}
	return [
		...history.filter(({ key }) => key.startsWith(query)),
		...history.filter(({ key }) => !key.startsWith(query) && inside(key)),
	].slice(0, MAX_SUGGESTIONS)
}

/**
 * What is bought often and not on the list right now
 *
 * @param history best first
 * @param open keys of the items on the list
 */
export function findFrequent<T>(history: Known<T>[], open: Set<string>): Known<T>[] {
	return history.filter(({ key, count }) => count >= 2 && !open.has(key)).slice(0, MAX_FREQUENT)
}
