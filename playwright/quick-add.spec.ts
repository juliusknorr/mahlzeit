/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { add, api, field, group, offlineReady, reset, signIn } from './helpers.ts'

/** Bought and cleared, a day apart, the last one yesterday */
async function bought(browser: Browser, user: string, names: string[]) {
	const changes = names.map((name, index) => ({ type: 'item', id: crypto.randomUUID(), fields: { name, done: true, deleted: true, createdAt: Date.now() - (names.length - index) * 86_400_000 } }))
	await api(browser, user, 'POST', 'sync', { changes })
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('shows nothing without a history', async ({ page }) => {
	await signIn(page, 'ben')
	await expect(page.getByText('Nothing to buy')).toBeVisible()
	await expect(page.getByRole('list', { name: 'Often bought' })).toHaveCount(0)
	await field(page).pressSequentially('pot')
	await expect(field(page)).toHaveAttribute('aria-expanded', 'false')
})

test('suggests what was bought before and keeps the amount', async ({ page, browser }) => {
	await bought(browser, 'ben', ['Potatoes', 'Sweet potatoes', 'Milk'])
	await signIn(page, 'ben')

	await field(page).pressSequentially('2 kg pot')
	const options = page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option')
	await expect(options).toHaveText([/Potatoes/, /Sweet potatoes/])
	expect((await options.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
	await options.first().click()
	await expect(group(page, 'Fruit and vegetables')).toContainText('Potatoes 2 kg')
	await expect(field(page)).toHaveValue('')
	await expect(field(page)).toBeFocused()

	// On the list now, so it is not added twice
	await field(page).pressSequentially('pot')
	await expect(options.first()).toContainText('Already on the list')
	await expect(options.first()).toBeDisabled()
	await options.first().click({ force: true })
	await expect(page.getByRole('button', { name: 'Edit Potatoes' })).toHaveCount(1)
	await expect(field(page)).toHaveValue('pot')
})

test('works with the keyboard', async ({ page, browser }) => {
	await bought(browser, 'ben', ['Potatoes', 'Sweet potatoes'])
	await signIn(page, 'ben')
	const options = page.getByRole('option')

	// Nothing selected: exactly what was typed
	await field(page).pressSequentially('pot')
	await expect(options).toHaveCount(2)
	await field(page).press('Enter')
	await expect(page.getByRole('button', { name: 'Edit Pot', exact: true })).toBeVisible()

	await field(page).pressSequentially('3 pot')
	await field(page).press('ArrowDown')
	await field(page).press('ArrowDown')
	await field(page).press('ArrowDown')
	const selected = page.getByRole('option', { selected: true })
	await expect(selected).toHaveText(/Sweet potatoes/)
	await expect(field(page)).toHaveAttribute('aria-activedescendant', (await selected.getAttribute('id'))!)
	await field(page).press('Enter')
	await expect(group(page, 'Fruit and vegetables')).toContainText('Sweet potatoes 3')

	// One step further is back in the field
	await field(page).pressSequentially('potat')
	await field(page).press('ArrowUp')
	await expect(selected).toHaveCount(1)
	await field(page).press('ArrowDown')
	await expect(selected).toHaveCount(0)
	await field(page).press('Escape')
	await expect(options).toHaveCount(0)
	await expect(field(page)).toHaveValue('potat')
})

test('adds what is bought often with one tap, also offline', async ({ page, browser, context }) => {
	await bought(browser, 'ben', ['Milk', 'Bread', 'Apples', 'Butter', 'Milk', 'Bread', 'Butter'])
	await signIn(page, 'ben')
	const buttons = page.getByRole('list', { name: 'Often bought' }).getByRole('button')
	await expect(buttons).toHaveCount(3)
	await offlineReady(page)
	await context.setOffline(true)
	await page.reload()
	await expect(buttons).toHaveCount(3)

	expect((await buttons.first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
	await page.getByRole('button', { name: 'Add Milk' }).click()
	await expect(group(page, 'Dairy and eggs')).toContainText('Milk')
	await expect(buttons).toHaveCount(2)

	// With the keyboard the focus goes on to the next button, then to the field
	await buttons.first().press('Enter')
	await expect(buttons).toHaveCount(1)
	await expect(buttons.first()).toBeFocused()
	await buttons.first().press('Enter')
	await expect(buttons).toHaveCount(0)
	await expect(field(page)).toBeFocused()

	await page.getByText('Milk', { exact: true }).click()
	await expect(page.getByRole('button', { name: 'Add Milk' })).toBeVisible()
	await field(page).fill('x')
	await expect(buttons).toHaveCount(0)
	await add(page, '')
	await context.setOffline(false)
})
