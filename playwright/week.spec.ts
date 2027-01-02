/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, CDPSession, Locator, Page } from '@playwright/test'

import { devices, expect, test } from '@playwright/test'
import { comeBack, group, headers, offlineReady, PAGE, reset, signIn, SYNC } from './helpers.ts'

const PHONE = { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, userAgent: devices['Pixel 7'].userAgent }
const NEW_YEAR = new Date('2027-01-01T12:00:00')

const day = (page: Page, index: number) => page.locator('.day').nth(index)
const dish = (page: Page, name: string) => page.locator('.dish').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name })

async function addDish(page: Page, index: number, title: string, ingredients = '') {
	await day(page, index).getByRole('button', { name: 'Add a dish on' }).click()
	await expect(page.getByLabel('Dish', { exact: true })).toBeFocused()
	await page.getByLabel('Dish', { exact: true }).fill(title)
	if (ingredients) {
		await page.getByLabel('Ingredients (optional), one per line').fill(ingredients)
	}
	await sidebar(page).getByRole('button', { name: 'Close' }).click()
	await expect(sidebar(page)).toHaveCount(0)
	await expect(day(page, index)).toContainText(title)
}

/** Dishes straight to the server: [day from today, title] */
async function plan(browser: Browser, ...dishes: [number, string][]) {
	const context = await browser.newContext({ extraHTTPHeaders: headers('ben') })
	const text = (offset: number) => new Date(Date.UTC(2027, 0, 1 + offset)).toISOString().slice(0, 10)
	const response = await context.request.post(SYNC, { data: { changes: dishes.map(([offset, title], position) => ({ type: 'dish', id: crypto.randomUUID(), fields: { day: text(offset), title, position } })) } })
	expect(response.ok()).toBe(true)
	await context.close()
}

/** Dishes in the plan, without the collection */
async function savedDishes(page: Page) {
	const { ocs } = await (await page.request.post(SYNC, { data: {}, headers: headers('ben') })).json()
	return (ocs.data.dishes as { title: string, day: string, deleted: boolean, leftoversOf: string }[]).filter(({ day, deleted }) => day !== '' && !deleted)
}

async function center(locator: Locator) {
	const { x, y, width, height } = (await locator.boundingBox())!
	return { x: x + width / 2, y: y + height / 2 }
}

/** Rows grow and shrink while a dish passes, so aim again like a person does */
async function follow(to: Locator, move: (point: { x: number, y: number }) => Promise<void>) {
	for (let last = -1, { x, y } = await center(to); Math.abs(y - last) > 1; { x, y } = await center(to)) {
		await move({ x, y })
		last = y
	}
}

async function dragWithMouse(page: Page, from: Locator, to: Locator) {
	const start = await center(from)
	await page.mouse.move(start.x, start.y)
	await page.mouse.down()
	await page.mouse.move(start.x, start.y + 8)
	if (await to.evaluate((element) => element.matches('.day'))) {
		await follow(to, ({ x, y }) => page.mouse.move(x, y, { steps: 6 }))
	} else {
		// The other dish makes room, following it would never end
		const { x, y } = await center(to)
		await page.mouse.move(x, y, { steps: 6 })
		// Sortable looks where the pointer is every 50 ms
		await page.waitForTimeout(150)
	}
	await page.mouse.up()
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number, y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })

async function swipe(cdp: CDPSession, start: { x: number, y: number }, end: { x: number, y: number }) {
	for (let step = 1; step <= 6; step++) {
		await touch(cdp, 'touchMove', { x: start.x + (end.x - start.x) * step / 6, y: start.y + (end.y - start.y) * step / 6 })
	}
}

async function dragWithFinger(page: Page, cdp: CDPSession, from: Locator, to: Locator) {
	let finger = await center(from)
	await touch(cdp, 'touchStart', finger)
	await expect(page.locator('.dish--chosen')).toHaveCount(1)
	await follow(to, async (point) => {
		await swipe(cdp, finger, point)
		finger = point
	})
	await touch(cdp, 'touchEnd')
}

/** From every day to every other day, in a round trip that uses each way once */
function everyWay(): number[] {
	const open = Array.from({ length: 7 }, (_, from) => Array.from({ length: 7 }, (_, to) => to).filter((to) => to !== from))
	const [stack, trip] = [[0], [] as number[]]
	while (stack.length > 0) {
		const next = open[stack.at(-1)!]!.pop()
		if (next === undefined) {
			trip.unshift(stack.pop()!)
		} else {
			stack.push(next)
		}
	}
	return trip
}

