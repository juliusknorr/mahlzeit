/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export type View = 'list' | 'tiles'

const KEY = 'mahlzeit-view'

/** Each device has its own: tiles on the phone, the list on the computer */
export function loadView(): View {
	try {
		return localStorage.getItem(KEY) === 'tiles' ? 'tiles' : 'list'
	} catch {
		return 'list'
	}
}

export function saveView(view: View) {
	try {
		localStorage.setItem(KEY, view)
	} catch {
		// No storage in this browser, the choice lasts until the page is closed
	}
}
