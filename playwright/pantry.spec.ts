/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { add, api, comeBack, group, offlineReady, PASSWORD, reset, signIn } from './helpers.ts'

const CODE = '4062139009954'
const VIDEO = join(tmpdir(), 'mahlzeit-barcode.y4m')

/** A video for the fake camera of Chromium that shows nothing but this EAN-13 */
function film(code: string): Buffer {
	const left = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
	const parity = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'][Number(code[0])]!
	const right = (digit: string) => [...left[Number(digit)]!].map((bit) => bit === '1' ? '0' : '1').join('')
	const bars = '101'
		+ [...code.slice(1, 7)].map((digit, index) => parity[index] === 'L' ? left[Number(digit)] : [...right(digit)].reverse().join('')).join('')
		+ '01010' + [...code.slice(7)].map(right).join('') + '101'
	const [width, height, bar] = [640, 480, 4]
	const start = (width - bars.length * bar) / 2
	const row = Buffer.alloc(width, 235)
	const light = Buffer.from(row)
	;[...bars].forEach((bit, index) => bit === '1' && row.fill(16, start + index * bar, start + (index + 1) * bar))
	const picture = Buffer.concat([
		Buffer.from('FRAME\n'),
		...Array.from({ length: height }, (_, y) => y > 100 && y < 380 ? row : light),
		Buffer.alloc(width * height / 2, 128),
	])
	return Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`), picture, picture])
}
writeFileSync(VIDEO, film(CODE))

test.use({
	permissions: ['camera'],
	launchOptions: {
		executablePath: process.env.CHROMIUM,
		args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${VIDEO}`],
	},
})

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true })
const sidebar = (page: Page) => page.getByRole('complementary')
const close = (page: Page) => sidebar(page).getByRole('button', { name: 'Close sidebar' }).click()
const count = (page: Page, place: string, name: string) => group(page, place).getByRole('listitem').filter({ hasText: name }).locator('.stock__count')

async function turnOn(page: Page) {
	await page.getByRole('button', { name: 'Household', exact: true }).click()
	await sidebar(page).getByText('Keep a pantry').click()
	await close(page)
	await tab(page, 'Pantry').click()
}

/** Never the real one, tests must not depend on it */
const NAMES = '**/apps/mahlzeit/api/v1/barcodes/*'
const unknown = { status: 404, json: { ocs: { meta: {}, data: [] } } }

test.beforeEach(async ({ browser, context }) => {
	await reset(browser, 'ben')
	await context.route(NAMES, (route) => route.fulfill(unknown))
})
test.afterAll(({ browser }) => reset(browser, 'ben'))

test('scans what was bought and what is empty', async ({ page }) => {
	const errors: string[] = []
	page.on('pageerror', ({ message }) => errors.push(message))
	page.on('console', (message) => message.type() === 'error' && message.text().includes('Content Security Policy') && errors.push(message.text()))
	await signIn(page, 'ben')
	await expect(page.getByRole('button', { name: 'Pantry' })).toHaveCount(0)
	await add(page, 'Chickpeas')
	await turnOn(page)

	// The camera finds the barcode by itself, it is new
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await sidebar(page).getByLabel('Goes to').selectOption('Cellar')
	await expect(sidebar(page).getByText(`New barcode ${CODE}. What is it?`)).toBeVisible()
	await expect(sidebar(page).getByText('No name found, please enter one.')).toBeVisible()
	await sidebar(page).getByLabel('Name').fill('chickpeas')
	await sidebar(page).getByRole('button', { name: 'Save' }).click()
	await expect(sidebar(page).getByRole('status')).toContainText('chickpeas: 1 in Cellar · Taken off the list')
	// Still in the picture, but counted once
	await page.waitForTimeout(2000)
	await expect(count(page, 'Cellar', 'chickpeas')).toHaveText('1')
	await close(page)

	await page.getByRole('button', { name: 'Scan empty' }).click()
	await expect(sidebar(page).getByRole('status')).toContainText('chickpeas: 0 in Cellar · Now on the list')
	await close(page)
	await tab(page, 'Week and list').click()
	await expect(page.getByRole('checkbox', { name: 'chickpeas' })).toBeVisible()
	await tab(page, 'Dishes').click()
	await expect(page.getByRole('heading', { name: 'Dishes' })).toBeVisible()
	await expect(page.getByRole('heading', { name: 'Shopping list' })).toBeVisible()
	await tab(page, 'Week and list').click()
	await expect(page.getByRole('heading', { name: 'Week', exact: true })).toBeVisible()
	expect(errors).toEqual([])
})

