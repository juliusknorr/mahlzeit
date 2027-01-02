/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { recommended } from '@nextcloud/eslint-config'

export default [
	...recommended,
	{ ignores: ['js/', 'css/', 'dist/', 'l10n/', 'build/', 'vendor/'] },
	{ rules: { 'jsdoc/require-jsdoc': 'off', 'jsdoc/require-param': 'off', 'jsdoc/require-param-description': 'off', 'jsdoc/require-param-type': 'off' } },
	{ files: ['resources/service-worker.js'], languageOptions: { globals: { self: 'readonly', caches: 'readonly' } } },
]