test.beforeEach(async ({ browser, page }) => {
	await reset(browser, 'ben')
	await page.clock.setFixedTime(NEW_YEAR)
})

test('plans dishes and puts their ingredients on the list', async ({ page }) => {
	await signIn(page, 'ben')
	await expect(page.locator('.day')).toHaveCount(7)
	await expect(day(page, 0)).toContainText('Today')
	await addDish(page, 1, 'Pancakes', '500 ml milk\n4 eggs')
	await addDish(page, 1, 'Curry', 'Rice')
	await expect(day(page, 1).locator('.dish')).toHaveText(['Pancakes', 'Curry'])

	await dish(page, 'Pancakes').click()
	await page.getByRole('button', { name: 'Add ingredients to list' }).click()
	await expect(group(page, 'Dairy and eggs').getByRole('listitem')).toHaveText([/Milk 500 ml\s*Pancakes/, /Eggs 4\s*Pancakes/])

	// Renamed: the list follows
	await dish(page, 'Pancakes').click()
	await page.getByLabel('Dish', { exact: true }).fill('Crêpes')
	await page.getByLabel('Day', { exact: true }).selectOption('2027-01-07')
	await expect(day(page, 6).locator('.dish')).toHaveText('Crêpes')
	await expect(group(page, 'Dairy and eggs')).toContainText('Crêpes')

	// Ticked and removed: the same tap brings them back, without doubles
	await page.getByText('Milk', { exact: true }).click()
	await page.getByText('Eggs', { exact: true }).click()
	await page.getByRole('button', { name: 'Clear' }).click()
	await expect(page.getByText('Milk', { exact: true })).toHaveCount(0)
	await page.getByRole('button', { name: 'Add ingredients to list' }).click()
	await expect(group(page, 'Dairy and eggs').getByRole('listitem')).toHaveCount(2)

	await dish(page, 'Crêpes').click()
	await page.getByRole('button', { name: 'Remove dish' }).click()
	await expect(dish(page, 'Crêpes')).toHaveCount(0)
	await page.reload()
	await expect(page.locator('.dish')).toHaveText(['Curry'])
	await expect(group(page, 'Dairy and eggs')).toContainText('Milk')
})

test('plans a dish without anything for the list', async ({ page }) => {
	await signIn(page, 'ben')
	await page.getByRole('button', { name: /^Add a dish/ }).nth(2).click()
	await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeDisabled()
	await page.getByLabel('Dish', { exact: true }).fill('Eating out')
	await expect(page.getByRole('button', { name: 'Add ingredients to list' })).toHaveCount(0)
	await page.getByRole('button', { name: 'Done', exact: true }).click()
	await expect(sidebar(page)).toHaveCount(0)
	await expect(day(page, 2).locator('.dish')).toHaveText('Eating out')
	await expect(page.getByText('Nothing to buy')).toBeVisible()
})

test('changes the amount on the list when it changes in the dish', async ({ page }) => {
	await signIn(page, 'ben')
	await addDish(page, 1, 'Pancakes', '500 ml milk')
	for (const [ingredients, text] of [['500 ml milk', /Milk 500 ml/], ['1 l milk', /Milk 1 l/]] as const) {
		await dish(page, 'Pancakes').click()
		await page.getByLabel('Ingredients (optional), one per line').fill(ingredients)
		await page.getByRole('button', { name: 'Add ingredients to list' }).click()
		await expect(group(page, 'Dairy and eggs').getByRole('listitem')).toHaveText([text])
	}
})

test('opens the tab that was used last', async ({ browser }) => {
	const page = await (await browser.newContext(PHONE)).newPage()
	await signIn(page, 'ben').catch(() => {}) // Waits for the list, which a phone does not show at first
	await expect(page.getByRole('heading', { name: 'Week' })).toBeVisible()
	await tab(page, 'List').click()
	await page.reload()
	await expect(page.getByRole('heading', { name: 'Shopping list' })).toBeVisible()
})

