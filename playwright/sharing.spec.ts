/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Browser, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { add, api, comeBack, field, group, reset, signIn } from './helpers.ts'

async function open(browser: Browser, user: string): Promise<Page> {
	const page = await (await browser.newContext()).newPage()
	await signIn(page, user)
	return page
}

test.beforeEach(async ({ browser }) => {
	// Both alone, without invitations and items
	for (const user of ['anna', 'ben']) {
		await api(browser, user, 'DELETE', 'household')
		const { invited } = await api(browser, user, 'GET', 'household') as { invited: { id: string }[] }
		for (const { id } of invited) {
			await api(browser, user, 'DELETE', `household/invited/${id}`)
		}
		await reset(browser, user)
	}
})
test.afterAll(({ browser }) => api(browser, 'anna', 'DELETE', 'household'))

test('two people share a list', async ({ browser }) => {
	const ben = await open(browser, 'ben')
	await add(ben, 'Milk')
	const anna = await open(browser, 'anna')
	await add(anna, '2 Brote')

	await ben.getByRole('button', { name: 'Household' }).click()
	// The sidebar moves the focus to its title when it opens
	await expect(ben.getByRole('heading', { name: 'Household' })).toBeFocused()
	await ben.getByLabel('Invite an account').fill('anna')
	await ben.getByRole('option', { name: /anna/ }).click()
	await expect(ben.getByRole('list', { name: 'Members' })).toContainText('Invited')

	// Anna is told in Nextcloud and in the app, in German
	await comeBack(anna)
	await expect(anna.getByRole('main').getByText('ben lädt ein, gemeinsam zu planen und einzukaufen.')).toBeVisible()
	await expect(anna.getByText('Milk', { exact: true })).toHaveCount(0)
	await anna.getByRole('button', { name: 'Annehmen' }).click()
	await expect(anna.getByText('Milk', { exact: true })).toBeVisible()
	await expect(anna.getByText('Brote', { exact: true })).toBeVisible()
	await expect(anna.getByRole('button', { name: 'Annehmen' })).toHaveCount(0)

	await comeBack(ben)
	await expect(group(ben, 'Bread and bakery')).toContainText('Brote 2')
	await ben.getByText('Brote', { exact: true }).click()
	await expect(async () => {
		await comeBack(anna)
		await expect(group(anna, 'Im Wagen (1)')).toContainText('Brote', { timeout: 1000 })
	}).toPass()

	// Anna leaves again
	await anna.getByRole('button', { name: 'Haushalt' }).click()
	await expect(anna.getByRole('list', { name: 'Mitglieder' })).toContainText('ben')
	await anna.getByRole('button', { name: 'Nicht mehr teilen' }).click()
	await anna.getByRole('button', { name: 'Liste verlassen' }).click()
	await expect(anna.getByText('Milk', { exact: true })).toHaveCount(0)
	await expect(field(anna)).toBeVisible()
	await comeBack(ben)
	await expect(ben.getByText('Milk', { exact: true })).toBeVisible()
})

test('an invitation can be declined and taken back', async ({ browser }) => {
	await api(browser, 'ben', 'POST', 'household/invited', { userId: 'anna' })
	const anna = await open(browser, 'anna')
	await anna.getByRole('button', { name: 'Ablehnen' }).click()
	await expect(anna.getByRole('main').getByText('ben lädt')).toHaveCount(0)

	await api(browser, 'ben', 'POST', 'household/invited', { userId: 'anna' })
	const ben = await open(browser, 'ben')
	await ben.getByRole('button', { name: 'Household' }).click()
	await ben.getByRole('button', { name: 'Take back the invitation for anna' }).click()
	await expect(ben.getByText('Invited')).toHaveCount(0)
	await comeBack(anna)
	await expect(anna.getByRole('main').getByText('ben lädt')).toHaveCount(0)
})

test('the notification leads to the app', async ({ browser }) => {
	await api(browser, 'ben', 'POST', 'household/invited', { userId: 'anna' })
	const anna = await open(browser, 'anna')
	await anna.getByRole('button', { name: /^Benachrichtigungen/ }).click()
	await expect(anna.getByText('lädt ein, gemeinsam zu planen und einzukaufen').first()).toBeVisible()
})
