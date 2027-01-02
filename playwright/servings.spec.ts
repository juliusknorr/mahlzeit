/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'
import { offlineReady, reset, signIn } from './helpers.ts'

const BOLOGNESE = { ingredients: ['500 g mince', '3 eggs', '1 ½ tsp salt', 'juice of 2 lemons', 'pepper'], servings: '4 servings', url: 'https://example.com/bolognese' }

const title = (page: Page) => page.getByLabel('Dish', { exact: true })
const ingredients = (page: Page) => page.getByLabel('Ingredients (optional), one per line')
const sidebar = (page: Page) => page.locator('#app-sidebar-vue')
const button = (page: Page, name: string) => sidebar(page).getByRole('button', { name, exact: true })
const servings = (page: Page) => sidebar(page).getByRole('group', { name: 'Servings' })
const number = (page: Page) => page.getByLabel('The ingredients are for this many servings')
const item = (page: Page, name: string) => page.locator('.item').filter({ hasText: name })

async function newDish(page: Page, day = 0) {
	await page.locator('.day').nth(day).getByRole('button', { name: 'Add a dish on' }).click()
	await expect(title(page)).toBeFocused()
}

async function importRecipe(page: Page, name: string, recipe = BOLOGNESE) {
	await page.route('**/apps/mahlzeit/api/v1/recipe', (route) => route.fulfill({ json: { ocs: { meta: {}, data: { ...recipe, title: name } } } }))
	await newDish(page)
	await page.getByLabel(/^Recipe link/).fill(recipe.url)
	await page.getByLabel(/^Recipe link/).press('Enter')
	await expect(title(page)).toHaveValue(name)
}

async function openDish(page: Page, name: string) {
	await page.locator('.dish').filter({ hasText: name }).first().click()
	await expect(title(page)).toHaveValue(name)
}

test.beforeEach(({ browser }) => reset(browser, 'ben'))

test('cooks a recipe for four for two, then for three', async ({ page }) => {
	await signIn(page, 'ben')
	await importRecipe(page, 'Bolognese')
	await expect(servings(page)).toContainText('4 servings')

	await button(page, 'Fewer servings').click()
	await button(page, 'Fewer servings').click()
	await expect(servings(page)).toContainText('2 servings')
	await expect(ingredients(page)).toHaveValue('250 g mince\n2 eggs\n¾ tsp salt\njuice of 2 lemons\npepper')
	await expect(servings(page)).toContainText('Rounded: 2 eggs (exactly 1 ½)')
	await expect(servings(page)).toContainText('Please check, not everything was adjusted: juice of 2 lemons')

	await button(page, 'Add ingredients to list').click()
	await expect(item(page, 'Mince')).toContainText('250 g')
	await expect(item(page, 'Eggs')).toContainText('2')
	await item(page, 'Mince').getByRole('checkbox').check({ force: true })

	// The number is saved with the amounts
	await page.reload()
	await openDish(page, 'Bolognese')
	await expect(servings(page)).toContainText('2 servings')
	await button(page, 'More servings').click()
	// From the 3 eggs of the recipe, not from the 2 that were saved
	await expect(ingredients(page)).toHaveValue(/^375 g mince\n2 eggs/)
	await button(page, 'Add ingredients to list').click()

	// The same items with the new amounts, also the one that was ticked
	await expect(item(page, 'Mince')).toHaveCount(1)
	await expect(item(page, 'Mince')).toContainText('375 g')
	await expect(item(page, 'Mince').getByRole('checkbox')).not.toBeChecked()
	await expect(item(page, 'Eggs')).toHaveCount(1)
	await expect(item(page, 'Eggs')).toContainText('2')

	await page.reload()
	await openDish(page, 'Bolognese')
	await button(page, 'More servings').click()
	await expect(ingredients(page)).toHaveValue(BOLOGNESE.ingredients.join('\n'))
})

