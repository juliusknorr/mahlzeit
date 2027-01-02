/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { collected, headers, offlineReady, reset, signIn, SYNC } from './helpers.ts'

const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const ingredients = (page: Page) => page.getByLabel('Ingredients (optional), one per line')
const ideas = (page: Page) => page.getByRole('list', { name: 'Not had for a while' }).getByRole('button')
const more = (page: Page) => page.getByRole('button', { name: 'More ideas' })
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')

/** Dishes straight to the server */
async function plan(browser: Browser, dishes: { title: string, daysAgo: number, ingredients?: string, url?: string }[]) {
	const context = await browser.newContext({ extraHTTPHeaders: headers('ben') })
	const response = await context.request.post(SYNC, { data: { changes: [...dishes.map(({ daysAgo, ...fields }) => ({
		type: 'dish',
		id: crypto.randomUUID(),
		fields: { ...fields, position: 1, day: new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('sv') },
	})), ...collected(dishes.map((dish) => ({ title: dish.title, ingredients: dish.ingredients, url: dish.url })))] } })
	expect(response.ok()).toBe(true)
	await context.close()
}

async function newDish(page: Page, index: number) {
	await page.locator('.day').nth(index).getByRole('button', { name: 'Add a dish on' }).click()
	await expect(title(page)).toBeFocused()
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('plans a dish with one tap, also offline', async ({ page, browser, context }) => {
	await plan(browser, [
		{ title: 'Lasagne', daysAgo: 40, ingredients: '500 g mince\n1 tin tomatoes', url: 'https://example.com/lasagne' },
		{ title: 'Soup', daysAgo: 5 },
		{ title: 'Curry', daysAgo: 40 },
		{ title: 'Curry', daysAgo: -4 },
	])
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.setOffline(true)
	await page.reload()

	await newDish(page, 1)
	await expect(ideas(page)).toHaveText(['Lasagne'])
	await expect(more(page)).toHaveCount(0)
	await ideas(page).click()
	await expect(title(page)).toHaveValue('Lasagne')
	await expect(ingredients(page)).toHaveValue('500 g mince\n1 tin tomatoes')
	await expect(page.getByLabel(/^Recipe link/)).toHaveValue('https://example.com/lasagne')
	await expect(ideas(page)).toHaveCount(0)
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(page.locator('.day').nth(1)).toContainText('Lasagne')

	// Planned now, so it is no idea for the next day
	await newDish(page, 2)
	await expect(ideas(page)).toHaveCount(0)
	await context.setOffline(false)
})

test('hides while typing and for a dish that is there already', async ({ page, browser }) => {
	await plan(browser, [{ title: 'Lasagne', daysAgo: 40 }, { title: 'Soup', daysAgo: 0 }])
	await signIn(page, 'ben')
	await newDish(page, 1)
	await expect(ideas(page)).toHaveCount(1)
	await title(page).pressSequentially('p')
	await expect(ideas(page)).toHaveCount(0)
	await title(page).fill('')
	await expect(ideas(page)).toHaveCount(1)
	await page.getByLabel(/^Recipe link/).pressSequentially('h')
	await expect(ideas(page)).toHaveCount(0)
	await sidebar(page).getByRole('button', { name: 'Close' }).click()

	await page.locator('.dish').filter({ hasText: 'Soup' }).click()
	await title(page).fill('')
	await expect(ideas(page)).toHaveCount(0)
})

test('shows the same ideas again, and others when asked', async ({ page, browser }) => {
	await plan(browser, Array.from({ length: 12 }, (_, index) => ({ title: `Dish ${index}`, daysAgo: 30 + index })))
	await signIn(page, 'ben')
	await newDish(page, 1)
	await expect(ideas(page)).toHaveCount(5)
	const first = await ideas(page).allTextContents()
	const place = await more(page).boundingBox()
	await more(page).click()
	await expect(ideas(page)).toHaveCount(5)
	const second = await ideas(page).allTextContents()
	expect(second.filter((name) => first.includes(name))).toEqual([])
	expect(await more(page).boundingBox()).toEqual(place)

	// News from another device do not change the buttons
	await plan(browser, [{ title: second[0]!.trim(), daysAgo: -3 }])
	const synced = page.waitForResponse((response) => response.url().includes(SYNC))
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
	await synced
	await expect(page.locator('.day').nth(3)).toContainText(second[0]!.trim())
	expect(await ideas(page).allTextContents()).toEqual(second)

	// With the keyboard the focus goes on in the field
	await ideas(page).nth(1).press('Enter')
	await expect(title(page)).toBeFocused()
	await expect(title(page)).toHaveValue(second[1]!.trim())
	await sidebar(page).getByRole('button', { name: 'Close' }).click()

	await page.reload()
	await newDish(page, 2)
	const other = await ideas(page).allTextContents()
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await newDish(page, 2)
	expect(await ideas(page).allTextContents()).toEqual(other)
})

test('a second tap hits nothing', async ({ page, browser }) => {
	await plan(browser, [{ title: 'Lasagne', daysAgo: 40, url: 'https://example.com/lasagne' }])
	await signIn(page, 'ben')
	await newDish(page, 1)
	const day = page.getByLabel('Day', { exact: true })
	const before = await day.boundingBox()
	await ideas(page).dblclick()
	expect((await day.boundingBox())!.y).toBeGreaterThanOrEqual(before!.y)
	await expect(title(page)).toHaveValue('Lasagne')
	expect(page.context().pages()).toHaveLength(1)
	// The space closes afterwards
	await expect.poll(async () => (await day.boundingBox())!.y).toBeLessThan(before!.y)
})

test('a new household sees nothing', async ({ page }) => {
	await signIn(page, 'ben')
	await newDish(page, 1)
	await expect(page.getByText('Not had for a while')).toHaveCount(0)
	await expect(more(page)).toHaveCount(0)
})