test('plans leftovers and removes them with the original', async ({ page }) => {
	await signIn(page, 'ben')
	await addDish(page, 0, 'Lasagne')
	await dish(page, 'Lasagne').click()
	await page.getByRole('button', { name: 'Plan leftovers' }).click()
	await expect(day(page, 1).locator('.dish')).toHaveText(/Leftovers\s+Lasagne/)
	await expect(page.getByLabel('Ingredients (optional), one per line')).toHaveCount(0)
	await page.getByLabel('Day', { exact: true }).selectOption('2027-01-04')
	await expect(day(page, 3).locator('.dish')).toHaveText(/Leftovers\s+Lasagne/)

	await page.getByRole('button', { name: 'From Lasagne, Fri, Jan 1' }).click()
	await page.getByLabel('Dish', { exact: true }).fill('Veggie lasagne')
	await page.getByRole('button', { name: 'Plan leftovers' }).click()
	await expect(day(page, 1).locator('.dish')).toHaveText(/Leftovers\s+Veggie lasagne/)
	await expect(day(page, 3).locator('.dish')).toHaveText(/Leftovers\s+Veggie lasagne/)

	await page.getByRole('button', { name: 'Remove leftovers' }).click()
	await expect(page.locator('.dish')).toHaveCount(2)
	await dish(page, 'Veggie lasagne').click()
	await page.getByRole('button', { name: 'Remove dish and leftovers' }).click()
	await expect(page.locator('.dish')).toHaveCount(0)
	await expect.poll(() => savedDishes(page)).toEqual([])
})

test('leftovers planned offline go when the dish was removed meanwhile', async ({ browser }) => {
	await plan(browser, [0, 'Lasagne'])
	const context = await browser.newContext()
	const [phone, laptop] = [await context.newPage(), await (await browser.newContext()).newPage()]
	for (const page of [phone, laptop]) {
		await page.clock.setFixedTime(NEW_YEAR)
		await signIn(page, 'ben')
	}
	await offlineReady(phone)
	await context.setOffline(true)
	await dish(phone, 'Lasagne').click()
	await phone.getByRole('button', { name: 'Plan leftovers' }).click()
	await expect(phone.locator('.dish')).toHaveCount(2)

	await dish(laptop, 'Lasagne').click()
	await laptop.getByRole('button', { name: 'Remove dish' }).click()
	await expect.poll(() => savedDishes(laptop)).toEqual([])

	await context.setOffline(false)
	await comeBack(phone)
	await expect(phone.locator('.dish')).toHaveCount(0)
	// It was open
	await expect(sidebar(phone)).toHaveCount(0)
	await expect.poll(() => savedDishes(laptop)).toEqual([])
})

test('moves a dish with the mouse from every day to every day', async ({ browser, page }) => {
	test.slow()
	await plan(browser, [0, 'Lasagne'], [2, 'Soup'], [2, 'Salad'], [5, 'Curry'])
	await signIn(page, 'ben')
	const trip = everyWay()
	expect(trip).toHaveLength(43)
	for (const [step, index] of trip.slice(1).entries()) {
		await dragWithMouse(page, dish(page, 'Lasagne'), day(page, index))
		await expect(day(page, index), `day ${trip[step]} to ${index}`).toContainText('Lasagne')
		await expect(page.locator('.dish')).toHaveCount(4)
	}
	// Dropping is not a click
	await expect(sidebar(page)).toHaveCount(0)
	await page.reload()
	await expect(day(page, trip.at(-1)!)).toContainText('Lasagne')
})

test('sorts within a day', async ({ browser, page }) => {
	await plan(browser, [0, 'Soup'], [0, 'Curry'], [0, 'Salad'])
	await signIn(page, 'ben')
	const dishes = day(page, 0).locator('.dish')
	await dragWithMouse(page, dish(page, 'Salad'), dish(page, 'Soup'))
	await expect(dishes).toHaveText(['Salad', 'Soup', 'Curry'])
	await dragWithMouse(page, dish(page, 'Salad'), dish(page, 'Soup'))
	await expect(dishes).toHaveText(['Soup', 'Salad', 'Curry'])
	await page.reload()
	await expect(dishes).toHaveText(['Soup', 'Salad', 'Curry'])
})

test('news from another device wait until a dish is dropped', async ({ browser, page }) => {
	await plan(browser, [0, 'Lasagne'], [1, 'Soup'])
	await signIn(page, 'ben')
	const [start, end] = [await center(dish(page, 'Lasagne')), await center(day(page, 3))]
	await page.mouse.move(start.x, start.y)
	await page.mouse.down()
	await page.mouse.move(end.x, end.y, { steps: 5 })
	await expect(page.locator('.dish--held .dish')).toHaveCSS('min-height', '44px')
	await plan(browser, [0, 'Curry'], [3, 'Salad'])
	const answer = page.waitForResponse((response) => response.url().includes(SYNC))
	await comeBack(page)
	await answer
	await page.mouse.up()
	await expect(day(page, 0).locator('.dish')).toHaveText(['Curry'])
	await expect(day(page, 1).locator('.dish')).toHaveText(['Soup'])
	await expect(day(page, 3).locator('.dish')).toHaveCount(2)
	await expect(day(page, 3)).toContainText('Lasagne')
})

