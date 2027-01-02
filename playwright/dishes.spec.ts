/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { api, collected, comeBack, offlineReady, reset, signIn } from './helpers.ts'

const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const ingredients = (page: Page) => page.getByLabel('Ingredients (optional), one per line')
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')
const button = (page: Page, name: string) => sidebar(page).getByRole('button', { name, exact: true })
const entries = (page: Page) => page.getByRole('list', { name: 'Dishes' }).getByRole('listitem')
const entry = (page: Page, name: string) => entries(page).filter({ hasText: name }).getByRole('button').first()
const day = (page: Page, index: number) => page.locator('.day').nth(index)
const openDishes = (page: Page) => page.locator('.week').getByRole('button', { name: 'Dishes' }).click()
const openWeek = (page: Page) => page.locator('.dishes').getByRole('button', { name: 'Week' }).click()

async function planDish(page: Page, index: number, name: string, text = '') {
	await day(page, index).getByRole('button', { name: 'Add a dish on' }).click()
	await title(page).fill(name)
	await ingredients(page).fill(text)
	await button(page, 'Done').click()
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('collects planned dishes, changes in the week count for one day', async ({ page }) => {
	await signIn(page, 'ben')
	await planDish(page, 0, 'Lasagne', '500 g mince')
	await openDishes(page)
	await expect(entries(page)).toHaveCount(1)
	await expect(entry(page, 'Lasagne')).toContainText('Planned for')

	await openWeek(page)
	await day(page, 0).getByText('Lasagne').click()
	await expect(button(page, 'Keep these changes for next time')).toHaveCount(0)
	await ingredients(page).fill('250 g mince')
	await expect(button(page, 'Keep these changes for next time')).toBeVisible()
	await button(page, 'Done').click()
	await openDishes(page)
	await entry(page, 'Lasagne').click()
	await expect(ingredients(page)).toHaveValue('500 g mince')
	await button(page, 'Done').click()

	await openWeek(page)
	await day(page, 0).getByText('Lasagne').click()
	await button(page, 'Keep these changes for next time').click()
	await expect(sidebar(page)).toContainText('Kept for next time.')
	await button(page, 'Done').click()
	await openDishes(page)
	await entry(page, 'Lasagne').click()
	await expect(ingredients(page)).toHaveValue('250 g mince')
})

test('adds, finds, plans and removes dishes without a connection', async ({ page, browser, context }) => {
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.setOffline(true)
	await openDishes(page)
	await expect(page.getByText('Dishes you plan are collected here.')).toBeVisible()
	for (const [name, text] of [['Risotto', '300 g rice'], ['Leek soup', '2 leeks']] as const) {
		await page.getByRole('button', { name: 'New dish' }).click()
		await title(page).fill(name)
		await ingredients(page).fill(text)
		await button(page, 'Done').click()
	}
	await expect(entries(page)).toContainText(['Leek soup', 'Risotto'])
	await expect(entry(page, 'Risotto')).toContainText('Not planned yet')

	await page.getByRole('button', { name: 'New dish' }).click()
	await title(page).fill('risotto')
	await expect(sidebar(page)).toContainText('There already is a dish with this name.')
	await title(page).fill('')
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(entries(page)).toHaveCount(2)

	await page.getByLabel('Search or add').fill('soup')
	await expect(entries(page)).toHaveCount(1)
	await page.getByRole('button', { name: 'Plan Leek soup' }).click()
	// Planned for the next free day, and open there
	await expect(button(page, 'Remove dish')).toBeVisible()
	await expect(ingredients(page)).toHaveValue('2 leeks')
	await button(page, 'Done').click()
	await page.getByLabel('Search or add').fill('')

	await entry(page, 'Risotto').click()
	await sidebar(page).getByLabel('Plan for').selectOption({ index: 2 })
	await button(page, 'Add to plan').click()
	await button(page, 'Done').click()
	await openWeek(page)
	await expect(day(page, 0)).toContainText('Leek soup')
	await expect(day(page, 2)).toContainText('Risotto')

	await openDishes(page)
	await entry(page, 'Risotto').click()
	await button(page, 'Remove from dishes').click()
	await button(page, 'Keep').click()
	await button(page, 'Remove from dishes').click()
	await button(page, 'Remove').click()
	await expect(entries(page)).toHaveCount(1)
	await openWeek(page)
	await expect(day(page, 2)).toContainText('Risotto')

	// Looking at the planned one does not bring it back
	await day(page, 2).getByText('Risotto').click()
	await button(page, 'Done').click()
	await day(page, 3).getByRole('button', { name: 'Add a dish on' }).click()
	await title(page).pressSequentially('Ris')
	await expect(page.getByRole('listbox', { name: 'Suggestions' })).toHaveCount(0)
	await title(page).fill('')
	await sidebar(page).getByRole('button', { name: 'Close' }).click()

	await context.setOffline(false)
	const other = await (await browser.newContext()).newPage()
	await signIn(other, 'ben')
	await openDishes(other)
	await expect(async () => {
		await comeBack(page)
		await comeBack(other)
		await expect(entries(other)).toHaveText([/Leek soup/], { timeout: 1000 })
	}).toPass()
})

test('is a tab of its own on a phone', async ({ page }) => {
	await signIn(page, 'ben')
	await page.setViewportSize({ width: 390, height: 800 })
	const tab = (name: string) => page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name })
	await planDish(page, 0, 'Pizza')
	await tab('Dishes').click()
	await expect(page.locator('.week')).toBeHidden()
	await expect(entries(page)).toHaveCount(1)
	await page.reload()
	await expect(entries(page)).toHaveCount(1)
	await tab('List').click()
	await expect(entries(page)).toHaveCount(0)
})