test('several packs with one scan', async ({ page }) => {
	await signIn(page, 'ben')
	await turnOn(page)
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await sidebar(page).getByLabel('Name').fill('Beans')
	await sidebar(page).getByRole('button', { name: 'Save' }).click()
	const packs = sidebar(page).getByRole('spinbutton', { name: 'How many packs?' })
	await expect(packs).toHaveValue('1')
	await packs.fill('12')
	// The pack is still in front of the camera
	await page.waitForTimeout(2000)
	await packs.press('Enter')
	await expect(sidebar(page).getByRole('status').filter({ hasText: 'Beans' })).toContainText('Beans: 12 in Kitchen')
	await sidebar(page).getByRole('button', { name: 'One less' }).click()
	await expect(count(page, 'Kitchen', 'Beans')).toHaveText('11')
	await close(page)

	await page.getByRole('button', { name: 'Scan empty' }).click()
	await expect(packs).toHaveValue('1')
	await packs.fill('50')
	await packs.press('Enter')
	await expect(packs).toHaveValue('1')
	await packs.fill('11')
	await packs.press('Enter')
	await expect(sidebar(page).getByText('Beans: 0 in Kitchen · Now on the list')).toBeVisible()
	await sidebar(page).getByRole('button', { name: 'Undo' }).click()
	await expect(count(page, 'Kitchen', 'Beans')).toHaveText('11')
})

test('a question is not lost when the next pack comes', async ({ page, browser }) => {
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'setting', id: 'pantry', fields: { value: 'on' } },
		{ type: 'setting', id: 'empty', fields: { value: 'ask' } },
		{ type: 'place', id: 'kitchen', fields: { name: 'Kitchen', deleted: false } },
		...['Salt', 'Rice'].flatMap((name) => [
			{ type: 'product', id: `ask-${name}`, fields: { name, deleted: false } },
			{ type: 'stock', id: `ask-${name}-kitchen`, fields: { productId: `ask-${name}`, placeId: 'kitchen', count: 3, level: 2, deleted: false } },
		]),
		{ type: 'barcode', id: '40099996', fields: { productId: 'ask-Salt', deleted: false } },
		{ type: 'barcode', id: CODE, fields: { productId: 'ask-Rice', deleted: false } },
	] })
	// The camera starts when the test says so
	await page.addInitScript(() => {
		const media = navigator.mediaDevices
		const open = media.getUserMedia.bind(media)
		media.getUserMedia = async (options) => {
			await new Promise((resolve) => document.addEventListener('show-pack', resolve, { once: true }))
			return open(options)
		}
	})
	await signIn(page, 'ben')
	await tab(page, 'Pantry').click()
	await page.getByRole('button', { name: 'Scan empty' }).click()
	await expect(page.getByRole('heading', { name: 'Scan' })).toBeFocused()
	await sidebar(page).getByLabel('Number below the bars').fill('40099996')
	await sidebar(page).getByLabel('Number below the bars').press('Enter')
	await sidebar(page).getByRole('spinbutton').fill('3')
	await page.evaluate(() => document.dispatchEvent(new Event('show-pack')))
	await expect(sidebar(page).getByText('Salt is running out. Put it on the list?')).toBeVisible()
	await expect(count(page, 'Kitchen', 'Rice')).toHaveText('3')
	await sidebar(page).getByRole('button', { name: 'Yes', exact: true }).click()
	await expect(sidebar(page).getByText('Salt · Now on the list')).toBeVisible()

	// Neither when somebody goes on with the shopping. Like Safari, which leaves the focus in the field
	const errors: string[] = []
	page.on('pageerror', ({ message }) => errors.push(message))
	await page.evaluate(() => document.addEventListener('mousedown', (event) => event.preventDefault()))
	await api(browser, 'ben', 'POST', 'sync', { changes: [{ type: 'stock', id: 'ask-Salt-kitchen', fields: { count: 3, level: 2 } }, { type: 'setting', id: 'empty', fields: { value: 'ask' } }] })
	await expect(async () => {
		await comeBack(page)
		await expect(count(page, 'Kitchen', 'Salt')).toHaveText('3', { timeout: 1000 })
	}).toPass()
	await sidebar(page).getByRole('button', { name: 'Was bought' }).click()
	await sidebar(page).getByLabel('Number below the bars').fill('40099996')
	await sidebar(page).getByLabel('Number below the bars').press('Enter')
	await sidebar(page).getByRole('spinbutton').fill('5')
	await sidebar(page).getByRole('button', { name: 'Is empty' }).click()
	await expect(count(page, 'Kitchen', 'Salt')).toHaveText('8')
	expect(errors).toEqual([])
})

