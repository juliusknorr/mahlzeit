/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { add, api, comeBack, group, offlineReady, reset, signIn } from './helpers.ts'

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

test.beforeEach(({ browser }) => reset(browser, 'ben'))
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
