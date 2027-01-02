/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { api, comeBack, offlineReady, PAGE, PASSWORD, reset, signIn } from './helpers.ts'

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true })

async function expectView(page: Page, view: string, name: string) {
	await expect(page).toHaveURL((url) => url.pathname === PAGE + view)
	await expect(tab(page, name)).toHaveAttribute('aria-current', 'page')
	await expect(page.locator(`.pane--${view}`)).toBeVisible()
}

test.use({ viewport: { width: 390, height: 800 } })
test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('every view has its own address', async ({ page, context, browser }) => {
	await api(browser, 'ben', 'POST', 'sync', { changes: [{ type: 'setting', id: 'pantry', fields: { value: 'on' } }] })
	// The list is behind the week on a phone, so this cannot use signIn()
	await page.setViewportSize({ width: 1280, height: 800 })
	await signIn(page, 'ben')
	await page.setViewportSize({ width: 390, height: 800 })
	await expectView(page, 'week', 'Week')

	await tab(page, 'List').click()
	await expectView(page, 'list', 'List')
	await tab(page, 'Dishes').click()
	await expectView(page, 'dishes', 'Dishes')
	await page.goBack()
	await expectView(page, 'list', 'List')
	await page.goForward()
	await expectView(page, 'dishes', 'Dishes')

	await page.goto(`${PAGE}pantry`)
	await expectView(page, 'pantry', 'Pantry')
	await page.reload()
	await expectView(page, 'pantry', 'Pantry')
	// The start address leads to the last one
	await page.goto(PAGE)
	await expectView(page, 'pantry', 'Pantry')

	await offlineReady(page)
	await context.setOffline(true)
	await page.goto(`${PAGE}dishes`)
	await expectView(page, 'dishes', 'Dishes')
})

test('the start address leads to the last view also after the session has ended', async ({ page, context }) => {
	await page.setViewportSize({ width: 1280, height: 800 })
	await signIn(page, 'ben')
	await page.setViewportSize({ width: 390, height: 800 })
	await tab(page, 'Dishes').click()
	await expectView(page, 'dishes', 'Dishes')

	await context.clearCookies()
	await comeBack(page)
	await page.waitForURL(/\/login/)
	// Closed here and opened again from the home screen
	await page.goto(PAGE)
	await page.locator('#user').fill('ben')
	await page.locator('#password').fill(PASSWORD)
	await page.locator('button[type="submit"]').click()
	await expectView(page, 'dishes', 'Dishes')
})

test('the bar of Nextcloud is hidden in the installed app', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 })
	await signIn(page, 'ben')
	const bar = page.locator('#header')
	await expect(bar).toBeVisible()

	// Browsers cannot emulate the display mode, so let its rules always count
	await page.evaluate(() => {
		const findRules = (sheet: CSSStyleSheet): CSSRule[] => [...sheet.cssRules].flatMap((rule) => rule instanceof CSSImportRule ? findRules(rule.styleSheet!) : rule)
		for (const rule of [...document.styleSheets].flatMap(findRules)) {
			if (rule instanceof CSSMediaRule && rule.conditionText === '(display-mode: standalone)') {
				rule.media.mediaText = 'all'
			}
		}
	})
	await expect(bar).toBeHidden()
	for (const [width, margin] of [[1280, 8], [390, 0]] as const) {
		await page.setViewportSize({ width, height: 800 })
		// Fills the screen, without a gap where the bar was
		await expect.poll(() => page.locator('#content-vue').boundingBox()).toEqual({ x: margin, y: margin, width: width - 2 * margin, height: 800 - 2 * margin })
	}
})
