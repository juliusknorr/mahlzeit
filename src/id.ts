/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** A random UUID. crypto.randomUUID() does not exist on plain http, which home servers still use. */
export function createId(): string {
	return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (digit) => (+digit ^ crypto.getRandomValues(new Uint8Array(1))[0]! & 15 >> +digit / 4).toString(16))
}
