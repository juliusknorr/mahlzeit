/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { add, api, comeBack, group, offlineReady, reset, signIn } from './helpers.ts'

const STARTER = ['produce', 'bread', 'meat', 'dairy', 'pantry', 'frozen', 'drinks', 'household', 'pets', 'home']

const headings = (page: Page) => page.locator('section h3')
/** On the list, the sidebar has the same one */
const shop = (page: Page) => page.getByRole('main').getByLabel('Shop', { exact: true })
const chosen = (page: Page) => shop(page).locator('option:checked')
const sidebar = (page: Page) => page.getByRole('complementary')

/** The other tests expect the categories in the order they started with */
async function resetOrder(browser: Browser) {
	await reset(browser, 'ben')
	await api(browser, 'ben', 'POST', 'sync', { changes: STARTER.map((id, index) => ({ type: 'category', id, fields: { position: index + 1 } })) })
}

test.beforeEach(({ browser }) => resetOrder(browser))
test.afterAll(({ browser }) => resetOrder(browser))

async function openOrder(page: Page) {
	await page.getByRole('button', { name: 'Shops and categories' }).click()
	// The sidebar moves the focus to its title when it opens
	await expect(page.getByRole('heading', { name: 'Shops and categories' })).toBeFocused()
}

async function addShop(page: Page, name: string) {
	await page.getByLabel('New shop').fill(name)
	await page.getByLabel('New shop').press('Enter')
	await expect(sidebar(page).getByLabel('Shop', { exact: true })).toBeFocused()
	await expect(chosen(page)).toHaveText(name)
}

async function fill(page: Page) {
	for (const item of ['Apples', 'Milk', 'Soap']) {
		await add(page, item)
	}
	await expect(headings(page)).toHaveText(['Fruit and vegetables', 'Dairy and eggs', 'Household and care'])
}

/** A drugstore with care products first and no fruit, next to the order there was */
async function addDrugstore(browser: Browser) {
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'shop', id: 'first', fields: { name: 'Supermarket', off: [], deleted: false } },
		{ type: 'shop', id: 'drugstore', fields: { name: 'Drugstore', order: ['household', 'dairy', 'produce'], off: ['produce'], deleted: false } },
	] })
}

test('every shop has its own order', async ({ page }) => {
	await signIn(page, 'ben')
	await fill(page)
	await expect(shop(page)).toHaveCount(0)
	await openOrder(page)
	await expect(page.getByRole('button', { name: /^Switch off/ })).toHaveCount(0)

	await addShop(page, 'Drugstore')
	await expect(headings(page)).toHaveText(['Fruit and vegetables', 'Dairy and eggs', 'Household and care'])
	// With the keyboard, the focus stays on the button
	const up = page.getByRole('button', { name: 'Move Household and care up' })
	await up.focus()
	for (let i = 0; i < 7; i++) {
		await page.keyboard.press('Enter')
		await expect(page.getByLabel(`Name of category ${7 - i}`, { exact: true })).toHaveValue('Household and care')
	}
	await expect(page.getByRole('button', { name: 'Move Household and care down' })).toBeFocused()
	await expect(headings(page)).toHaveText(['Household and care', 'Fruit and vegetables', 'Dairy and eggs'])

	await shop(page).selectOption('Supermarket')
	await expect(headings(page)).toHaveText(['Fruit and vegetables', 'Dairy and eggs', 'Household and care'])
	await shop(page).selectOption('Drugstore')
	await page.reload()
	await expect(chosen(page)).toHaveText('Drugstore')
	await expect(headings(page)).toHaveText(['Household and care', 'Fruit and vegetables', 'Dairy and eggs'])
})

test('a category can be switched off for a shop', async ({ page }) => {
	await signIn(page, 'ben')
	await fill(page)
	await openOrder(page)
	await addShop(page, 'Drugstore')
	await page.getByRole('button', { name: 'Switch off Fruit and vegetables for this shop' }).click()
	await expect(headings(page)).toHaveText(['Dairy and eggs', 'Household and care', 'Not in this shop'])

	// Still usable, as list and as tiles
	await page.getByRole('button', { name: 'Show as tiles' }).click()
	await expect(group(page, 'Not in this shop').getByRole('checkbox')).toHaveText(/Apples/)
	await add(page, 'Pears')
	await group(page, 'Not in this shop').getByText('Apples').click()
	await expect(group(page, 'In the trolley (1)')).toContainText('Apples')
	await expect(group(page, 'Not in this shop')).toContainText('Pears')
	await page.getByRole('button', { name: 'Show as list' }).click()

	// A new category is there, not hidden
	await page.getByLabel('New category').fill('Books')
	await page.getByLabel('New category').press('Enter')
	await expect(sidebar(page).getByRole('listitem').last().getByRole('textbox')).toHaveValue('Books')
	await expect(page.getByRole('button', { name: 'Switch off Books for this shop' })).toBeVisible()
	await page.getByRole('button', { name: 'Remove Books' }).click()

	await shop(page).selectOption('Supermarket')
	await expect(headings(page).first()).toHaveText('Fruit and vegetables')
	await shop(page).selectOption('Drugstore')
	await page.getByRole('button', { name: 'Switch on Fruit and vegetables for this shop' }).click()
	await expect(headings(page).first()).toHaveText('Fruit and vegetables')
})