test('suggests a name for a new barcode', async ({ page }) => {
	let answer = () => {}
	const waiting = new Promise<void>((resolve) => (answer = resolve))
	const asked: string[] = []
	await page.route(NAMES, async (route) => {
		asked.push(route.request().url().split('/').pop()!)
		await waiting
		await route.fulfill({ json: { ocs: { meta: {}, data: { name: 'Iced tea' } } } })
	})
	await signIn(page, 'ben')
	await turnOn(page)
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await expect(sidebar(page).getByText('Looking for the name')).toBeVisible()
	answer()
	await expect(sidebar(page).getByLabel('Name')).toHaveValue('Iced tea')
	await expect(sidebar(page).getByRole('link', { name: /Open Food Facts/ })).toHaveAttribute('href', `https://world.openfoodfacts.org/product/${CODE}`)
	await sidebar(page).getByRole('button', { name: 'Clear' }).click()
	await expect(sidebar(page).getByLabel('Name')).toBeFocused()
	await sidebar(page).getByLabel('Name').fill('Tea')
	await sidebar(page).getByRole('button', { name: 'Save' }).click()
	await expect(count(page, 'Kitchen', 'Tea')).toHaveText('1')
	expect(asked).toEqual([CODE])

	// Switched off, nobody is asked
	await close(page)
	await page.getByRole('button', { name: 'Tea', exact: true }).click()
	await sidebar(page).getByRole('button', { name: `Remove ${CODE}` }).click()
	await close(page)
	await page.getByRole('button', { name: 'Set up the pantry' }).click()
	await sidebar(page).getByText('Suggest names from Open Food Facts').click()
	await close(page)
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await expect(sidebar(page).getByLabel('Name')).toHaveValue('')
	expect(asked).toEqual([CODE])
})

test('a late name never replaces anything', async ({ page }) => {
	const [other, third] = ['4002051621445', '4069365807484']
	await page.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'))
	})
	const answers: { code: string, send(name: string): Promise<void> }[] = []
	await page.route(NAMES, (route) => {
		answers.push({ code: route.request().url().split('/').pop()!, send: (name) => route.fulfill({ json: { ocs: { meta: {}, data: { name } } } }) })
	})
	const enter = async (code: string) => {
		const before = answers.length
		await sidebar(page).getByLabel('Number below the bars').fill(code)
		await sidebar(page).getByLabel('Number below the bars').press('Enter')
		await expect.poll(() => answers.length).toBe(before + 1)
	}
	const name = sidebar(page).getByLabel('Name')
	await signIn(page, 'ben')
	await turnOn(page)
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await expect(page.getByRole('heading', { name: 'Scan' })).toBeFocused()

	// Somebody types faster
	await enter(other)
	await name.fill('My t')
	await answers[0]!.send('Iced tea')
	await expect(sidebar(page).getByText('Looking for the name')).toHaveCount(0)
	await expect(name).toHaveValue('My t')

	// The next one, then the answer for the one before
	await enter(third)
	await enter(other)
	await answers[1]!.send('Too late')
	await sidebar(page).getByRole('button', { name: 'Cancel' }).click()
	await enter(other)
	await answers[2]!.send('Too late as well')
	await page.waitForTimeout(300)
	await expect(name).toHaveValue('')
	await expect(sidebar(page).getByText('Looking for the name')).toBeVisible()
	await answers[3]!.send('Iced tea')
	await expect(name).toHaveValue('Iced tea')
	// Selected, so typing replaces it
	await page.keyboard.type('Tea')
	await expect(name).toHaveValue('Tea')
	await expect(sidebar(page).getByRole('link', { name: /Open Food Facts/ })).toHaveCount(0)
	expect(answers.map(({ code }) => code)).toEqual([other, third, other, other])

	// From the scales of a shop
	await sidebar(page).getByRole('button', { name: 'Cancel' }).click()
	await sidebar(page).getByLabel('Number below the bars').fill('2000000000008')
	await sidebar(page).getByLabel('Number below the bars').press('Enter')
	await expect(name).toBeVisible()
	expect(answers).toHaveLength(4)
})

