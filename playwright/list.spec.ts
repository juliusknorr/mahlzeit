/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

const PASSWORD = process.env.TEST_PASSWORD ?? 'Test-Pass-123'
const PAGE = process.env.PRETTY_URLS ? '/apps/mahlzeit/' : '/index.php/apps/mahlzeit/'
const SYNC = '/ocs/v2.php/apps/mahlzeit/api/v1/sync'

const field = (page: Page) => page.getByLabel(/^(Add an item|Artikel hinzufügen)$/)
const group = (page: Page, name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })

/** Empties the list of an account, so every test starts the same */
async function reset(browser: Browser, user: string) {
	const context = await browser.newContext({ extraHTTPHeaders: headers(user) })
	const { ocs } = await (await context.request.post(SYNC, { data: {} })).json()
	await context.request.post(SYNC, { data: { changes: ocs.data.items.filter((item: { deleted: boolean }) => !item.deleted).slice(0, 200).map(({ id }: { id: string }) => ({ type: 'item', id, fields: { deleted: true } })) } })
	await context.close()
}

function headers(user: string) {
	return { 'OCS-APIRequest': 'true', Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${user}:${PASSWORD}`).toString('base64')}` }
}

async function signIn(page: Page, user: string) {
	await page.goto(PAGE)
	await page.locator('#user').fill(user)
	await page.locator('#password').fill(PASSWORD)
	await page.locator('button[type="submit"]').click()
	await expect(field(page)).toBeVisible()
}

async function add(page: Page, text: string) {
	await field(page).fill(text)
	await field(page).press('Enter')
}

/** Coming back to the app fetches the news, without waiting for the next poll */
async function comeBack(page: Page) {
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

async function offlineReady(page: Page) {
	await expect.poll(() => page.evaluate(async (path) => navigator.serviceWorker.controller !== null
		&& await caches.match(new URL(path, location.href).href) !== undefined, PAGE)).toBe(true)
}

test.beforeEach(async ({ browser }) => {
	await reset(browser, 'anna')
	await reset(browser, 'ben')
})

test('adds, ticks and clears items', async ({ page }) => {
	const errors: string[] = []
	page.on('pageerror', ({ message }) => errors.push(message))
	page.on('console', (message) => message.type() === 'error' && message.text().includes('Content Security Policy') && errors.push(message.text()))
	await signIn(page, 'ben')
	await expect(page.getByText('Nothing to buy')).toBeVisible()

	await add(page, '2 kg potatoes')
	await add(page, 'Milk')
	await add(page, 'Screwdriver')
	await expect(group(page, 'Fruit and vegetables')).toContainText('Potatoes 2 kg')
	await expect(group(page, 'Dairy and eggs')).toContainText('Milk')
	await expect(group(page, 'Other')).toContainText('Screwdriver')

	await page.getByText('Milk', { exact: true }).click()
	await expect(group(page, 'In the trolley (1)')).toContainText('Milk')
	await page.reload()
	await expect(group(page, 'In the trolley (1)')).toContainText('Milk')
	await page.getByRole('button', { name: 'Clear' }).click()
	await expect(page.getByText('Milk', { exact: true })).toHaveCount(0)
	await expect(page.getByText('Potatoes')).toBeVisible()
	expect(errors).toEqual([])
})

test('edits an item and remembers its category', async ({ page }) => {
	await signIn(page, 'ben')
	await add(page, 'Birdseed')
	await page.getByRole('button', { name: 'Edit Birdseed' }).click()
	await page.getByLabel('Amount (optional)').fill('1 bag')
	await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Household and care' })
	await page.getByRole('button', { name: 'Done', exact: true }).click()
	await expect(group(page, 'Household and care')).toContainText('Birdseed 1 bag')

	await page.getByRole('button', { name: 'Edit Birdseed' }).click()
	await page.getByRole('button', { name: 'Remove item' }).click()
	await expect(page.getByText('Birdseed')).toHaveCount(0)
	await add(page, 'birdseed')
	await expect(group(page, 'Household and care')).toContainText('Birdseed')
})

test('changes the store order', async ({ page }) => {
	await signIn(page, 'ben')
	await add(page, 'Apples')
	await add(page, 'Bread')
	const headings = page.locator('section h3')
	await expect(headings).toHaveText(['Fruit and vegetables', 'Bread and bakery'])
	await page.getByRole('button', { name: 'Change store order' }).click()
	await page.getByRole('button', { name: 'Move Bread and bakery up' }).click()
	await expect(headings).toHaveText(['Bread and bakery', 'Fruit and vegetables'])
	await page.reload()
	await expect(headings).toHaveText(['Bread and bakery', 'Fruit and vegetables'])
	await page.getByRole('button', { name: 'Change store order' }).click()
	await page.getByRole('button', { name: 'Move Bread and bakery down' }).click()
	await expect(headings).toHaveText(['Fruit and vegetables', 'Bread and bakery'])
})

test('is in German for German accounts', async ({ page }) => {
	await signIn(page, 'anna')
	await expect(page.getByRole('heading', { name: 'Einkaufsliste' })).toBeVisible()
	await add(page, '500 g Hackfleisch')
	await expect(group(page, 'Fleisch und Fisch')).toContainText('Hackfleisch 500 g')
})

test('brings changes to another device', async ({ browser }) => {
	const [phone, laptop] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()]
	await signIn(phone, 'ben')
	await signIn(laptop, 'ben')
	await add(phone, 'Milk')
	await expect(phone.getByText('Milk', { exact: true })).toBeVisible()
	await expect(async () => {
		await comeBack(laptop)
		await expect(laptop.getByText('Milk', { exact: true })).toBeVisible({ timeout: 1000 })
	}).toPass()
})

