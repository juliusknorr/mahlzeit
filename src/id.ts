/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** A random UUID. crypto.randomUUID() does not exist on plain http, which home servers still use. */
export function createId(): string {
	return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (digit) => (+digit ^ crypto.getRandomValues(new Uint8Array(1))[0]! & 15 >> +digit / 4).toString(16))
}

/**
 * The same text always gives the same id, in the shape of a UUID. Not for secrets: crypto.subtle does not
 * exist on plain http, so this is cyrb53 (public domain) run twice. Never change it, devices would disagree.
 *
 * @param text what the id stands for
 */
export function deriveId(text: string): string {
	const hex = [0, 1].map((seed) => {
		let a = 0xDEADBEEF ^ seed
		let b = 0x41C6CE57 ^ seed
		for (let i = 0; i < text.length; i++) {
			a = Math.imul(a ^ text.charCodeAt(i), 2654435761)
			b = Math.imul(b ^ text.charCodeAt(i), 1597334677)
		}
		a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909)
		b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909)
		return [a, b].map((part) => (part >>> 0).toString(16).padStart(8, '0')).join('')
	}).join('')
	return hex.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-8$3-8$4-$5')
}
