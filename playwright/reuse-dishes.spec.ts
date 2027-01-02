/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { collected, headers, offlineReady, reset, signIn, SYNC } from './helpers.ts'

const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const ingredients = (page: Page) => page.getByLabel('Ingredients (optional), one per line')
const suggested = (page: Page) => page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option')
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')

/** Dishes from weeks ago. Their names are new in every run, dishes stay known after they are removed. */
async function past(browser: Browser, dishes: { title: string, ingredients: string, deleted?: boolean }[]) {
	const context = await browser.newContext({ extraHTTPHeaders: headers('ben') })
	const rows = dishes.map(({ deleted = false, ...fields }, index) => ({ id: crypto.randomUUID(), deleted, fields: { ...fields, position: 1, day: new Date(Date.now() - (40 - index) * 86_400_000).toISOString().slice(0, 10) } }))
	const response = await context.request.post(SYNC, { data: { changes: [
		...rows.map(({ id, fields }) => ({ type: 'dish', id, fields })),
		...rows.filter(({ deleted }) => deleted).map(({ id }) => ({ type: 'dish', id, fields: { deleted: true } })),
		...collected(rows.map(({ fields }) => fields)),
	] } })
	expect(response.ok()).toBe(true)
	await context.close()
}

async function newDish(page: Page, index: number) {
	await page.locator('.day').nth(index).getByRole('button', { name: 'Add a dish on' }).click()
	await expect(title(page)).toBeFocused()
}

let run: string
test.beforeEach(async ({ browser }) => {
	await reset(browser, 'ben')
	run = Math.random().toString(36).slice(2, 8)
})

test('fills in an earlier dish, also a removed one and offline', async ({ page, browser, context }) => {
	await past(browser, [
		{ title: `${run} lasagne`, ingredients: 'old' },
		{ title: `${run} Lasagne`, ingredients: '500 g mince\n1 tin tomatoes' },
		{ title: `${run} Soup`, ingredients: '2 leeks', deleted: true },
	])
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.setOffline(true)
	await page.reload()

	await newDish(page, 0)
	await title(page).pressSequentially(run)
	await expect(suggested(page)).toHaveText([`${run} Lasagne`, `${run} Soup`])
	await suggested(page).filter({ hasText: 'Lasagne' }).click()
	await expect(title(page)).toHaveValue(`${run} Lasagne`)
	await expect(ingredients(page)).toHaveValue('500 g mince\n1 tin tomatoes')
	await expect(suggested(page)).toHaveCount(0)

	// Nothing typed by hand so far, so changing one's mind does not ask
	await title(page).fill(`${run} s`)
	await title(page).press('ArrowDown')
	await title(page).press('Enter')
	await expect(ingredients(page)).toHaveValue('2 leeks')
	await expect(page.getByRole('button', { name: 'Replace' })).toHaveCount(0)

	// Escape closes the suggestions, not the sidebar
	await title(page).fill(run)
	await expect(suggested(page)).toHaveCount(2)
	await title(page).press('Escape')
	await expect(suggested(page)).toHaveCount(0)
	await expect(sidebar(page)).toBeVisible()
	await title(page).fill(`${run} Soup`)
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(page.locator('.day').first()).toContainText(`${run} Soup`)
	await context.setOffline(false)
})

test('asks before it replaces ingredients', async ({ page, browser }) => {
	await past(browser, [{ title: `${run} Lasagne`, ingredients: '500 g mince' }])
	await signIn(page, 'ben')
	await newDish(page, 1)
	await ingredients(page).fill('2 courgettes')
	await title(page).pressSequentially(run)
	await suggested(page).click()
	await expect(title(page)).toHaveValue(`${run} Lasagne`)
	await expect(ingredients(page)).toHaveValue('2 courgettes')
	await page.getByRole('button', { name: 'Keep' }).click()
	await expect(ingredients(page)).toHaveValue('2 courgettes')

	await title(page).fill(run)
	await suggested(page).click()
	await page.getByRole('button', { name: 'Replace' }).click()
	await expect(ingredients(page)).toHaveValue('500 g mince')
	await expect(page.getByRole('button', { name: 'Replace' })).toHaveCount(0)

	// Saved by itself
	await page.reload()
	await page.getByText(`${run} Lasagne`).click()
	await expect(ingredients(page)).toHaveValue('500 g mince')
})
