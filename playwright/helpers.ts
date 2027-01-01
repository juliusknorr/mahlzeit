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

/** Empties list and week of an account, so every test starts the same */
export async function reset(browser: Browser, user: string) {
	const context = await browser.newContext({ extraHTTPHeaders: headers(user) })
	const { ocs } = await (await context.request.post(SYNC, { data: {} })).json()
	const remove = (type: string, rows: { id: string, deleted: boolean }[]) => rows.filter(({ deleted }) => !deleted).map(({ id }) => ({ type, id, fields: { deleted: true } }))
	await context.request.post(SYNC, { data: { changes: [...remove('item', ocs.data.items), ...remove('dish', ocs.data.dishes)].slice(0, 200) } })
	await context.close()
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
