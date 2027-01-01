/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import axios from '@nextcloud/axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCookbookRecipe, hasCookbook, importRecipe, searchCookbook, toWebAddress } from '../../src/recipe.ts'

vi.mock('@nextcloud/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const get = vi.mocked(axios.get)
const headers = { 'OCS-APIRequest': 'true' }

beforeEach(() => {
	get.mockReset()
	vi.stubGlobal('window', {
		_oc_webroot: '/cloud',
		_oc_appswebroots: { cookbook: '/cloud/apps/cookbook' },
		location: { protocol: 'https:', host: 'example.com' },
		OC: { config: { modRewriteWorking: true } },
	})
})

describe('toWebAddress', () => {
	it.each([
		[' https://example.com/soup?id=1#top ', 'https://example.com/soup?id=1#top'],
		['HTTP://Example.com', 'http://example.com/'],
		['https://example.com/möhren suppe', 'https://example.com/m%C3%B6hren%20suppe'],
		['https://anna:secret@example.com/', ''],
		['ftp://example.com/', ''],
		['javascript:alert(1)', ''],
		['java\nscript:alert(1)', ''],
		['data:text/html,hi', ''],
		['//example.com', ''],
		['example.com', ''],
		['Pizza', ''],
		['', ''],
		[`https://example.com/${'a'.repeat(2000)}`, ''],
	])('%s', (text, expected) => {
		expect(toWebAddress(text)).toBe(expected)
	})
})

it('imports through the server', async () => {
	const recipe = { title: 'Soup', ingredients: ['1 leek'], servings: '4', url: 'https://example.com/soup' }
	vi.mocked(axios.post).mockResolvedValue({ data: { ocs: { data: recipe } } })
	expect(await importRecipe(recipe.url)).toEqual(recipe)
	expect(axios.post).toHaveBeenCalledWith('https://example.com/cloud/ocs/v2.php/apps/mahlzeit/api/v1/recipe', { url: recipe.url }, { headers })
})

describe('cookbook', () => {
	it('is only there when the account can use the app', () => {
		expect(hasCookbook()).toBe(true)
		vi.stubGlobal('window', { _oc_appswebroots: { files: '/cloud/apps/files' } })
		expect(hasCookbook()).toBe(false)
	})

	it('finds recipes with all words', async () => {
		get.mockResolvedValue({ data: [
			{ id: '1', name: 'Kuchen mit Streuseln', keywords: null, category: null },
			{ id: '2', name: 'Ofengemüse mit Feta', keywords: 'schnell,ofen', category: 'Hauptgericht' },
		] })
		expect(await searchCookbook(' Mit/Feta ')).toEqual([{ key: '2', name: 'Ofengemüse mit Feta' }])
		expect(get).toHaveBeenCalledWith('/cloud/apps/cookbook/api/v1/search/mit%20feta', { headers })
		expect(await searchCookbook('mit schnell')).toHaveLength(1)
		expect(await searchCookbook('mit')).toHaveLength(2)
	})

	it('shows five, names before keywords', async () => {
		get.mockResolvedValue({ data: [
			{ id: '1', name: 'Auflauf', keywords: 'pasta' },
			...[2, 3, 4, 5, 6].map((id) => ({ id: `${id}`, name: `Pasta ${id}` })),
		] })
		expect((await searchCookbook('pasta')).map(({ key }) => key)).toEqual(['2', '3', '4', '5', '6'])
	})

	it('does not ask for everything', async () => {
		expect(await searchCookbook(' / ')).toEqual([])
		expect(get).not.toHaveBeenCalled()
	})

	it('takes over a recipe with its original link', async () => {
		get.mockResolvedValue({ data: { id: '2', name: 'Ofengemüse', recipeIngredient: ['500 g Kartoffeln', ' ', '200 g Feta '], recipeYield: 4, url: 'https://example.com/ofen' } })
		expect(await getCookbookRecipe('2')).toEqual({ title: 'Ofengemüse', ingredients: ['500 g Kartoffeln', '200 g Feta'], servings: '4', url: 'https://example.com/ofen' })
		expect(get).toHaveBeenCalledWith('/cloud/apps/cookbook/api/v1/recipes/2', { headers })
	})

	it('links to the cookbook when the recipe has no usable link', async () => {
		get.mockResolvedValue({ data: { id: '2', name: 'Ofengemüse', url: 'javascript:alert(1)' } })
		expect(await getCookbookRecipe('2')).toEqual({ title: 'Ofengemüse', ingredients: [], servings: '', url: 'https://example.com/cloud/apps/cookbook/#/recipe/2' })
	})
})