test('takes the number when there is no camera, and asks which place', async ({ page }) => {
	await page.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'))
	})
	await signIn(page, 'ben')
	await turnOn(page)
	await page.getByLabel('Find or add').fill('Rice')
	await page.getByLabel('Find or add').press('Enter')
	await expect(count(page, 'Kitchen', 'Rice')).toHaveText('1')
	await page.getByRole('button', { name: 'Rice', exact: true }).click()
	await sidebar(page).getByRole('button', { name: 'One Rice more in Freezer' }).click()
	await close(page)

	await page.getByRole('button', { name: 'Scan empty' }).click()
	await expect(sidebar(page).getByText('The camera does not work here.')).toBeVisible()
	// The sidebar moves the focus to its title when it opens
	await expect(page.getByRole('heading', { name: 'Scan' })).toBeFocused()
	const number = sidebar(page).getByLabel('Number below the bars')
	await number.fill('4062139009955')
	await number.press('Enter')
	await expect(sidebar(page).getByText('This number is not complete or has a typo.')).toBeVisible()
	await number.fill(CODE)
	await number.press('Enter')
	await sidebar(page).getByLabel('Name').fill('ri')
	await sidebar(page).getByRole('option', { name: 'Rice' }).click()
	await sidebar(page).getByRole('button', { name: 'Freezer (1)' }).click()
	await expect(sidebar(page).getByRole('status')).toContainText('Rice: 0 in Freezer')
	await sidebar(page).getByRole('button', { name: 'Undo' }).click()
	await expect(count(page, 'Freezer', 'Rice')).toHaveText('1')
})

test('puts the trolley away', async ({ page, browser }) => {
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'setting', id: 'pantry', fields: { value: 'on' } },
		{ type: 'place', id: 'kitchen', fields: { name: 'Kitchen', position: 1, deleted: false } },
		{ type: 'product', id: 'pantry-milk', fields: { name: 'Milk', placeId: 'kitchen', deleted: false } },
	] })
	await signIn(page, 'ben')
	await add(page, '2 milk')
	await add(page, 'Flowers')
	await page.getByRole('checkbox', { name: 'Milk' }).click()
	await page.getByRole('checkbox', { name: 'Flowers' }).click()
	await page.getByRole('button', { name: 'Put away' }).click()
	await expect(sidebar(page).getByLabel('Place for Milk')).toHaveValue('kitchen')
	await expect(sidebar(page).getByLabel('Packs of Milk')).toHaveValue('2')
	await expect(sidebar(page).getByLabel('Place for Flowers')).toHaveValue('')
	await sidebar(page).getByRole('button', { name: 'Put away' }).click()
	await expect(page.getByText('1 item put away')).toBeVisible()
	await expect(page.getByText(/In the trolley/)).toHaveCount(0)

	// Says so on the list
	await add(page, 'Milk')
	await expect(page.getByRole('checkbox', { name: 'Milk' })).toContainText('2 left: Kitchen')
	await tab(page, 'Pantry').click()
	await expect(count(page, 'Kitchen', 'Milk')).toHaveText('2')
	await expect(page.getByText('Flowers')).toHaveCount(0)
})

