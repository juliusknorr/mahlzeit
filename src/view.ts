/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Ref } from 'vue'

import { ref, watch } from 'vue'

/**
 * A choice each device remembers for itself, like tiles on the phone and the list on the computer
 *
 * @param name what is remembered
 * @param choices everything there is, the first one is used at the start
 */
export function useChoice<T extends string>(name: string, choices: readonly [T, ...T[]]): Ref<T> {
	const key = `mahlzeit-${name}`
	const choice = ref(choices[0]) as Ref<T>
	try {
		choice.value = choices.find((entry) => entry === localStorage.getItem(key)) ?? choices[0]
	} catch {
		// No storage in this browser, the choice lasts until the page is closed
	}
	watch(choice, (value) => {
		try {
			localStorage.setItem(key, value)
		} catch {
			// See above
		}
	})
	return choice
}
