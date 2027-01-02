/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Locator, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { api, field, reset, signIn } from './helpers.ts'

const HEIGHT = 800
const KEYBOARD = 350

/** Browsers on a computer have no keyboard on the screen, so only report what a phone would */
async function setKeyboard(page: Page, height: number) {
	await page.evaluate((visible) => {
		Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: visible })
		window.visualViewport!.dispatchEvent(new Event('resize'))
	}, HEIGHT - height)
}

/** Where the element ends after scrolling down as far as possible */
async function endOf(scroller: Locator, last: Locator) {
	await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight))
	const { y, height } = (await last.boundingBox())!
	return y + height
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('the end of the list and of a sidebar can be scrolled above the keyboard', async ({ page, browser }) => {
	const changes = Array.from({ length: 30 }, (_, index) => ({ type: 'item', id: crypto.randomUUID(), fields: { name: `Thing ${index}`, createdAt: index } }))
	await api(browser, 'ben', 'POST', 'sync', { changes })
	await signIn(page, 'ben')
	await page.setViewportSize({ width: 390, height: HEIGHT })
	await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'List' }).click()
	const list = page.locator('.pane--list')
	const lastItem = list.getByRole('listitem').last()
	await expect(lastItem).toBeVisible()

	await field(page).focus()
	await setKeyboard(page, KEYBOARD)
	expect(await endOf(list, lastItem)).toBeLessThanOrEqual(HEIGHT - KEYBOARD)
	await setKeyboard(page, 0)
	expect(await endOf(list, lastItem)).toBeGreaterThan(HEIGHT - KEYBOARD)

	await page.getByRole('button', { name: 'Shops and categories' }).click()
	const sidebar = page.locator('.app-sidebar')
	const lastButton = sidebar.getByRole('button').last()
	await expect(lastButton).toBeVisible()
	await setKeyboard(page, KEYBOARD)
	expect(await endOf(sidebar, lastButton)).toBeLessThanOrEqual(HEIGHT - KEYBOARD)
})