test('shows a dish once, and closes it when it is removed elsewhere', async ({ browser, page }) => {
	await plan(browser, [0, 'Lasagne'])
	await signIn(page, 'ben')
	await dish(page, 'Lasagne').click()
	await expect(page.getByLabel('Dish', { exact: true })).toHaveValue('Lasagne')
	await reset(browser, 'ben')
	await comeBack(page)
	await expect(sidebar(page)).toHaveCount(0)
	await expect(page.locator('.dish')).toHaveCount(0)
})

test('goes on to the next day at midnight and shows next week', async ({ browser, page }) => {
	await plan(browser, [0, 'Lasagne'], [1, 'Soup'], [7, 'Curry'], [8, 'Salad'])
	await page.clock.setFixedTime(new Date('2027-01-01T23:59:00'))
	await signIn(page, 'ben')
	await expect(page.locator('.dish')).toHaveText(['Lasagne', 'Soup'])
	await page.clock.setFixedTime(new Date('2027-01-02T00:00:10'))
	await comeBack(page)
	await expect(page.locator('.dish')).toHaveText(['Soup', 'Curry'])
	await expect(day(page, 0)).toContainText('Today')
	await page.getByRole('button', { name: 'Show next week' }).click()
	await expect(page.locator('.day')).toHaveCount(14)
	await expect(page.locator('.dish')).toHaveText(['Soup', 'Curry', 'Salad'])
})

test.describe('far west', () => {
	test.use({ timezoneId: 'America/Los_Angeles' })

	test('uses the date of the device', async ({ page }) => {
		// Already Saturday in Europe
		await page.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'))
		await signIn(page, 'ben')
		await addDish(page, 0, 'Lasagne')
		await expect.poll(async () => (await savedDishes(page))[0]?.day).toBe('2027-01-01')
	})
})

test.describe('on a phone', () => {
	test.use(PHONE)

	/** The list is hidden at first here, so signIn does not fit */
	async function open(page: Page) {
		await page.goto(PAGE)
		await page.locator('#user').fill('ben')
		await page.locator('#password').fill('Test-Pass-123')
		await page.locator('button[type="submit"]').click()
		await expect(page.locator('.day').first()).toBeVisible()
	}

	test('has two tabs and ends on the list after adding ingredients', async ({ page }) => {
		await open(page)
		await expect(page.getByLabel('Add an item')).toBeHidden()
		await addDish(page, 2, 'Curry', 'Coconut milk')
		await tab(page, 'List').click()
		await expect(page.locator('.day').first()).toBeHidden()
		await expect(page.getByText('Nothing to buy')).toBeVisible()
		await tab(page, 'Week').click()
		await dish(page, 'Curry').click()
		await page.getByRole('button', { name: 'Add ingredients to list' }).click()
		await expect(tab(page, 'List')).toHaveAttribute('aria-current', 'page')
		await expect(group(page, 'Tins and dry goods')).toContainText('Coconut milk')
	})

	test('moves a dish by press and hold from every day to every day', async ({ browser, page }) => {
		test.slow()
		await plan(browser, [0, 'Lasagne'], [2, 'Soup'], [2, 'Salad'], [5, 'Curry'])
		await open(page)
		const cdp = await page.context().newCDPSession(page)
		const trip = everyWay()
		for (const [step, index] of trip.slice(1).entries()) {
			await dragWithFinger(page, cdp, dish(page, 'Lasagne'), day(page, index))
			await expect(day(page, index), `day ${trip[step]} to ${index}`).toContainText('Lasagne')
			await expect(page.locator('.dish')).toHaveCount(4)
		}
		await expect(sidebar(page)).toHaveCount(0)
	})

	test('still scrolls when the finger starts on a dish', async ({ browser, page }) => {
		await plan(browser, ...Array.from({ length: 7 }, (_, index) => [[index, `Dish ${index}`], [index, `More ${index}`]] as [number, string][]).flat())
		await open(page)
		const cdp = await page.context().newCDPSession(page)
		const start = await center(dish(page, 'Dish 4'))
		await touch(cdp, 'touchStart', start)
		await swipe(cdp, start, { x: start.x, y: start.y - 250 })
		await touch(cdp, 'touchEnd')
		await expect.poll(() => page.locator('.week').evaluate(({ scrollTop }) => scrollTop)).toBeGreaterThan(100)
		await expect(day(page, 4).locator('.dish')).toHaveText(['Dish 4', 'More 4'])
		await expect(sidebar(page)).toHaveCount(0)
	})
})
