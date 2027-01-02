/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { api, offlineReady, PAGE, PASSWORD, reset, signIn, SYNC } from './helpers.ts'

const RECIPE = '**/apps/mahlzeit/api/v1/recipe'
const SOUP = { title: 'Leek soup', ingredients: ['2 leeks', '250 g flour'], servings: '4 servings', url: 'https://example.com/soup?a=1&b=käse@home' }
const SOUP_ADDRESS = new URL(SOUP.url).href
/** Chrome on Android sends the title of the page, and the link as text */
const SHARED = `${PAGE}?${new URLSearchParams({ title: 'Leek soup | Example', text: `Look: ${SOUP.url}` })}`

const sidebar = (page: Page) => page.locator('#app-sidebar-vue')
const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const link = (page: Page) => page.getByLabel(/^Recipe link/)
const addToPlan = (page: Page) => sidebar(page).getByRole('button', { name: 'Add to plan' })
const dishes = (page: Page) => page.locator('.dish')

/** The browser of the tests shows tabs, sharing only opens an installed app */
async function pretendInstalled(page: Page) {
	await page.addInitScript(() => {
		const original = window.matchMedia.bind(window)
		window.matchMedia = (query) => original(query.replace('display-mode: browser', 'display-mode: standalone'))
	})
}

/** Answers for the server and counts the requests */
async function answer(page: Page) {
	const urls: string[] = []
	await page.route(RECIPE, (route) => {
		urls.push(route.request().postDataJSON().url)
		return route.fulfill({ json: { ocs: { meta: {}, data: { ...SOUP, url: SOUP_ADDRESS } } } })
	})
	return urls
}

