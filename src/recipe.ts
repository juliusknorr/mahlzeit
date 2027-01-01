/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { OCSResponse } from '@nextcloud/typings/ocs'

import axios from '@nextcloud/axios'
import { generateOcsUrl, generateUrl, getAppRootUrl, getBaseUrl } from '@nextcloud/router'

export interface Recipe {
	title: string
	ingredients: string[]
	/** As written on the page, like "4 servings" */
	servings: string
	url: string
}

/** What the API of the Cookbook app returns, only the fields used here */
interface CookbookRecipe {
	id: string
	name: string
	keywords?: string | null
	category?: string | null
	recipeIngredient?: string[]
	recipeYield?: number | string | null
	url?: string | null
}

// Replaces the request token, which is outdated when the page comes from the cache
const headers = { 'OCS-APIRequest': 'true' }

/**
 * The address as the browser understands it, empty if it is none. The same rules are in lib/Service/RecipePage.php.
 *
 * @param text as typed or pasted
 */
export function toWebAddress(text: string): string {
	try {
		const url = new URL(text.trim())
		return /^https?:$/.test(url.protocol) && url.username === '' && url.password === '' && url.href.length <= 2000 ? url.href : ''
	} catch {
		return ''
	}
}

/**
 * Reads a recipe page through the server. Rejects with { response: { status } }, 422 when the page has no recipe.
 *
 * @param url address of the page
 */
export async function importRecipe(url: string): Promise<Recipe> {
	const { data } = await axios.post<OCSResponse<Recipe>>(generateOcsUrl('/apps/mahlzeit/api/v1/recipe'), { url }, { headers })
	return data.ocs.data
}

/** Nextcloud lists only apps this account may use */
export function hasCookbook(): boolean {
	return Boolean(getAppRootUrl('cookbook'))
}

/**
 * Recipes of this account in the Cookbook app
 *
 * @param text words of the name, a keyword or the category
 */
export async function searchCookbook(text: string): Promise<{ key: string, name: string }[]> {
	// Web servers refuse an encoded slash in the path
	const words = text.toLowerCase().split(/[\s,/\\]+/).filter((word) => word !== '')
	if (words.length === 0) {
		return []
	}
	const { data } = await axios.get<CookbookRecipe[]>(generateUrl('/apps/cookbook/api/v1/search/{query}', { query: words.join(' ') }), { headers })
	const hasAll = (content: string) => words.every((word) => content.toLowerCase().includes(word))
	// Cookbook returns everything with any of the words, sorted by name
	return data
		.filter(({ name, keywords, category }) => hasAll(`${name} ${keywords} ${category}`))
		.sort((a, b) => Number(hasAll(b.name)) - Number(hasAll(a.name)))
		.slice(0, 5)
		.map(({ id, name }) => ({ key: String(id), name }))
}

/**
 * One recipe of the Cookbook app. The link goes to the original page if there is one, because other
 * members of the household cannot open the cookbook of this account.
 *
 * @param id recipe
 */
export async function getCookbookRecipe(id: string): Promise<Recipe> {
	const { data } = await axios.get<CookbookRecipe>(generateUrl('/apps/cookbook/api/v1/recipes/{id}', { id }), { headers })
	return {
		title: data.name,
		ingredients: (data.recipeIngredient ?? []).map((line) => line.trim()).filter((line) => line !== ''),
		servings: String(data.recipeYield ?? ''),
		url: toWebAddress(data.url ?? '') || getBaseUrl() + generateUrl('/apps/cookbook/#/recipe/{id}', { id }, { baseURL: '' }),
	}
}