test('every device is in its own shop, until it is removed', async ({ browser }) => {
	await addDrugstore(browser)
	const [phone, laptop] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()]
	await signIn(phone, 'ben')
	await signIn(laptop, 'ben')
	await fill(phone)
	await shop(phone).selectOption('Drugstore')
	await expect(headings(phone)).toHaveText(['Household and care', 'Dairy and eggs', 'Not in this shop'])
	await expect(async () => {
		await comeBack(laptop)
		await expect(laptop.getByText('Soap', { exact: true })).toBeVisible({ timeout: 1000 })
	}).toPass()
	await expect(chosen(laptop)).toHaveText('Supermarket')
	await expect(headings(laptop)).toHaveText(['Fruit and vegetables', 'Dairy and eggs', 'Household and care'])

	// Renamed and removed on the other device
	await laptop.getByRole('button', { name: 'Shops and categories' }).click()
	await sidebar(laptop).getByLabel('Shop', { exact: true }).selectOption('Drugstore')
	await laptop.getByLabel('Name of the shop').fill('Chemist')
	await laptop.getByLabel('Name of the shop').press('Enter')
	await expect(chosen(laptop)).toHaveText('Chemist')
	await expect(async () => {
		await comeBack(phone)
		await expect(chosen(phone)).toHaveText('Chemist', { timeout: 1000 })
	}).toPass()
	await laptop.getByRole('button', { name: 'Remove shop' }).click()
	await expect(laptop.getByRole('alert')).toContainText('Remove Chemist and its order for everybody?')
	await laptop.getByRole('button', { name: 'Keep', exact: true }).click()
	await expect(chosen(laptop)).toHaveText('Chemist')
	await laptop.getByRole('button', { name: 'Remove shop' }).click()
	await laptop.getByRole('button', { name: 'Remove', exact: true }).click()
	await expect(shop(laptop)).toHaveCount(0)
	await expect(laptop.getByLabel('New shop')).toBeFocused()
	await expect(async () => {
		await comeBack(phone)
		await expect(shop(phone)).toHaveCount(0, { timeout: 1000 })
	}).toPass()
	await expect(headings(phone)).toHaveText(['Fruit and vegetables', 'Dairy and eggs', 'Household and care'])
})

test('the first shop can be removed too', async ({ page, browser }) => {
	await addDrugstore(browser)
	await signIn(page, 'ben')
	await fill(page)
	await openOrder(page)
	await page.getByRole('button', { name: 'Remove shop' }).click()
	await page.getByRole('button', { name: 'Remove', exact: true }).click()
	await expect(shop(page)).toHaveCount(0)
	await expect(headings(page)).toHaveText(['Household and care', 'Dairy and eggs', 'Fruit and vegetables'])
})

test('shops work offline', async ({ browser }) => {
	await addDrugstore(browser)
	const context = await browser.newContext()
	const page = await context.newPage()
	await signIn(page, 'ben')
	await fill(page)
	await offlineReady(page)
	await context.setOffline(true)
	await shop(page).selectOption('Drugstore')
	await expect(headings(page)).toHaveText(['Household and care', 'Dairy and eggs', 'Not in this shop'])
	await openOrder(page)
	await page.getByRole('button', { name: 'Move Dairy and eggs up' }).click()
	await addShop(page, 'Bakery')
	await page.reload()
	await expect(chosen(page)).toHaveText('Bakery')
	await expect(headings(page)).toHaveText(['Dairy and eggs', 'Household and care', 'Fruit and vegetables'])

	await context.setOffline(false)
	await expect(async () => {
		await comeBack(page)
		const { shops } = await api(browser, 'ben', 'POST', 'sync', {}) as { shops: { name: string, order: string[], deleted: boolean }[] }
		const saved = shops.filter(({ name, deleted }) => !deleted && ['Bakery', 'Drugstore'].includes(name))
		expect(saved.map(({ order }) => order.slice(0, 2))).toEqual([['dairy', 'household'], ['dairy', 'household']])
	}).toPass()
})