const savedDishes = async (browser: Parameters<typeof api>[0]) => (await api(browser, 'ben', 'POST', 'sync', {})).dishes.filter(({ day, deleted }: { day: string, deleted: boolean }) => day !== '' && !deleted)
function today(page: Page, count = 0) {
	return page.evaluate((days) => {
		const date = new Date()
		date.setDate(date.getDate() + days)
		return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
	}, count)
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('a shared link becomes a dish on the next free day', async ({ page, browser }) => {
	const urls = await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	const [first, second, third] = [await today(page), await today(page, 1), await today(page, 2)]
	// From another device, so this one only knows after the sync
	await api(browser, 'ben', 'POST', 'sync', { changes: [{ type: 'dish', id: crypto.randomUUID(), fields: { title: 'Pizza', day: first, position: 1 } }] })

	await page.goto(SHARED)
	await expect(title(page)).toHaveValue('Leek soup')
	await expect(link(page)).toHaveValue(SOUP_ADDRESS)
	await expect(page.getByLabel('Ingredients (optional), one per line')).toHaveValue(SOUP.ingredients.join('\n'))
	await expect(page.getByLabel('Day', { exact: true })).toHaveValue(second)
	expect(new URL(page.url()).search).toBe('')
	expect(urls).toEqual([SOUP_ADDRESS])
	expect(await savedDishes(browser)).toHaveLength(1)

	await page.getByLabel('Day', { exact: true }).selectOption(third)
	await addToPlan(page).click()
	await expect(dishes(page)).toHaveText(['Pizza', 'Leek soup'])
	await expect.poll(async () => (await savedDishes(browser)).find((dish: { title: string }) => dish.title === 'Leek soup')).toMatchObject({ day: third, url: SOUP_ADDRESS, ingredients: SOUP.ingredients.join('\n') })

	await page.reload()
	await expect(dishes(page)).toHaveText(['Pizza', 'Leek soup'])
	await expect(sidebar(page)).toHaveCount(0)
	expect(urls).toHaveLength(1)
})

test('nothing is saved by a reload, by leaving or by closing', async ({ page, browser }) => {
	await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	for (const leave of [
		() => page.reload(),
		() => page.goto('about:blank').then(() => page.goto(PAGE)),
		() => sidebar(page).getByRole('button', { name: 'Close' }).click(),
	]) {
		await page.goto(SHARED)
		await expect(title(page)).toHaveValue('Leek soup')
		await leave()
		await expect(page.locator('.day').first()).toBeVisible()
		await expect(sidebar(page)).toHaveCount(0)
		await expect(dishes(page)).toHaveCount(0)
	}
	expect(await savedDishes(browser)).toEqual([])
})

test('a link in a tab loads nothing without a tap', async ({ page }) => {
	const urls = await answer(page)
	await signIn(page, 'ben')
	await page.goto(SHARED)
	await expect(link(page)).toHaveValue(SOUP_ADDRESS)
	await expect(title(page)).toHaveValue('Leek soup | Example')
	await page.waitForLoadState('networkidle')
	expect(urls).toEqual([])
	await sidebar(page).getByRole('button', { name: 'Load recipe' }).click()
	await expect(title(page)).toHaveValue('Leek soup')
	expect(urls).toEqual([SOUP_ADDRESS])
})

test('text without a link becomes the title', async ({ page }) => {
	const urls = await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	await page.goto(`${PAGE}?${new URLSearchParams({ text: 'Pizza\nwith olives' })}`)
	await expect(title(page)).toHaveValue('Pizza with olives')
	await expect(link(page)).toHaveValue('')
	await addToPlan(page).click()
	await expect(dishes(page)).toHaveText(['Pizza with olives'])
	expect(urls).toEqual([])

	// Nothing usable
	await page.goto(`${PAGE}?text=%20&url=`)
	await expect(dishes(page)).toHaveText(['Pizza with olives'])
	await expect(sidebar(page)).toHaveCount(0)
	expect(new URL(page.url()).search).toBe('')
})

test('works without a connection and keeps the link out of the cache', async ({ page, context }) => {
	const urls = await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	await offlineReady(page)
	await page.goto(SHARED)
	await expect(title(page)).toHaveValue('Leek soup')
	await sidebar(page).getByRole('button', { name: 'Close' }).click()

	await page.unroute(RECIPE)
	await context.setOffline(true)
	await page.goto(SHARED)
	await expect(title(page)).toHaveValue('Leek soup | Example')
	await expect(link(page)).toHaveValue(SOUP_ADDRESS)
	await expect(sidebar(page)).toContainText('Importing recipes needs a connection.')
	await addToPlan(page).click()
	await expect(dishes(page)).toHaveText(['Leek soup | Example'])
	await page.reload()
	await expect(dishes(page)).toHaveText(['Leek soup | Example'])
	await context.setOffline(false)
	expect(urls).toHaveLength(1)

	const cached = await page.evaluate(async () => {
		const contents: string[] = []
		for (const name of await caches.keys()) {
			const cache = await caches.open(name)
			for (const request of await cache.keys()) {
				contents.push(request.url, await (await cache.match(request))!.text())
			}
		}
		return contents
	})
	expect(cached.length).toBeGreaterThan(2)
	expect(cached.filter((content) => /example\.com(\/|%2F)soup/i.test(content))).toEqual([])
})

async function signInAgain(page: Page) {
	await page.waitForURL(/\/login/)
	await page.locator('#user').fill('ben')
	await page.locator('#password').fill(PASSWORD)
	await page.locator('button[type="submit"]').click()
}

test('the login leads back to the shared link', async ({ page, context }) => {
	await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	await offlineReady(page)
	await context.clearCookies()
	await page.goto(SHARED)
	await signInAgain(page)
	await expect(title(page)).toHaveValue('Leek soup')
	await expect(link(page)).toHaveValue(SOUP_ADDRESS)
	expect(new URL(page.url()).search).toBe('')
})

test('the login leads back also if the page came from the cache', async ({ page, context }) => {
	await answer(page)
	await pretendInstalled(page)
	await signIn(page, 'ben')
	await offlineReady(page)
	// A weak signal: the page does not arrive, what comes later does
	await context.setOffline(true)
	await page.route(`**${SYNC}`, async (route) => {
		await context.clearCookies()
		await context.setOffline(false)
		await route.continue()
	}, { times: 1 })
	await page.goto(SHARED)
	await signInAgain(page)
	await expect(link(page)).toHaveValue(SOUP_ADDRESS)
	await expect(title(page)).toHaveValue('Leek soup')
	expect(new URL(page.url()).search).toBe('')
})

test('Chrome accepts the manifest', async ({ page }) => {
	await signIn(page, 'ben')
	const session = await page.context().newCDPSession(page)
	const start = new URL(PAGE, page.url()).href
	const { url, errors, data, manifest } = await session.send('Page.getAppManifest')
	expect(new URL(url).pathname).toBe(`${PAGE}manifest`)
	expect(errors).toEqual([])
	expect(JSON.parse(data!).share_target.action).toBe(start)
	expect(manifest).toMatchObject({ id: start, startUrl: start, scope: start })
	// The tests run in a private window, which never installs anything
	const { installabilityErrors } = await session.send('Page.getInstallabilityErrors')
	expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([])
})