test('goes back to the old text and keeps what was typed in between', async ({ page }) => {
	await signIn(page, 'ben')
	await importRecipe(page, 'Bolognese')
	const text = BOLOGNESE.ingredients.join('\n')
	await button(page, 'Fewer servings').click()
	await expect(ingredients(page)).toHaveValue(/^375 g mince/)
	await button(page, 'More servings').click()
	await expect(ingredients(page)).toHaveValue(text)
	await expect(servings(page)).not.toContainText('Rounded')
	await expect(servings(page)).not.toContainText('Please check')

	await button(page, 'Fewer servings').click()
	await button(page, 'Fewer servings').click()
	await ingredients(page).fill((await ingredients(page).inputValue()).replace('250 g mince', '300 g mince'))
	await button(page, 'More servings').click()
	await button(page, 'More servings').click()
	await expect(ingredients(page)).toHaveValue(text.replace('500 g', '600 g'))
})

test('a dish typed by hand has no number until somebody says it', async ({ page }) => {
	await signIn(page, 'ben')
	await newDish(page)
	await title(page).fill('Pancakes')
	await expect(servings(page)).toHaveCount(0)
	await ingredients(page).fill('200 g flour\n2 eggs')
	await expect(button(page, 'Fewer servings')).toHaveCount(0)

	await button(page, 'Set servings').click()
	await expect(number(page)).toBeFocused()
	await number(page).pressSequentially('12')
	await number(page).press('Enter')
	await expect(servings(page)).toContainText('12 servings')
	await expect(ingredients(page)).toHaveValue('200 g flour\n2 eggs')

	// A typing mistake is corrected without touching the amounts
	await button(page, 'Correct the number, amounts stay').click()
	await number(page).fill('1')
	await number(page).press('Enter')
	await expect(servings(page)).toContainText('1 serving')
	await expect(button(page, 'Fewer servings')).toBeDisabled()
	await expect(ingredients(page)).toHaveValue('200 g flour\n2 eggs')
	await button(page, 'More servings').click()
	await expect(ingredients(page)).toHaveValue('400 g flour\n4 eggs')
	await button(page, 'Done').click()

	await page.reload()
	await openDish(page, 'Pancakes')
	await expect(servings(page)).toContainText('2 servings')
	await button(page, 'Correct the number, amounts stay').click()
	await number(page).fill('')
	await number(page).press('Enter')
	await expect(button(page, 'Set servings')).toBeVisible()

	await button(page, 'Plan leftovers').click()
	await expect(button(page, 'Remove leftovers')).toBeVisible()
	await expect(servings(page)).toHaveCount(0)
})

test('a recipe without servings is not scaled', async ({ page }) => {
	await signIn(page, 'ben')
	await importRecipe(page, 'Cake', { ...BOLOGNESE, servings: '1 Blech' })
	await expect(sidebar(page)).toContainText('Recipe amount: 1 Blech')
	await expect(button(page, 'Set servings')).toBeVisible()
	await expect(button(page, 'More servings')).toHaveCount(0)
})

test('planned again it brings its servings along, also offline', async ({ page, context }) => {
	const name = `Ragout ${Math.random().toString(36).slice(2, 8)}`
	await signIn(page, 'ben')
	await importRecipe(page, name)
	await button(page, 'Fewer servings').click()
	await button(page, 'Done').click()
	await offlineReady(page)
	await context.setOffline(true)

	await newDish(page, 1)
	await title(page).fill(name.slice(0, -1))
	await page.getByRole('option', { name }).click()
	await expect(ingredients(page)).toHaveValue(/^375 g mince/)
	await expect(servings(page)).toContainText('3 servings')
	await button(page, 'Fewer servings').click()
	await expect(ingredients(page)).toHaveValue(/^250 g mince/)
	await button(page, 'More servings').click()
	await button(page, 'More servings').click()
	await expect(ingredients(page)).toHaveValue(BOLOGNESE.ingredients.join('\n'))
	// Scaled is not typed by hand: another dish does not ask
	await expect(page.getByRole('button', { name: 'Replace' })).toHaveCount(0)
	await context.setOffline(false)
})
