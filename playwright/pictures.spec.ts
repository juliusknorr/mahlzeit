/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { expect, test } from '@playwright/test'
import { add, comeBack, group, offlineReady, reset, signIn } from './helpers.ts'

test.beforeEach(async ({ browser, page }) => {
	await reset(browser, 'ben')
	await signIn(page, 'ben')
})

test('switches between list and tiles and remembers it', async ({ page }) => {
	await add(page, '2 kg potatoes')
	await add(page, 'Milk')
	await page.getByRole('button', { name: 'Show as tiles' }).click()
	const potatoes = page.getByRole('checkbox', { name: 'Potatoes 2 kg' })
	const milk = page.getByRole('checkbox', { name: 'Milk' })
	expect((await potatoes.boundingBox())!.width).toBeLessThan(200)

	await page.reload()
	await expect(page.getByRole('button', { name: 'Show as list' })).toBeVisible()
	await milk.click()
	await expect(group(page, 'In the trolley (1)')).toContainText('Milk')
	await page.getByRole('button', { name: 'Edit Potatoes' }).click()
	await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible()
	await page.getByRole('button', { name: 'Done', exact: true }).click()

	await page.getByRole('button', { name: 'Show as list' }).click()
	expect((await potatoes.boundingBox())!.width).toBeGreaterThan(200)
})

test('ticks with the keyboard', async ({ page }) => {
	await add(page, 'Milk')
	await page.getByRole('checkbox', { name: 'Milk' }).focus()
	await page.keyboard.press('Space')
	await expect(page.getByRole('checkbox', { name: 'Milk' })).toBeChecked()
})

test('a chosen picture is remembered for the name, also on other devices', async ({ page, browser }) => {
	const picture = (on: typeof page) => on.getByRole('listitem').filter({ hasText: 'Leek' }).locator('.picture')
	await add(page, 'Leek')
	const before = await picture(page).getAttribute('style')
	await page.getByRole('button', { name: 'Edit Leek' }).click()
	await page.getByRole('button', { name: 'Change picture' }).click()
	await page.getByLabel('Search pictures').fill('brocc')
	await page.getByRole('button', { name: 'Broccoli' }).click()
	await expect(page.getByRole('button', { name: 'Broccoli' })).toHaveAttribute('aria-pressed', 'true')
	await page.getByRole('button', { name: 'Done', exact: true }).click()
	await expect(picture(page)).not.toHaveAttribute('style', before!)
	const chosen = (await picture(page).getAttribute('style'))!

	// Bought, cleared and needed again
	await page.getByRole('checkbox', { name: 'Leek' }).click()
	await page.getByRole('button', { name: 'Clear' }).click()
	await add(page, 'leek')
	await expect(picture(page)).toHaveAttribute('style', chosen)

	const other = await (await browser.newContext()).newPage()
	await signIn(other, 'ben')
	await expect(async () => {
		await comeBack(other)
		await expect(picture(other)).toHaveAttribute('style', chosen, { timeout: 1000 })
	}).toPass()

	// And back to the automatic one
	await page.getByRole('button', { name: 'Edit Leek' }).click()
	await page.getByRole('button', { name: 'Change picture' }).click()
	await page.getByRole('button', { name: 'Automatic' }).click()
	await expect(picture(page)).toHaveAttribute('style', before!)
})

test('has the pictures offline, even when the list was empty before', async ({ page, context }) => {
	await offlineReady(page)
	await context.setOffline(true)
	await page.reload()
	await add(page, 'Milk')
	const loaded = await page.evaluate(async () => {
		const style = getComputedStyle(document.querySelector('.picture')!).backgroundImage
		const image = new Image()
		image.src = style.slice(5, -2)
		await image.decode()
		return image.naturalWidth
	})
	expect(loaded).toBeGreaterThan(1000)
})
