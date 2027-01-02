/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')
const german = JSON.parse(read('l10n/de.json')).translations as Record<string, string | string[]>

/** All texts given to t(), n() and $this->l->t() */
function usedTexts(): string[] {
	const frontend = readdirSync('src').map((file) => read(`src/${file}`)).join('\n')
	const unquote = (text: string) => text.replaceAll('\\\'', '\'')
	return [
		...[...frontend.matchAll(/\bt\('mahlzeit', '((?:[^'\\]|\\.)*)'/g)].map((match) => unquote(match[1]!)),
		...[...frontend.matchAll(/\bn\('mahlzeit', '((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'/g)].map((match) => `_${unquote(match[1]!)}_::_${unquote(match[2]!)}_`),
		...[...['lib/Dav/Event.php', 'lib/Service/SyncService.php', 'lib/Notification/Notifier.php'].map(read).join('\n').matchAll(/l->t\('((?:[^'\\]|\\.)*)'/g)].map((match) => unquote(match[1]!)),
	]
}

describe('German translation', () => {
	it('has every text, and no text that is not used', () => {
		expect(Object.keys(german).sort()).toEqual([...new Set(usedTexts())].sort())
	})

	it('keeps the placeholders', () => {
		const placeholders = (text: string) => (text.match(/\{\w+\}|%[ns]/g) ?? []).sort()
		for (const [text, translation] of Object.entries(german)) {
			const original = text.startsWith('_') ? text.slice(1, -1).split('_::_') : [text]
			const translated = [translation].flat()
			expect(translated.map(placeholders)).toEqual(original.map(placeholders))
		}
	})

	it('was generated from l10n/de.json', () => {
		expect(read('l10n/de_DE.json')).toBe(read('l10n/de.json'))
		expect(read('l10n/de_DE.js')).toBe(read('l10n/de.js'))
		let registered: unknown
		new Function('OC', read('l10n/de.js'))({ L10N: { register: (_app: string, texts: unknown) => (registered = texts) } })
		expect(registered).toEqual(german)
	})
})