test('works offline, also after a restart', async ({ browser }) => {
	const shop = await browser.newContext()
	const phone = await shop.newPage()
	const laptop = await (await browser.newContext()).newPage()
	await signIn(phone, 'ben')
	await add(phone, 'Milk')
	await add(phone, 'Bread')
	await offlineReady(phone)

	await shop.setOffline(true)
	await phone.reload()
	await expect(phone.getByText('Bread', { exact: true })).toBeVisible()
	await phone.getByText('Milk', { exact: true }).click()
	await add(phone, '3 apples')
	await expect(phone.getByRole('status').filter({ hasText: /^Offline, \d changes to send$/ })).toBeVisible()
	await phone.reload()
	await expect(group(phone, 'In the trolley (1)')).toContainText('Milk')
	await expect(group(phone, 'Fruit and vegetables')).toContainText('Apples 3')

	// In the meantime at home
	await signIn(laptop, 'ben')
	await add(laptop, 'Butter')

	await shop.setOffline(false)
	await comeBack(phone)
	await expect(phone.getByText('Butter', { exact: true })).toBeVisible()
	await expect(phone.getByText('Offline')).toHaveCount(0)
	await comeBack(laptop)
	await expect(group(laptop, 'In the trolley (1)')).toContainText('Milk')
	await expect(group(laptop, 'Fruit and vegetables')).toContainText('Apples 3')
})

test('keeps unsent changes when the session ends', async ({ page, context }) => {
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.setOffline(true)
	await add(page, 'Milk')
	await expect(page.getByText('Offline, 1 change to send')).toBeVisible()
	await context.clearCookies()
	await context.setOffline(false)

	// Nextcloud notices the ended session and opens the login page by itself
	await page.waitForURL(/\/login/)
	await page.locator('#user').fill('ben')
	await page.locator('#password').fill(PASSWORD)
	await page.locator('button[type="submit"]').click()
	await expect(page.getByText('Milk', { exact: true })).toBeVisible()
	await expect(async () => {
		const answer = await context.request.post(SYNC, { data: {}, headers: headers('ben') })
		expect((await answer.json()).ocs.data.items.filter((item: { deleted: boolean }) => !item.deleted)).toMatchObject([{ name: 'Milk' }])
	}).toPass()
})

test('loses nothing when many devices send at once', async ({ browser }) => {
	const context = await browser.newContext({ extraHTTPHeaders: headers('ben') })
	const start = (await (await context.request.post(SYNC, { data: {} })).json()).ocs.data
	const ids = Array.from({ length: 20 }, () => crypto.randomUUID())
	const answers = await Promise.all(ids.map(async (id) => {
		const response = await context.request.post(SYNC, { data: { household: start.household, since: start.revision, changes: [{ type: 'item', id, fields: { name: id } }, { type: 'item', id: ids[0], fields: { name: 'same', amount: id } }] } })
		expect(response.status()).toBe(200)
		return (await response.json()).ocs.data
	}))
	expect(new Set(answers.map(({ revision }) => revision)).size).toBeGreaterThan(1)

	// Whoever continues from any of the answers must end up with everything
	for (const answer of answers) {
		const rest = (await (await context.request.post(SYNC, { data: { household: start.household, since: answer.revision } })).json()).ocs.data
		const known = new Set([...answer.items, ...rest.items].map(({ id }) => id))
		expect(ids.filter((id) => !known.has(id))).toEqual([])
	}
})

test('needs an account', async ({ request }) => {
	const response = await request.post(SYNC, { data: {}, headers: { 'OCS-APIRequest': 'true' } })
	expect(response.status()).toBe(401)
})
