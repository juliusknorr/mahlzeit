/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { offlineReady, reset, signIn } from './helpers.ts'

// The server refuses local addresses, so RecipePageTest covers loading and here the answer is made up
const RECIPE = '**/apps/mahlzeit/api/v1/recipe'
const SOUP = { title: 'Leek soup', ingredients: ['2 leeks', '1 EL Olivenöl', '250 g flour (type 405)'], servings: '4 servings', url: 'https://example.com/soup' }

const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const link = (page: Page) => page.getByLabel(/^Recipe link/)
const ingredients = (page: Page) => page.getByLabel('Ingredients (optional), one per line')
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')
const openRecipe = (page: Page) => sidebar(page).getByRole('link', { name: 'Open recipe' })

async function newDish(page: Page) {
	await page.locator('.day').first().getByRole('button', { name: 'Add a dish on' }).click()
	await expect(title(page)).toBeFocused()
}

async function paste(page: Page, text: string) {
	await link(page).focus()
	await page.evaluate((value) => document.execCommand('insertText', false, value), text)
}

/** Answers for the server and counts the requests */
async function answer(page: Page, recipe: object | number) {
	const urls: string[] = []
	await page.route(RECIPE, (route) => {
		urls.push(route.request().postDataJSON().url)
		return typeof recipe === 'number'
			? route.fulfill({ status: recipe, json: { ocs: { meta: {}, data: [] } } })
			: route.fulfill({ json: { ocs: { meta: {}, data: recipe } } })
	})
	return urls
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('fills in a dish from a pasted link and puts it on the list', async ({ page }) => {
	const urls = await answer(page, SOUP)
	await signIn(page, 'ben')
	await newDish(page)
	await paste(page, SOUP.url)
	await expect(title(page)).toHaveValue('Leek soup')
	await expect(ingredients(page)).toHaveValue(SOUP.ingredients.join('\n'))
	await expect(sidebar(page)).toContainText('Recipe amount: 4 servings')
	await ingredients(page).fill(`${SOUP.ingredients.join('\n')}\nsalt`)
	expect(urls).toEqual([SOUP.url])

	await sidebar(page).getByRole('button', { name: 'Add ingredients to list' }).click()
	await expect(page.getByText('Flour (type 405)')).toBeVisible()
	await expect(page.getByText('1 EL', { exact: true })).toBeVisible()

	await page.reload()
	await page.locator('.dish').filter({ hasText: 'Leek soup' }).click()
	await expect(link(page)).toHaveValue(SOUP.url)
	await expect(openRecipe(page)).toHaveAttribute('href', SOUP.url)
	await expect(openRecipe(page)).toHaveAttribute('target', '_blank')
	await expect(openRecipe(page)).toHaveAttribute('rel', /(?=.*noopener)(?=.*noreferrer)/)

	// Without the link the dish stays as it is
	await link(page).fill('')
	await expect(openRecipe(page)).toHaveCount(0)
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await page.locator('.dish').filter({ hasText: 'Leek soup' }).click()
	await expect(link(page)).toHaveValue('')
	await expect(ingredients(page)).toHaveValue(/leeks/)
})

test('loads a typed link only when it is complete', async ({ page }) => {
	const urls = await answer(page, SOUP)
	await signIn(page, 'ben')
	await newDish(page)
	await link(page).pressSequentially(SOUP.url)
	expect(urls).toEqual([])
	await link(page).press('Enter')
	await expect(title(page)).toHaveValue('Leek soup')
	await title(page).focus()
	await expect(sidebar(page)).toBeVisible()
	expect(urls).toEqual([SOUP.url])
})

test('asks before it replaces ingredients and keeps the title', async ({ page }) => {
	await answer(page, SOUP)
	await signIn(page, 'ben')
	await newDish(page)
	await title(page).fill('Soup of the day')
	await ingredients(page).fill('3 carrots')
	await paste(page, SOUP.url)
	await expect(page.getByText('Replace the current ingredients?')).toBeVisible()
	await expect(title(page)).toHaveValue('Soup of the day')
	await expect(ingredients(page)).toHaveValue('3 carrots')
	await page.getByRole('button', { name: 'Keep' }).click()
	await expect(ingredients(page)).toHaveValue('3 carrots')

	await link(page).press('Enter')
	await page.getByRole('button', { name: 'Replace' }).click()
	await expect(ingredients(page)).toHaveValue(/2 leeks/)
})

test('keeps the link when the page cannot be read', async ({ page }) => {
	await answer(page, 422)
	await signIn(page, 'ben')
	await newDish(page)
	await title(page).fill('Soup')
	await paste(page, SOUP.url)
	await expect(sidebar(page)).toContainText('This page has no recipe data.')
	await expect(openRecipe(page)).toHaveAttribute('href', SOUP.url)

	// The real server, which refuses its own address
	await page.unroute(RECIPE)
	await link(page).fill('')
	await paste(page, 'http://localhost/soup')
	await expect(sidebar(page)).toContainText('The recipe could not be loaded.')

	// Only web addresses become a link
	await link(page).fill('')
	await paste(page, 'javascript:alert(1)')
	await expect(openRecipe(page)).toHaveCount(0)
})

test('ignores a slow answer after another link was pasted', async ({ page }) => {
	await page.route(RECIPE, async (route) => {
		const { url } = route.request().postDataJSON()
		if (url.endsWith('/slow')) {
			await new Promise((resolve) => setTimeout(resolve, 800))
		}
		await route.fulfill({ json: { ocs: { meta: {}, data: { ...SOUP, title: url, url } } } }).catch(() => {})
	})
	await signIn(page, 'ben')
	await newDish(page)
	const slow = page.waitForResponse((response) => response.request().postData()?.includes('/slow') ?? false)
	await paste(page, 'https://example.com/slow')
	await expect(sidebar(page)).toContainText('Loading the recipe')
	await link(page).fill('')
	await paste(page, 'https://example.com/fast')
	await expect(title(page)).toHaveValue('https://example.com/fast')
	await slow
	await page.waitForTimeout(200)
	await expect(title(page)).toHaveValue('https://example.com/fast')
})

test('reusing a dish brings its link along', async ({ page }) => {
	const name = `Soup ${Math.random().toString(36).slice(2, 8)}`
	await answer(page, { ...SOUP, title: name })
	await signIn(page, 'ben')
	await newDish(page)
	await paste(page, SOUP.url)
	await expect(title(page)).toHaveValue(name)
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(sidebar(page)).toHaveCount(0)

	await newDish(page)
	await title(page).fill(name.slice(0, -1))
	await page.getByRole('option', { name }).click()
	await expect(link(page)).toHaveValue(SOUP.url)
	await expect(openRecipe(page)).toBeVisible()
	await expect(ingredients(page)).toHaveValue(/2 leeks/)
})

test('says that importing needs a connection', async ({ page, context }) => {
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.setOffline(true)
	await newDish(page)
	await title(page).fill('Soup')
	await paste(page, SOUP.url)
	await expect(sidebar(page)).toContainText('Importing recipes needs a connection.')
	await context.setOffline(false)
	await page.reload()
	await page.locator('.dish').filter({ hasText: 'Soup' }).click()
	await expect(link(page)).toHaveValue(SOUP.url)
})

test('offers recipes of the Cookbook app, if there is one', async ({ page }) => {
	const urls = await answer(page, SOUP)
	await page.route('**/apps/cookbook/api/v1/search/*', (route) => route.fulfill({ json: [
		{ id: '7', name: 'Potato salad', keywords: null, category: null },
		{ id: '8', name: 'Potato soup', keywords: 'quick', category: null },
	] }))
	await page.route('**/apps/cookbook/api/v1/recipes/8', (route) => route.fulfill({ json: { id: '8', name: 'Potato soup', recipeIngredient: ['1 kg potatoes'], recipeYield: 4, url: '' } }))
	await signIn(page, 'ben')
	await page.evaluate(() => delete (window as unknown as { _oc_appswebroots: Record<string, string> })._oc_appswebroots.cookbook)
	await newDish(page)
	await expect(page.getByLabel('Recipe link', { exact: true })).toBeVisible()
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(sidebar(page)).toHaveCount(0)

	await page.evaluate(() => (window as unknown as { _oc_appswebroots: Record<string, string> })._oc_appswebroots.cookbook = '/apps/cookbook')
	await newDish(page)
	await page.getByLabel('Recipe link or search in Cookbook').fill('potato')
	await expect(page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option')).toHaveText(['Potato salad', 'Potato soup'])
	await link(page).press('ArrowDown')
	await link(page).press('ArrowDown')
	await link(page).press('Enter')
	await expect(title(page)).toHaveValue('Potato soup')
	await expect(ingredients(page)).toHaveValue('1 kg potatoes')
	await expect(openRecipe(page)).toHaveAttribute('href', /^http.*\/apps\/cookbook\/#\/recipe\/8$/)

	// Leaving the field does not load that link as a web page
	await title(page).focus()
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(page.locator('.dish')).toHaveText(['Potato soup'])
	expect(urls).toEqual([])
})
