/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect } from '@playwright/test'

export const PASSWORD = process.env.TEST_PASSWORD ?? 'Test-Pass-123'
export const PAGE = process.env.PRETTY_URLS ? '/apps/mahlzeit/' : '/index.php/apps/mahlzeit/'
export const SYNC = '/ocs/v2.php/apps/mahlzeit/api/v1/sync'

export const field = (page: Page) => page.getByLabel(/^(Add an item|Artikel hinzufügen)$/)
export const group = (page: Page, name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) })

/** Empties list, week and pantry of an account, removes its shops and what it has bought, so every test starts the same */
export async function reset(browser: Browser, user: string) {
	const context = await browser.newContext({ extraHTTPHeaders: headers(user) })
	const { ocs } = await (await context.request.post(SYNC, { data: {} })).json()
	const changes = [
		...ocs.data.items.filter((item: { deleted: boolean, done: boolean }) => !item.deleted || item.done).map(({ id }: { id: string }) => ({ type: 'item', id, fields: { deleted: true, done: false } })),
		...ocs.data.dishes.filter((dish: { deleted: boolean }) => !dish.deleted).map(({ id }: { id: string }) => ({ type: 'dish', id, fields: { deleted: true } })),
		...ocs.data.shops.filter((shop: { deleted: boolean }) => !shop.deleted).map(({ id }: { id: string }) => ({ type: 'shop', id, fields: { deleted: true } })),
		...['places', 'products', 'barcodes', 'stock'].flatMap((table) => ocs.data[table].filter((row: { deleted: boolean }) => !row.deleted)
			.map(({ id }: { id: string }) => ({ type: table.replace(/s$/, ''), id, fields: { deleted: true } }))),
		...ocs.data.settings.map(({ id }: { id: string }) => ({ type: 'setting', id, fields: { value: '' } })),
	]
	// The server takes 200 changes at once
	for (let start = 0; start < changes.length; start += 200) {
		await context.request.post(SYNC, { data: { changes: changes.slice(start, start + 200) } })
	}
	await context.close()
}

/** The newest of each title as a change that puts it into the collection, like the app does when somebody is done with a dish */
export function collected<T extends { title: string }>(dishes: T[]) {
	return [...new Map(dishes.map((dish) => [dish.title.toLowerCase(), dish])).values()]
		.map((fields) => ({ type: 'dish', id: crypto.randomUUID(), fields: { ...fields, day: '', position: 0 } }))
}

export function headers(user: string) {
	return { 'OCS-APIRequest': 'true', Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${user}:${PASSWORD}`).toString('base64')}` }
}

export async function signIn(page: Page, user: string) {
	await page.goto(PAGE)
	await page.locator('#user').fill(user)
	await page.locator('#password').fill(PASSWORD)
	// Without the categories of the first sync everything would land under "Other"
	const synced = page.waitForResponse((response) => response.url().includes(SYNC))
	await page.locator('button[type="submit"]').click()
	await synced
	await expect(field(page)).toBeVisible()
}

export async function add(page: Page, text: string) {
	await field(page).fill(text)
	await field(page).press('Enter')
}

/** Coming back to the app fetches the news, without waiting for the next poll */
export async function comeBack(page: Page) {
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

export async function offlineReady(page: Page) {
	await expect.poll(() => page.evaluate(async (path) => navigator.serviceWorker.controller !== null
		&& await caches.match(new URL(path, location.href).href) !== undefined, PAGE)).toBe(true)
}

/** Calls the API of the app as an account, without a browser session */
export async function api(browser: Browser, user: string, method: string, path: string, data?: object) {
	const context = await browser.newContext({ extraHTTPHeaders: headers(user) })
	const response = await context.request.fetch(`/ocs/v2.php/apps/mahlzeit/api/v1/${path}`, { method, data })
	expect(response.status()).toBe(200)
	const { ocs } = await response.json()
	await context.close()
	return ocs.data
}