test('stays quick with many products', async ({ page, browser }) => {
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'setting', id: 'pantry', fields: { value: 'on' } },
		{ type: 'place', id: 'kitchen', fields: { name: 'Kitchen', deleted: false } },
	] })
	await api(browser, 'ben', 'POST', 'sync', { changes: Array.from({ length: 101 }, (_, index) => `many-${String(index).padStart(3, '0')}`).flatMap((id) => [
		{ type: 'product', id, fields: { name: id, deleted: false } },
		{ type: 'stock', id: `${id}-kitchen`, fields: { productId: id, placeId: 'kitchen', count: 1, level: 2, deleted: false } },
	]).slice(0, 200) })
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'product', id: 'many-100', fields: { name: 'many-100', deleted: false } },
		{ type: 'stock', id: 'many-100-kitchen', fields: { productId: 'many-100', placeId: 'kitchen', count: 1, level: 2, deleted: false } },
	] })
	await signIn(page, 'ben')
	// Only what is on the screen
	await expect(page.getByText('many-000')).toHaveCount(0)
	await tab(page, 'Pantry').click()
	const rows = group(page, 'Kitchen').getByRole('listitem')
	await expect(rows).toHaveCount(100)
	await page.getByLabel('Find or add').fill('many-100')
	await expect(rows).toHaveCount(1)
	await page.getByLabel('Find or add').fill('')
	await page.getByRole('button', { name: 'Show all 101' }).click()
	await expect(rows).toHaveCount(101)
})

test('takes stock of a place', async ({ page, browser }) => {
	test.setTimeout(90_000)
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		{ type: 'setting', id: 'pantry', fields: { value: 'on' } },
		...['kitchen', 'cellar'].map((id, position) => ({ type: 'place', id, fields: { name: id, position, deleted: false } })),
		...['Rice', 'Beans', 'Salt'].flatMap((name) => [
			{ type: 'product', id: `take-${name}`, fields: { name, deleted: false } },
			{ type: 'stock', id: `take-${name}-cellar`, fields: { productId: `take-${name}`, placeId: 'cellar', count: 3, level: 2, deleted: false } },
		]),
		{ type: 'barcode', id: CODE, fields: { productId: 'take-Rice', deleted: false } },
	] })
	await signIn(page, 'ben')
	await tab(page, 'Pantry').click()
	await page.getByRole('button', { name: 'Stocktaking' }).click()
	await sidebar(page).getByLabel('Place').selectOption('cellar')
	await sidebar(page).getByRole('button', { name: '3 Beans is right' }).click()
	await sidebar(page).getByRole('button', { name: 'Count with the scanner' }).click()
	await expect(sidebar(page).getByRole('status')).toContainText('Rice: 1 counted')
	await sidebar(page).getByRole('button', { name: 'Back to stocktaking' }).click()
	await sidebar(page).getByLabel('Something else is here').fill('Honey')
	await sidebar(page).getByLabel('Something else is here').press('Enter')
	await expect(count(page, 'cellar', 'Rice')).toHaveText('3')

	// Nextcloud empties the local storage when the session ends
	await page.context().clearCookies()
	await page.waitForURL(/\/login/, { timeout: 40_000 })
	await page.locator('#user').fill('ben')
	await page.locator('#password').fill(PASSWORD)
	await page.locator('button[type="submit"]').click()
	await page.getByRole('navigation', { name: 'Views' }).waitFor()
	await tab(page, 'Pantry').click()
	await page.getByRole('button', { name: 'Stocktaking' }).click()
	await sidebar(page).getByLabel('Place').selectOption('cellar')
	await sidebar(page).getByRole('button', { name: 'Continue' }).click()
	await expect(sidebar(page).getByText('1 product was not counted')).toBeVisible()
	await sidebar(page).getByText('Is not there any more').click()
	await expect(sidebar(page).getByRole('listitem')).toHaveText([/Honey.*0 → 1/, /Rice.*3 → 1/, /Salt.*3 → 0/])
	await sidebar(page).getByRole('button', { name: 'Save' }).click()
	await expect(page.getByText('3 products corrected')).toBeVisible()
	await expect(count(page, 'cellar', 'Rice')).toHaveText('1')
	await expect(group(page, 'Empty')).toContainText('Salt')
	await expect(group(page, 'Empty')).toContainText('Already on the list')
	await page.getByRole('button', { name: 'Undo' }).click()
	await expect(count(page, 'cellar', 'Salt')).toHaveText('3')

	// Somebody else removes the place, what was chosen for it must not empty the next one
	await api(browser, 'ben', 'POST', 'sync', { changes: [{ type: 'stock', id: 'take-Salt-kitchen', fields: { productId: 'take-Salt', placeId: 'kitchen', count: 4, level: 2, deleted: false } }] })
	await expect(async () => {
		await comeBack(page)
		await expect(count(page, 'kitchen', 'Salt')).toHaveText('4', { timeout: 1000 })
	}).toPass()
	await page.getByRole('button', { name: 'Stocktaking' }).click()
	await sidebar(page).getByLabel('Place').selectOption('cellar')
	await sidebar(page).getByRole('button', { name: 'Continue' }).click()
	await sidebar(page).getByText('Is not there any more').click()
	await api(browser, 'ben', 'POST', 'sync', { changes: [
		...['Rice', 'Beans', 'Salt'].map((name) => ({ type: 'stock', id: `take-${name}-cellar`, fields: { count: 0, level: 0 } })),
		{ type: 'place', id: 'cellar', fields: { deleted: true } },
	] })
	await expect(async () => {
		await comeBack(page)
		await expect(sidebar(page).getByLabel('Place')).toHaveValue('kitchen', { timeout: 1000 })
	}).toPass()
	await sidebar(page).getByRole('button', { name: 'Continue' }).click()
	await expect(sidebar(page).getByText('None')).toBeVisible()
})

