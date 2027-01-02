/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { describe, expect, it, vi } from 'vitest'
import { readShare } from '../../src/share.ts'

vi.mock('@nextcloud/axios', () => ({ default: {} }))

const read = (params: Record<string, string>) => readShare(`?${new URLSearchParams(params)}`)
const SOUP = 'https://example.com/soup'

describe('link', () => {
	it.each([
		['Android puts it into the text', { text: SOUP }, SOUP],
		['its own field', { url: SOUP }, SOUP],
		['title', { title: `Leek soup ${SOUP}` }, SOUP],
		['own field before text', { text: 'https://example.com/other', url: SOUP }, SOUP],
		['first of several', { text: `${SOUP} https://example.com/other` }, SOUP],
		['words around it', { text: `Try this:\n${SOUP}\nSent from my phone` }, SOUP],
		['end of a sentence', { text: `Have you seen ${SOUP}?!` }, SOUP],
		['brackets around it', { text: `Soup (${SOUP}).` }, SOUP],
		['brackets in it', { text: 'https://example.com/Soup_(dish)' }, 'https://example.com/Soup_(dish)'],
		['underscore at the end', { text: 'https://example.com/watch?v=abc_' }, 'https://example.com/watch?v=abc_'],
		['parameters and umlauts', { text: 'https://example.com/käse?a=1&b=2#top' }, 'https://example.com/k%C3%A4se?a=1&b=2#top'],
		['capitals', { text: 'HTTPS://EXAMPLE.COM/Soup' }, 'https://example.com/Soup'],
		['skips one that is not allowed', { text: `https://user:secret@example.com/ ${SOUP}` }, SOUP],
	])('%s', (_, params, expected) => {
		expect(read(params as Record<string, string>)?.url).toBe(expected)
	})

	it.each(['javascript:alert(1)', 'ftp://example.com/soup', 'example.com/soup', 'http://', `https://example.com/${'a'.repeat(2000)}`])('none in %s', (text) => {
		expect(read({ text })?.url ?? '').toBe('')
	})
})

describe('title', () => {
	it('comes with the link', () => {
		expect(read({ title: 'Leek soup', text: SOUP })).toEqual({ title: 'Leek soup', url: SOUP })
	})

	it('is not made of the words around a link', () => {
		expect(read({ text: `Look at this ${SOUP}` })).toEqual({ title: '', url: SOUP })
	})

	it('is the text if there is no link', () => {
		expect(read({ text: '  Pizza\n with   olives ' })).toEqual({ title: 'Pizza with olives', url: '' })
	})

	it('is shortened', () => {
		expect(read({ text: 'Potato soup '.repeat(50) })?.title).toMatch(/^Potato soup( Potato soup){7}…$/)
		expect(read({ text: '🍕'.repeat(300) })?.title).toBe(`${'🍕'.repeat(100)}…`)
	})
})

it.each(['', '?', '?title=&text=%20&url=', '?other=1', '?text=http://'])('nothing usable in "%s"', (search) => {
	expect(readShare(search)).toBeUndefined()
})
