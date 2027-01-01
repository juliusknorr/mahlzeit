/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Category, Change, Dish, Item } from './types.ts'

import { getLanguage } from '@nextcloud/l10n'
import { splitAmount } from './amount.ts'
import { findCategory } from './categories.ts'
import { deriveId } from './id.ts'

/**
 * The day on the clock of this device, like 2027-01-31
 *
 * @param date point in time
 */
export function toDay(date: Date): string {
	return [String(date.getFullYear()).padStart(4, '0'), ...[date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0'))].join('-')
}

function toDate(day: string): Date {
	const [year, month, date] = day.split('-').map(Number)
	return new Date(year!, month! - 1, date)
}

/**
 * Counts on the calendar, so days with 23 or 25 hours are fine
 *
 * @param day start
 * @param count days to add
 */
export function addDays(day: string, count: number): string {
	const date = toDate(day)
	date.setDate(date.getDate() + count)
	return toDay(date)
}

/**
 * Text of a day in the language of the account
 *
 * @param day the day
 * @param options parts to show
 */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
	return toDate(day).toLocaleDateString(getLanguage().replace('_', '-'), options)
}

/**
 * Position behind all dishes of a day
 *
 * @param dishes all dishes
 * @param day the day
 */
export function lastPosition(dishes: Dish[], day: string): number {
	return Math.max(0, ...dishes.filter((dish) => dish.day === day).map(({ position }) => position)) + 1
}

/**
 * Moves one dish. Only that dish changes, unless there is no number left between its neighbours.
 *
 * @param dishes all dishes, sorted
 * @param id the dish
 * @param day where it goes
 * @param index place within that day, not counting the dish itself
 */
export function moveDish(dishes: Dish[], id: string, day: string, index: number): Change[] {
	const others = dishes.filter((dish) => dish.day === day && dish.id !== id)
	const before = others[index - 1]?.position ?? (others[0]?.position ?? 1) - 2
	const after = others[index]?.position ?? before + 2
	const position = (before + after) / 2
	if (before < position && position < after) {
		return [{ type: 'dish', id, fields: { day, position } }]
	}
	// Two devices gave two dishes the same position: number the day again
	const order = others.map((dish) => dish.id)
	order.splice(index, 0, id)
	return order.map((dishId, i) => ({ type: 'dish', id: dishId, fields: dishId === id ? { day, position: i + 1 } : { position: i + 1 } }))
}

/**
 * Puts the ingredients on the list, one item per line. The ids come from dish and text: two people doing
 * this get one set, and doing it again brings back what was removed or ticked.
 *
 * @param dish dish with ingredients
 * @param items all known items, also removed ones
 * @param categories categories in use
 */
export function ingredientsToList(dish: Pick<Dish, 'id' | 'ingredients'>, items: Item[], categories: Category[]): Change[] {
	const known = new Set(items.map(({ id }) => id))
	const lines = new Set(dish.ingredients.split('\n').map((line) => line.trim().replace(/\s+/g, ' ')).filter((line) => line !== ''))
	return [...lines].map((line, index) => {
		const id = deriveId(`${dish.id}\n${line}`)
		const fields = { done: false, deleted: false }
		if (known.has(id)) {
			// Keeps name, amount and category if somebody has changed them
			return { type: 'item', id, fields }
		}
		const { name, amount } = splitAmount(line)
		return { type: 'item', id, fields: { ...fields, name, amount, categoryId: findCategory({ name, amount }, items, categories), dishId: dish.id, createdAt: Date.now() + index } }
	})
}
