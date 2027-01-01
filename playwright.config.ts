/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { defineConfig, devices } from '@playwright/test'

// A Nextcloud 35 with this app and the accounts of .github/workflows/checks.yml
export default defineConfig({
	testDir: './playwright',
	// The tests share the lists of two accounts
	workers: 1,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['list'], ['github']] : 'list',
	use: {
		...devices['Desktop Chrome'],
		baseURL: process.env.NEXTCLOUD_URL ?? 'http://localhost:8080',
		launchOptions: { executablePath: process.env.CHROMIUM },
		trace: 'retain-on-failure',
	},
})
