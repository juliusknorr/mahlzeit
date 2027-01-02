/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Ref } from 'vue'

import { ref, watch } from 'vue'

/**
 * Something each device remembers for itself
 *
 * @param name what is remembered
 * @param start value until something else is chosen
 */
export function useRemembered(name: string, start = ''): Ref<string> {
	const key = `mahlzeit-${name}`
	const value = ref(start)
	try {
		value.value = localStorage.getItem(key) ?? start
	} catch {
		// No storage in this browser, the choice lasts until the page is closed
	}
	watch(value, (next) => {
		try {
			localStorage.setItem(key, next)
		} catch {
			// See above
		}
	})
	return value
}

/**
 * A choice each device remembers for itself, like tiles on the phone and the list on the computer
 *
 * @param name what is remembered
 * @param choices everything there is, the first one is used at the start
 */
export function useChoice<T extends string>(name: string, choices: readonly [T, ...T[]]): Ref<T> {
	const choice = useRemembered(name, choices[0]) as Ref<T>
	if (!choices.includes(choice.value)) {
		choice.value = choices[0]
	}
	return choice
}