test('the household decides how it counts', async ({ page }) => {
	await signIn(page, 'ben')
	await turnOn(page)
	await page.getByRole('button', { name: 'Set up the pantry' }).click()
	await sidebar(page).getByText('Only in stock, low or empty').click()
	await sidebar(page).getByText('Ask every time').click()
	await sidebar(page).getByLabel('New place').fill('Garage')
	await sidebar(page).getByLabel('New place').press('Enter')
	await sidebar(page).getByRole('button', { name: 'Remove Cellar' }).click()
	await close(page)
	await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Kitchen', 'Freezer', 'Garage'])

	await page.getByRole('button', { name: 'Garage', exact: true }).click()
	await page.getByLabel('Find or add').fill('Salt')
	await page.getByLabel('Find or add').press('Enter')
	await page.getByLabel('Salt in Garage').selectOption('Empty')
	await page.getByRole('button', { name: 'Yes', exact: true }).click()
	await expect(group(page, 'Empty')).toContainText('Already on the list')
})

test('scans on a phone without a connection', async ({ browser }) => {
	const context = await browser.newContext({ permissions: ['camera'] })
	const page = await context.newPage()
	await signIn(page, 'ben')
	await turnOn(page)
	await page.setViewportSize({ width: 390, height: 780 })
	await offlineReady(page)
	await expect.poll(() => page.evaluate(async () => (await (await caches.open('mahlzeit-shell')).keys()).some(({ url }) => url.endsWith('.wasm')))).toBe(true)
	await context.setOffline(true)
	await page.reload()
	await page.getByRole('button', { name: 'Scan shopping' }).click()
	await sidebar(page).getByLabel('Name').fill('Beans')
	await sidebar(page).getByRole('button', { name: 'Save' }).click()
	await expect(sidebar(page).getByRole('status')).toContainText('Beans: 1 in Kitchen')
	await close(page)
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

	await context.setOffline(false)
	await expect(async () => {
		await comeBack(page)
		const { stock, barcodes } = await api(browser, 'ben', 'POST', 'sync', {}) as { stock: { count: number, deleted: boolean }[], barcodes: { id: string, deleted: boolean }[] }
		expect(stock.filter(({ deleted }) => !deleted).map((row) => row.count)).toEqual([1])
		expect(barcodes.filter(({ deleted }) => !deleted).map(({ id }) => id)).toEqual([CODE])
	}).toPass()
})
