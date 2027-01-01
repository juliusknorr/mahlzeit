/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, BrowserContext, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { add, api, comeBack, offlineReady, signIn, SYNC } from './helpers.ts'

/** Name of the container that runs notify_push, see scripts/real-time.sh */
const CONTAINER = process.env.NOTIFY_PUSH ?? ''
/** Well below the 20 seconds without push */
const PUSHED = { timeout: 5000 }

test.skip(CONTAINER === '', 'Needs a server with notify_push')
test.describe.configure({ timeout: 180_000 })

const item = (page: Page, name: string) => page.getByText(name, { exact: true })
const unique = () => `Thing ${crypto.randomUUID().slice(0, 8)}`
const docker = (command: string) => execFileSync('docker', [command, CONTAINER])

async function open(browser: Browser, user: string, errors: string[] = []): Promise<{ page: Page, context: BrowserContext }> {
	const context = await browser.newContext()
	const page = await context.newPage()
	page.on('pageerror', ({ message }) => errors.push(message))
	await signIn(page, user)
	return { page, context }
}

/** The connection works and the sync that belongs to it is done */
async function connected(page: Page) {
	await expect.poll(() => page.evaluate(() => (window as { _notify_push_ready?: boolean })._notify_push_ready), { timeout: 90_000 }).toBe(true)
	await comeBack(page)
	await page.waitForLoadState('networkidle')
}

function countRequests(page: Page, url: string) {
	const count = { value: 0 }
	page.on('request', (request) => request.url().includes(url) && count.value++)
	return count
}

test.beforeAll(async ({ browser }) => {
	const { members } = await api(browser, 'ben', 'GET', 'household')
	if (members.length === 1) {
		await api(browser, 'ben', 'POST', 'household/invited', { userId: 'anna' })
		const { invitations } = await api(browser, 'anna', 'GET', 'household')
		await api(browser, 'anna', 'POST', `invitations/${invitations[0].id}`)
	}
})

test.afterAll(async ({ browser }) => {
	await api(browser, 'anna', 'DELETE', 'household')
})

test('shows a change on the other device at once, with one request for the sender', async ({ browser }) => {
	const errors: string[] = []
	const [{ page: phone }, { page: laptop }] = [await open(browser, 'ben', errors), await open(browser, 'anna', errors)]
	await connected(phone)
	await connected(laptop)
	const sent = countRequests(phone, SYNC)
	const received = countRequests(laptop, SYNC)
	const delays: number[] = []
	for (let i = 0; i < 10; i++) {
		const name = unique()
		const start = Date.now()
		await add(phone, name)
		await expect(item(laptop, name)).toBeVisible(PUSHED)
		delays.push(Date.now() - start)
		await phone.waitForTimeout(500)
	}
	console.log(`Delay in ms: ${delays.join(', ')}. Requests: sender ${sent.value}, receiver ${received.value}`)
	// A poll may fall into the test
	expect(sent.value).toBeLessThanOrEqual(11)
	expect(received.value).toBeLessThanOrEqual(11)
	expect(errors).toEqual([])
})

test('keeps working when notify_push stops, and uses it again when it is back', async ({ browser }) => {
	const errors: string[] = []
	const [{ page: phone }, { page: laptop }] = [await open(browser, 'ben', errors), await open(browser, 'anna', errors)]
	await connected(phone)
	await connected(laptop)
	const attempts = countRequests(laptop, 'notify_push/pre_auth')
	docker('stop')
	try {
		const stopped = Date.now()
		for (let i = 0; i < 2; i++) {
			const name = unique()
			const start = Date.now()
			await add(phone, name)
			await expect(item(laptop, name)).toBeVisible({ timeout: 30_000 })
			console.log(`Without notify_push: ${Date.now() - start} ms`)
		}
		console.log(`${attempts.value} attempts to connect in ${Math.round((Date.now() - stopped) / 1000)} s`)
	} finally {
		docker('start')
	}
	await connected(laptop)
	const name = unique()
	await add(phone, name)
	await expect(item(laptop, name)).toBeVisible(PUSHED)
	expect(errors).toEqual([])
})

test('connects after a start without a connection', async ({ browser }) => {
	const { page: phone, context } = await open(browser, 'ben')
	const { page: laptop } = await open(browser, 'anna')
	await offlineReady(phone)
	await context.setOffline(true)
	await phone.reload()
	await expect(phone.getByText('Offline')).toBeVisible()
	await context.setOffline(false)
	await connected(phone)
	const name = unique()
	await add(laptop, name)
	await expect(item(phone, name)).toBeVisible(PUSHED)
})

test('shows an invitation at once', async ({ browser }) => {
	await api(browser, 'anna', 'DELETE', 'household')
	const { page } = await open(browser, 'anna')
	await connected(page)
	await api(browser, 'ben', 'POST', 'household/invited', { userId: 'anna' })
	await expect(page.getByRole('button', { name: 'Annehmen' })).toBeVisible(PUSHED)
	await api(browser, 'ben', 'DELETE', 'household/invited/anna')
	await expect(page.getByRole('button', { name: 'Annehmen' })).toHaveCount(0, PUSHED)
})