test('adds what was searched for, with a preview', async ({ page }) => {
	const preview = page.getByRole('button', { name: 'Add as a new dish' })
	const search = page.getByLabel('Search or add')
	await signIn(page, 'ben')
	await planDish(page, 0, 'Pizza Margherita')
	await openDishes(page)
	await expect(preview).toHaveCount(0)

	await search.fill(' Pizza ')
	await expect(entries(page)).toHaveCount(1)
	await expect(preview).toContainText('Pizza')
	await expect(preview.locator('.picture')).toBeVisible()
	await preview.click()
	await expect(entries(page)).toHaveCount(2)
	await expect(entry(page, 'Not planned yet')).toContainText('Pizza')
	await expect(preview).toHaveCount(0)
	await expect(sidebar(page)).toHaveCount(0)
	await search.fill('pizza margherita')
	await expect(preview).toHaveCount(0)

	// With the keyboard the focus goes back to the field
	await search.fill('Lasagne')
	await expect(entries(page)).toHaveCount(0)
	await preview.press('Enter')
	await expect(entries(page)).toHaveText([/Lasagne/])
	await expect(search).toBeFocused()

	// One that was removed comes back, once
	await entry(page, 'Lasagne').click()
	await button(page, 'Remove from dishes').click()
	await button(page, 'Remove').click()
	await preview.click()
	await expect(entries(page)).toHaveText([/Lasagne/])
})

test('sorts by name or by how often a dish was planned, and remembers it', async ({ page, browser }) => {
	const dishes = [['Apple pie', '2026-01-01'], ['Pizza', '2026-01-02'], ['Pizza', '2026-01-03'], ['Zucchini soup', '2026-01-04'], ['Zucchini soup', '2026-01-05'], ['Zucchini soup', '2026-01-06']]
		.map(([title, day]) => ({ title, day, ingredients: '', position: 0 }))
	const planned = dishes.map((fields) => ({ type: 'dish', id: crypto.randomUUID(), fields }))
	await api(browser, 'ben', 'POST', 'sync', { changes: [...planned, ...collected([...dishes, { ...dishes[0]!, title: 'Curry' }])] })
	await signIn(page, 'ben')
	await openDishes(page)
	await expect(entries(page)).toContainText(['Apple pie', 'Curry', 'Pizza', 'Zucchini soup'])

	await page.getByRole('button', { name: 'Sort by how often planned' }).click()
	const often = ['Zucchini soup', 'Pizza', 'Apple pie', 'Curry']
	await expect(entries(page)).toContainText(often)
	await page.reload()
	await expect(entries(page)).toContainText(often)

	await page.getByRole('button', { name: 'Sort by name' }).click()
	await expect(entries(page)).toContainText(['Apple pie', 'Curry', 'Pizza', 'Zucchini soup'])
})
